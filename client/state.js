const initialState = {
    decks: [],
    activeDeckId: null,
    flashcards: [],
    deckMetaOptions: {
        tags: [],
        partsOfSpeech: [],
    },
    deckFilters: {
        q: '',
        status: 'all', // 'all' | 'due' | 'mastered'
        sort: 'recent', // 'recent' | 'name' | 'cards'
    },
    filters: {
        q: '',
        tag: '',
        partOfSpeech: '',
    },
    viewMode: 'manage', // 'manage' | 'study' | 'generate' | 'progress'
    loadingDecks: false,
    loadingCards: false,
    agentOpen: true,
    mobileNavOpen: false,
    error: null,
};

function cloneState(state) {
    return {
        ...state,
        deckMetaOptions: {
            tags: [...state.deckMetaOptions.tags],
            partsOfSpeech: [...state.deckMetaOptions.partsOfSpeech],
        },
        deckFilters: { ...state.deckFilters },
        filters: { ...state.filters },
    };
}

class Store {
    constructor(seedState) {
        this._state = cloneState(seedState);
        this._listeners = new Set();
    }

    getState() {
        return this._state;
    }

    setState(updater) {
        const nextPartial = typeof updater === 'function' ? updater(this._state) : updater;
        if (!nextPartial || typeof nextPartial !== 'object') return;
        this._state = {
            ...this._state,
            ...nextPartial,
        };
        for (const listener of this._listeners) {
            listener(this._state);
        }
    }

    updateFilters(partialFilters) {
        this.setState((prev) => ({
            filters: {
                ...prev.filters,
                ...partialFilters,
            },
        }));
    }

    updateDeckFilters(partialDeckFilters) {
        this.setState((prev) => ({
            deckFilters: {
                ...prev.deckFilters,
                ...partialDeckFilters,
            },
        }));
    }

    subscribe(listener) {
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }
}

export const store = new Store(initialState);

export function getActiveDeck(state = store.getState()) {
    if (state.activeDeckId === null) return null;
    return state.decks.find((deck) => deck.id === state.activeDeckId) || null;
}

