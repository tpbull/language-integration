import { getDeckById } from '../repositories/deckRepository.js';
import {
    listFlashcards,
    getFlashcardById,
    createFlashcard,
    bulkCreateFlashcards,
    updateFlashcard,
    deleteFlashcard,
} from '../repositories/flashcardRepository.js';
import {
    HttpError,
    parsePositiveInt,
    validateFlashcardPayload,
    validateBulkFlashcardsPayload,
} from '../utils/validation.js';

function assertDeckExists(db, deckId) {
    const deck = getDeckById(db, deckId);
    if (!deck) {
        throw new HttpError(404, 'Deck not found');
    }
}

export function getAllFlashcards(req, res) {
    const filters = {};

    if (req.query.deckId !== undefined && req.query.deckId !== '') {
        filters.deckId = parsePositiveInt(req.query.deckId, 'deckId');
    }
    if (typeof req.query.q === 'string' && req.query.q.trim() !== '') {
        filters.q = req.query.q;
    }
    if (typeof req.query.tag === 'string' && req.query.tag.trim() !== '') {
        filters.tag = req.query.tag;
    }
    if (typeof req.query.partOfSpeech === 'string' && req.query.partOfSpeech.trim() !== '') {
        filters.partOfSpeech = req.query.partOfSpeech;
    }

    const cards = listFlashcards(req.app.locals.db, filters);
    res.json(cards);
}

export function getFlashcard(req, res) {
    const id = parsePositiveInt(req.params.id, 'id');
    const card = getFlashcardById(req.app.locals.db, id);
    if (!card) {
        throw new HttpError(404, 'Flashcard not found');
    }
    res.json(card);
}

export function postFlashcard(req, res) {
    const data = validateFlashcardPayload(req.body, { partial: false });
    assertDeckExists(req.app.locals.db, data.deckId);
    const created = createFlashcard(req.app.locals.db, data);
    res.status(201).json(created);
}

export function postBulkFlashcards(req, res) {
    const cards = validateBulkFlashcardsPayload(req.body);
    const uniqueDeckIds = new Set(cards.map((c) => c.deckId));
    for (const deckId of uniqueDeckIds) {
        assertDeckExists(req.app.locals.db, deckId);
    }
    const created = bulkCreateFlashcards(req.app.locals.db, cards);
    res.status(201).json(created);
}

export function patchFlashcard(req, res) {
    const id = parsePositiveInt(req.params.id, 'id');
    const updates = validateFlashcardPayload(req.body, { partial: true });

    if (updates.deckId !== undefined) {
        assertDeckExists(req.app.locals.db, updates.deckId);
    }

    const updated = updateFlashcard(req.app.locals.db, id, updates);
    if (!updated) {
        throw new HttpError(404, 'Flashcard not found');
    }
    res.json(updated);
}

export function removeFlashcard(req, res) {
    const id = parsePositiveInt(req.params.id, 'id');
    const deleted = deleteFlashcard(req.app.locals.db, id);
    if (!deleted) {
        throw new HttpError(404, 'Flashcard not found');
    }
    res.status(204).send();
}
