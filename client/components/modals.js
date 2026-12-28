import { el } from '../utils/dom.js';

function closeDialog(dialog) {
    if (dialog && dialog.open) {
        dialog.close();
    }
}

function showFormError(errorEl, message) {
    if (!errorEl) return;
    if (!message) {
        errorEl.hidden = true;
        errorEl.textContent = '';
        return;
    }
    errorEl.textContent = message;
    errorEl.hidden = false;
}

function parseTagsInput(raw) {
    if (!raw || !raw.trim()) return [];
    return raw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
}

/**
 * Initialize modal dialogs and return imperative open helpers.
 * @param {{
 *   onSaveDeck: (payload: { id?: number, name: string, targetLanguage: string, description: string }) => Promise<void>,
 *   onSaveCard: (payload: { id?: number, data: Record<string, unknown> }) => Promise<void>,
 * }} handlers
 */
export function initModals(handlers) {
    const deckModal = document.getElementById('deckModal');
    const deckForm = document.getElementById('deckForm');
    const deckModalEyebrow = document.getElementById('deckModalEyebrow');
    const deckModalTitle = document.getElementById('deckModalTitle');
    const deckSubmitBtn = document.getElementById('deckSubmitBtn');
    const deckFormError = document.getElementById('deckFormError');
    const deckNameInput = document.getElementById('deckNameInput');
    const deckLanguageInput = document.getElementById('deckLanguageInput');
    const deckDescriptionInput = document.getElementById('deckDescriptionInput');

    const cardModal = document.getElementById('cardModal');
    const cardForm = document.getElementById('cardForm');
    const cardModalEyebrow = document.getElementById('cardModalEyebrow');
    const cardModalTitle = document.getElementById('cardModalTitle');
    const cardSubmitBtn = document.getElementById('cardSubmitBtn');
    const cardFormError = document.getElementById('cardFormError');
    const cardDeckSelect = document.getElementById('cardDeckSelect');
    const cardPosInput = document.getElementById('cardPosInput');
    const cardFrontInput = document.getElementById('cardFrontInput');
    const cardBackInput = document.getElementById('cardBackInput');
    const cardPhoneticsInput = document.getElementById('cardPhoneticsInput');
    const cardTagsInput = document.getElementById('cardTagsInput');
    const cardExampleInput = document.getElementById('cardExampleInput');
    const cardExampleTranslationInput = document.getElementById('cardExampleTranslationInput');
    const cardNotesInput = document.getElementById('cardNotesInput');

    const importDeckModal = document.getElementById('importDeckModal');
    const importDeckForm = document.getElementById('importDeckForm');
    const importDeckSummary = document.getElementById('importDeckSummary');
    const importDeckFormError = document.getElementById('importDeckFormError');
    const importModeExistingBtn = document.getElementById('importModeExistingBtn');
    const importModeNewBtn = document.getElementById('importModeNewBtn');
    const importExistingSection = document.getElementById('importExistingSection');
    const importNewSection = document.getElementById('importNewSection');
    const importExistingDeckSelect = document.getElementById('importExistingDeckSelect');
    const importNewDeckNameInput = document.getElementById('importNewDeckNameInput');
    const importNewDeckLanguageInput = document.getElementById('importNewDeckLanguageInput');
    const importNewDeckDescriptionInput = document.getElementById('importNewDeckDescriptionInput');
    const importDeckSubmitBtn = document.getElementById('importDeckSubmitBtn');

    const confirmModal = document.getElementById('confirmModal');
    const confirmModalTitle = document.getElementById('confirmModalTitle');
    const confirmModalMessage = document.getElementById('confirmModalMessage');
    const confirmModalActionBtn = document.getElementById('confirmModalActionBtn');

    let editingDeckId = null;
    let editingCardId = null;
    let pendingConfirmAction = null;
    let pendingImportAction = null;
    let importMode = 'existing';
    let importCardCount = 1;

    function syncImportModeUI() {
        const isExisting = importMode === 'existing';
        importModeExistingBtn.classList.toggle('is-active', isExisting);
        importModeExistingBtn.setAttribute('aria-selected', String(isExisting));
        importModeNewBtn.classList.toggle('is-active', !isExisting);
        importModeNewBtn.setAttribute('aria-selected', String(!isExisting));
        importExistingSection.hidden = !isExisting;
        importNewSection.hidden = isExisting;

        const cardLabel = `${importCardCount} flashcard${importCardCount === 1 ? '' : 's'}`;
        importDeckSubmitBtn.textContent = isExisting
            ? `Import ${cardLabel}`
            : `Create deck & import ${importCardCount}`;
    }

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-close-modal');
            closeDialog(document.getElementById(targetId));
        });
    });

    [deckModal, cardModal, importDeckModal, confirmModal].forEach((dialog) => {
        dialog.addEventListener('click', (event) => {
            if (event.target === dialog) {
                closeDialog(dialog);
            }
        });
    });

    importModeExistingBtn.addEventListener('click', () => {
        if (importModeExistingBtn.disabled) return;
        importMode = 'existing';
        showFormError(importDeckFormError, '');
        syncImportModeUI();
        importExistingDeckSelect.focus();
    });

    importModeNewBtn.addEventListener('click', () => {
        importMode = 'new';
        showFormError(importDeckFormError, '');
        syncImportModeUI();
        importNewDeckNameInput.focus();
    });

    importDeckForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!pendingImportAction) return;
        showFormError(importDeckFormError, '');

        let payload;
        if (importMode === 'existing') {
            const deckId = Number(importExistingDeckSelect.value);
            if (!Number.isInteger(deckId) || deckId <= 0) {
                showFormError(importDeckFormError, 'Please select an existing deck.');
                importExistingDeckSelect.focus();
                return;
            }
            payload = { mode: 'existing', deckId };
        } else {
            const name = importNewDeckNameInput.value.trim();
            if (!name) {
                showFormError(importDeckFormError, 'Deck name is required.');
                importNewDeckNameInput.focus();
                return;
            }
            payload = {
                mode: 'new',
                newDeck: {
                    name,
                    targetLanguage: importNewDeckLanguageInput.value.trim(),
                    description: importNewDeckDescriptionInput.value.trim(),
                },
            };
        }

        importDeckSubmitBtn.disabled = true;
        try {
            await pendingImportAction(payload);
            pendingImportAction = null;
            closeDialog(importDeckModal);
        } catch (err) {
            const detailMsg = err.details?.[0]?.message;
            showFormError(importDeckFormError, detailMsg || err.message || 'Unable to import flashcards.');
        } finally {
            importDeckSubmitBtn.disabled = false;
        }
    });

    deckForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        showFormError(deckFormError, '');

        const name = deckNameInput.value.trim();
        if (!name) {
            showFormError(deckFormError, 'Deck name is required.');
            deckNameInput.focus();
            return;
        }

        deckSubmitBtn.disabled = true;
        try {
            await handlers.onSaveDeck({
                id: editingDeckId ?? undefined,
                name,
                targetLanguage: deckLanguageInput.value.trim(),
                description: deckDescriptionInput.value.trim(),
            });
            closeDialog(deckModal);
        } catch (err) {
            const detailMsg = err.details?.[0]?.message;
            showFormError(deckFormError, detailMsg || err.message || 'Unable to save deck.');
        } finally {
            deckSubmitBtn.disabled = false;
        }
    });

    cardForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        showFormError(cardFormError, '');

        const deckId = Number(cardDeckSelect.value);
        const front = cardFrontInput.value.trim();
        const back = cardBackInput.value.trim();

        if (!Number.isInteger(deckId) || deckId <= 0) {
            showFormError(cardFormError, 'Please select a deck.');
            cardDeckSelect.focus();
            return;
        }
        if (!front) {
            showFormError(cardFormError, 'Front (word or prompt) is required.');
            cardFrontInput.focus();
            return;
        }
        if (!back) {
            showFormError(cardFormError, 'Back (meaning or translation) is required.');
            cardBackInput.focus();
            return;
        }

        cardSubmitBtn.disabled = true;
        try {
            await handlers.onSaveCard({
                id: editingCardId ?? undefined,
                data: {
                    deckId,
                    front,
                    back,
                    phonetics: cardPhoneticsInput.value.trim(),
                    partOfSpeech: cardPosInput.value.trim(),
                    exampleSentence: cardExampleInput.value.trim(),
                    exampleTranslation: cardExampleTranslationInput.value.trim(),
                    notes: cardNotesInput.value.trim(),
                    tags: parseTagsInput(cardTagsInput.value),
                },
            });
            closeDialog(cardModal);
        } catch (err) {
            const detailMsg = err.details?.[0]?.message;
            showFormError(cardFormError, detailMsg || err.message || 'Unable to save flashcard.');
        } finally {
            cardSubmitBtn.disabled = false;
        }
    });

    confirmModalActionBtn.addEventListener('click', async () => {
        if (!pendingConfirmAction) return;
        confirmModalActionBtn.disabled = true;
        try {
            await pendingConfirmAction();
            closeDialog(confirmModal);
        } finally {
            confirmModalActionBtn.disabled = false;
            pendingConfirmAction = null;
        }
    });

    return {
        openDeckModal(deck = null) {
            editingDeckId = deck ? deck.id : null;
            showFormError(deckFormError, '');
            deckModalEyebrow.textContent = deck ? 'EDIT DECK' : 'DECK LIBRARY';
            deckModalTitle.textContent = deck ? 'Rename & edit deck' : 'Create new deck';
            deckSubmitBtn.textContent = deck ? 'Save changes' : 'Create deck';

            deckNameInput.value = deck ? deck.name : '';
            deckLanguageInput.value = deck ? deck.targetLanguage || '' : '';
            deckDescriptionInput.value = deck ? deck.description || '' : '';

            deckModal.showModal();
            deckNameInput.focus();
        },

        openCardModal({ decks, activeDeckId, card = null }) {
            editingCardId = card ? card.id : null;
            showFormError(cardFormError, '');
            cardModalEyebrow.textContent = card ? 'EDIT FLASHCARD' : 'NEW FLASHCARD';
            cardModalTitle.textContent = card ? 'Edit flashcard' : 'Add flashcard';
            cardSubmitBtn.textContent = card ? 'Save changes' : 'Create flashcard';

            cardDeckSelect.replaceChildren(
                ...decks.map((d) =>
                    el('option', { value: String(d.id) }, [d.name])
                )
            );

            const targetDeckId = card ? card.deckId : activeDeckId ?? decks[0]?.id ?? '';
            cardDeckSelect.value = String(targetDeckId);

            cardFrontInput.value = card ? card.front : '';
            cardBackInput.value = card ? card.back : '';
            cardPhoneticsInput.value = card ? card.phonetics || '' : '';
            cardPosInput.value = card ? card.partOfSpeech || '' : '';
            cardExampleInput.value = card ? card.exampleSentence || '' : '';
            cardExampleTranslationInput.value = card ? card.exampleTranslation || '' : '';
            cardNotesInput.value = card ? card.notes || '' : '';
            cardTagsInput.value = card && Array.isArray(card.tags) ? card.tags.join(', ') : '';

            cardModal.showModal();
            cardFrontInput.focus();
        },

        openImportDeckModal({ decks, activeDeckId, cardCount = 1, onConfirm }) {
            pendingImportAction = onConfirm;
            importCardCount = Math.max(1, Number(cardCount) || 1);
            showFormError(importDeckFormError, '');

            const cardLabel = `${importCardCount} selected flashcard${importCardCount === 1 ? '' : 's'}`;
            importDeckSummary.textContent = `Choose an existing deck or create a new deck to import ${cardLabel}.`;

            const hasDecks = Array.isArray(decks) && decks.length > 0;
            importExistingDeckSelect.replaceChildren(
                ...(hasDecks
                    ? decks.map((d) =>
                        el('option', { value: String(d.id) }, [d.name])
                    )
                    : [el('option', { value: '' }, ['No existing decks yet'])])
            );

            importModeExistingBtn.disabled = !hasDecks;
            importMode = hasDecks ? 'existing' : 'new';

            if (hasDecks) {
                const defaultDeckId = activeDeckId !== null && decks.some((d) => d.id === activeDeckId)
                    ? activeDeckId
                    : decks[0].id;
                importExistingDeckSelect.value = String(defaultDeckId);
            }

            importNewDeckNameInput.value = '';
            importNewDeckLanguageInput.value = '';
            importNewDeckDescriptionInput.value = '';

            syncImportModeUI();
            importDeckModal.showModal();
            if (importMode === 'existing') {
                importExistingDeckSelect.focus();
            } else {
                importNewDeckNameInput.focus();
            }
        },

        openConfirmModal({ title, message, confirmLabel = 'Delete', onConfirm }) {
            confirmModalTitle.textContent = title;
            confirmModalMessage.textContent = message;
            confirmModalActionBtn.textContent = confirmLabel;
            pendingConfirmAction = onConfirm;
            confirmModal.showModal();
            confirmModalActionBtn.focus();
        },
    };
}

