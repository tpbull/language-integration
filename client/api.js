const API_BASE = '/api';

export class ApiError extends Error {
    /**
     * @param {number} status
     * @param {string} message
     * @param {Array<{ field: string, message: string }>} [details]
     */
    constructor(status, message, details = []) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.details = details;
    }
}

async function request(path, options = {}) {
    const config = {
        headers: {
            Accept: 'application/json',
            ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(options.headers || {}),
        },
        ...options,
    };

    const response = await fetch(`${API_BASE}${path}`, config);

    if (response.status === 204) {
        return null;
    }

    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json')
        ? await response.json()
        : await response.text();

    if (!response.ok) {
        const message =
            typeof payload === 'object' && payload !== null && payload.error
                ? payload.error
                : `Request failed (${response.status})`;
        const details =
            typeof payload === 'object' && payload !== null && Array.isArray(payload.details)
                ? payload.details
                : [];
        throw new ApiError(response.status, message, details);
    }

    return payload;
}

export const api = {
    getHealth() {
        return request('/health');
    },

    listDecks() {
        return request('/decks');
    },

    getDeck(deckId) {
        return request(`/decks/${deckId}`);
    },

    createDeck(data) {
        return request('/decks', {
            method: 'POST',
            body: JSON.stringify(data),
        });
    },

    updateDeck(deckId, updates) {
        return request(`/decks/${deckId}`, {
            method: 'PATCH',
            body: JSON.stringify(updates),
        });
    },

    deleteDeck(deckId) {
        return request(`/decks/${deckId}`, {
            method: 'DELETE',
        });
    },

    listFlashcards(filters = {}) {
        const params = new URLSearchParams();
        if (filters.deckId !== undefined && filters.deckId !== null && filters.deckId !== '') {
            params.set('deckId', String(filters.deckId));
        }
        if (filters.q && filters.q.trim()) {
            params.set('q', filters.q.trim());
        }
        if (filters.tag && filters.tag.trim()) {
            params.set('tag', filters.tag.trim());
        }
        if (filters.partOfSpeech && filters.partOfSpeech.trim()) {
            params.set('partOfSpeech', filters.partOfSpeech.trim());
        }
        const queryString = params.toString();
        return request(`/flashcards${queryString ? `?${queryString}` : ''}`);
    },

    getFlashcard(flashcardId) {
        return request(`/flashcards/${flashcardId}`);
    },

    createFlashcard(data) {
        return request('/flashcards', {
            method: 'POST',
            body: JSON.stringify(data),
        });
    },

    bulkCreateFlashcards(data) {
        return request('/flashcards/bulk', {
            method: 'POST',
            body: JSON.stringify(data),
        });
    },

    updateFlashcard(flashcardId, updates) {
        return request(`/flashcards/${flashcardId}`, {
            method: 'PATCH',
            body: JSON.stringify(updates),
        });
    },

    deleteFlashcard(flashcardId) {
        return request(`/flashcards/${flashcardId}`, {
            method: 'DELETE',
        });
    },

    getStudyQueue(deckId, mode = 'priority') {
        const params = new URLSearchParams();
        if (mode) {
            params.set('mode', mode);
        }
        const queryString = params.toString();
        return request(`/decks/${deckId}/study${queryString ? `?${queryString}` : ''}`);
    },

    submitReview(flashcardId, rating) {
        return request(`/flashcards/${flashcardId}/review`, {
            method: 'POST',
            body: JSON.stringify({ rating }),
        });
    },

    getDeckStats(deckId) {
        return request(`/decks/${deckId}/stats`);
    },

    getChatHistory() {
        return request('/agent/history');
    },

    clearChatHistory() {
        return request('/agent/history', {
            method: 'DELETE',
        });
    },

    generateFlashcards(payload) {
        return request('/agent/generate', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    async streamChat(payload, { signal, onEvent } = {}) {
        const response = await fetch(`${API_BASE}/agent/chat`, {
            method: 'POST',
            headers: {
                Accept: 'text/event-stream',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal,
        });

        if (!response.ok) {
            const contentType = response.headers.get('content-type') || '';
            const body = contentType.includes('application/json')
                ? await response.json()
                : await response.text();
            const message =
                typeof body === 'object' && body !== null && body.error
                    ? body.error
                    : `Request failed (${response.status})`;
            const details =
                typeof body === 'object' && body !== null && Array.isArray(body.details)
                    ? body.details
                    : [];
            throw new ApiError(response.status, message, details);
        }

        if (!response.body) {
            throw new ApiError(500, 'Streaming response body is unavailable');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        const processBlock = (rawBlock) => {
            const lines = rawBlock.split('\n');
            let eventType = 'message';
            const dataLines = [];

            for (const line of lines) {
                if (line.startsWith('event:')) {
                    eventType = line.slice(6).trim();
                } else if (line.startsWith('data:')) {
                    dataLines.push(line.slice(5).trimStart());
                }
            }

            if (dataLines.length === 0) return;

            let data;
            const rawData = dataLines.join('\n');
            try {
                data = JSON.parse(rawData);
            } catch {
                data = { text: rawData };
            }

            if (typeof onEvent === 'function') {
                onEvent({ type: eventType, ...data });
            }
        };

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

            let boundary = buffer.indexOf('\n\n');
            while (boundary !== -1) {
                const block = buffer.slice(0, boundary);
                buffer = buffer.slice(boundary + 2);
                if (block.trim()) {
                    processBlock(block);
                }
                boundary = buffer.indexOf('\n\n');
            }
        }

        const trailing = buffer + decoder.decode().replace(/\r\n/g, '\n');
        if (trailing.trim()) {
            processBlock(trailing);
        }
    },
};

