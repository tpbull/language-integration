import { api } from './api.js';
import { store, getActiveDeck } from './state.js';
import { renderDeckSidebar } from './components/deckSidebar.js';
import { renderWorkspace } from './components/flashcardManager.js';
import { initModals } from './components/modals.js';
import { handleStudyKeydown } from './components/studyMode.js';
import { initAgentChat } from './components/agentChat.js';
import { showToast } from './utils/dom.js';

const sidebarEl = document.getElementById('appSidebar');
const workspaceEl = document.getElementById('workspaceRoot');
const agentContainerEl = document.getElementById('agentContainer');
const sidebarBackdropEl = document.getElementById('sidebarBackdrop');
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const mobileAgentBtn = document.getElementById('mobileAgentBtn');

let searchDebounceTimer = null;
let latestCardFetchToken = 0;

function extractDeckMetaOptions(cards) {
    const tagSet = new Set();
    const posSet = new Set();

    for (const card of cards) {
        if (card.partOfSpeech && card.partOfSpeech.trim()) {
            posSet.add(card.partOfSpeech.trim());
        }
        if (Array.isArray(card.tags)) {
            for (const tag of card.tags) {
                if (tag && tag.trim()) tagSet.add(tag.trim());
            }
        }
    }

    return {
        tags: Array.from(tagSet).sort((a, b) => a.localeCompare(b)),
        partsOfSpeech: Array.from(posSet).sort((a, b) => a.localeCompare(b)),
    };
}

async function refreshDecks() {
    store.setState({ loadingDecks: true });
    try {
        const decks = await api.listDecks();
        const currentActiveId = store.getState().activeDeckId;
        const activeStillExists =
            currentActiveId === null || decks.some((d) => d.id === currentActiveId);

        store.setState({
            decks,
            activeDeckId: activeStillExists ? currentActiveId : null,
            loadingDecks: false,
        });
    } catch (err) {
        store.setState({ loadingDecks: false });
        showToast(err.message || 'Failed to load decks', { isError: true });
    }
}

async function loadFlashcardsForActiveDeck({ refreshMeta = false } = {}) {
    const state = store.getState();
    if (state.activeDeckId === null) {
        store.setState({ flashcards: [], loadingCards: false });
        return;
    }

    const fetchToken = ++latestCardFetchToken;
    store.setState({ loadingCards: true });

    try {
        const cards = await api.listFlashcards({
            deckId: state.activeDeckId,
            q: state.filters.q,
            tag: state.filters.tag,
            partOfSpeech: state.filters.partOfSpeech,
        });

        if (fetchToken !== latestCardFetchToken) return;

        let deckMetaOptions = store.getState().deckMetaOptions;
        const hasNoFilters =
            !state.filters.q && !state.filters.tag && !state.filters.partOfSpeech;

        if (hasNoFilters) {
            deckMetaOptions = extractDeckMetaOptions(cards);
        } else if (refreshMeta) {
            const allDeckCards = await api.listFlashcards({ deckId: state.activeDeckId });
            if (fetchToken !== latestCardFetchToken) return;
            deckMetaOptions = extractDeckMetaOptions(allDeckCards);
        }

        store.setState({
            flashcards: cards,
            deckMetaOptions,
            loadingCards: false,
        });
    } catch (err) {
        if (fetchToken !== latestCardFetchToken) return;
        store.setState({ loadingCards: false });
        showToast(err.message || 'Failed to load flashcards', { isError: true });
    }
}

const modals = initModals({
    async onSaveDeck({ id, name, targetLanguage, description }) {
        if (id) {
            await api.updateDeck(id, { name, targetLanguage, description });
            showToast('Deck updated');
        } else {
            const created = await api.createDeck({ name, targetLanguage, description });
            store.setState({ activeDeckId: created.id, viewMode: 'manage' });
            showToast('Deck created');
        }
        await refreshDecks();
        if (store.getState().activeDeckId !== null) {
            await loadFlashcardsForActiveDeck({ refreshMeta: true });
        }
    },

    async onSaveCard({ id, data }) {
        if (id) {
            await api.updateFlashcard(id, data);
            showToast('Flashcard updated');
        } else {
            await api.createFlashcard(data);
            if (store.getState().activeDeckId !== data.deckId) {
                store.setState({ activeDeckId: data.deckId, viewMode: 'manage' });
            }
            showToast('Flashcard added');
        }
        await refreshDecks();
        await loadFlashcardsForActiveDeck({ refreshMeta: true });
    },
});

function pickDefaultStudyDeckId(decks) {
    if (!Array.isArray(decks) || decks.length === 0) return null;
    const withCards = decks.filter((d) => (d.cardCount ?? 0) > 0);
    const pool = withCards.length > 0 ? withCards : decks;
    const sorted = [...pool].sort((a, b) =>
        String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    );
    return sorted[0].id;
}

const uiHandlers = {
    async onSelectView(viewMode) {
        const state = store.getState();
        let nextDeckId = state.activeDeckId;

        if (viewMode === 'study' && nextDeckId === null && state.decks.length > 0) {
            nextDeckId = pickDefaultStudyDeckId(state.decks);
        }

        store.setState({
            viewMode,
            activeDeckId: nextDeckId,
            mobileNavOpen: false,
        });

        if (viewMode === 'manage' && nextDeckId !== null) {
            await loadFlashcardsForActiveDeck({ refreshMeta: true });
        }
    },

    onStartStudyDeck(deckId) {
        window.clearTimeout(searchDebounceTimer);
        store.setState({
            activeDeckId: deckId,
            viewMode: 'study',
            mobileNavOpen: false,
            filters: { q: '', tag: '', partOfSpeech: '' },
            deckMetaOptions: { tags: [], partsOfSpeech: [] },
        });
    },

    onSelectStudyDeck(deckId) {
        store.setState({
            activeDeckId: deckId,
            viewMode: 'study',
            mobileNavOpen: false,
            filters: { q: '', tag: '', partOfSpeech: '' },
            deckMetaOptions: { tags: [], partsOfSpeech: [] },
        });
    },

    getDeckById(deckId) {
        return store.getState().decks.find((d) => d.id === deckId) || null;
    },

    onStudyProgressUpdated() {
        refreshDecks();
    },

    async onSelectDeck(deckId) {
        window.clearTimeout(searchDebounceTimer);
        store.setState({
            activeDeckId: deckId,
            viewMode: 'manage',
            mobileNavOpen: false,
            filters: { q: '', tag: '', partOfSpeech: '' },
            deckMetaOptions: { tags: [], partsOfSpeech: [] },
        });
        if (deckId !== null) {
            await loadFlashcardsForActiveDeck({ refreshMeta: true });
        } else {
            store.setState({ flashcards: [], loadingCards: false });
        }
    },

    onUpdateDeckFilters(partial) {
        store.updateDeckFilters(partial);
    },

    onUpdateCardFilters(partial) {
        const isQueryOnly =
            Object.keys(partial).length === 1 && Object.prototype.hasOwnProperty.call(partial, 'q');

        store.updateFilters(partial);

        window.clearTimeout(searchDebounceTimer);
        if (isQueryOnly) {
            searchDebounceTimer = window.setTimeout(() => {
                loadFlashcardsForActiveDeck();
            }, 180);
        } else {
            loadFlashcardsForActiveDeck();
        }
    },

    onOpenCreateDeck() {
        modals.openDeckModal(null);
    },

    onOpenEditDeck(deck) {
        modals.openDeckModal(deck);
    },

    onDeleteDeck(deck) {
        modals.openConfirmModal({
            title: 'Delete deck',
            message: `Delete "${deck.name}" and all ${deck.cardCount ?? 0} flashcards inside it? This cannot be undone.`,
            confirmLabel: 'Delete deck',
            onConfirm: async () => {
                try {
                    await api.deleteDeck(deck.id);
                    if (store.getState().activeDeckId === deck.id) {
                        store.setState({ activeDeckId: null, flashcards: [] });
                    }
                    await refreshDecks();
                    showToast('Deck deleted');
                } catch (err) {
                    showToast(err.message || 'Failed to delete deck', { isError: true });
                }
            },
        });
    },

    onOpenCreateCard() {
        const state = store.getState();
        if (state.decks.length === 0) {
            showToast('Create a deck first before adding flashcards');
            modals.openDeckModal(null);
            return;
        }
        modals.openCardModal({
            decks: state.decks,
            activeDeckId: state.activeDeckId,
        });
    },

    onOpenEditCard(card) {
        const state = store.getState();
        modals.openCardModal({
            decks: state.decks,
            activeDeckId: state.activeDeckId,
            card,
        });
    },

    onDeleteCard(card) {
        modals.openConfirmModal({
            title: 'Delete flashcard',
            message: `Delete the flashcard "${card.front}"? This cannot be undone.`,
            confirmLabel: 'Delete card',
            onConfirm: async () => {
                try {
                    await api.deleteFlashcard(card.id);
                    await refreshDecks();
                    await loadFlashcardsForActiveDeck({ refreshMeta: true });
                    showToast('Flashcard deleted');
                } catch (err) {
                    showToast(err.message || 'Failed to delete flashcard', { isError: true });
                }
            },
        });
    },

    onToggleAgent() {
        store.setState((prev) => ({
            agentOpen: !prev.agentOpen,
            mobileNavOpen: false,
        }));
    },
};

const agentChat = initAgentChat(agentContainerEl, {
    onClose() {
        store.setState({ agentOpen: false });
    },
    async onDeckCreated() {
        await refreshDecks();
    },
    async onCardsImported(deckId) {
        await refreshDecks();
        const state = store.getState();
        if (state.activeDeckId === deckId && state.viewMode === 'manage') {
            await loadFlashcardsForActiveDeck({ refreshMeta: true });
        }
    },
    onRequestImportDeck({ cardCount, onConfirm }) {
        const state = store.getState();
        modals.openImportDeckModal({
            decks: state.decks,
            activeDeckId: state.activeDeckId,
            cardCount,
            onConfirm,
        });
    },
    onConfirmClear(onConfirm) {
        modals.openConfirmModal({
            title: 'Clear chat history',
            message: 'Delete all messages in your AI Tutor conversation? This cannot be undone.',
            confirmLabel: 'Clear chat',
            onConfirm,
        });
    },
});

function syncPanels(state) {
    renderDeckSidebar(sidebarEl, state, uiHandlers);
    renderWorkspace(workspaceEl, state, uiHandlers);
    agentChat.update(state);

    agentContainerEl.classList.toggle('is-collapsed', !state.agentOpen);
    sidebarBackdropEl.classList.toggle('is-visible', state.mobileNavOpen);
}

mobileMenuBtn.addEventListener('click', () => {
    store.setState((prev) => ({ mobileNavOpen: !prev.mobileNavOpen }));
});

sidebarBackdropEl.addEventListener('click', () => {
    store.setState({ mobileNavOpen: false });
});

mobileAgentBtn.addEventListener('click', () => {
    store.setState((prev) => ({ agentOpen: !prev.agentOpen, mobileNavOpen: false }));
});

// Start with the AI drawer closed on narrower viewports so the main workspace isn't obscured.
if (window.innerWidth <= 1180) {
    store.setState({ agentOpen: false });
}

store.subscribe(syncPanels);
document.addEventListener('keydown', (event) => {
    handleStudyKeydown(event, store.getState());
});
syncPanels(store.getState());
refreshDecks();

