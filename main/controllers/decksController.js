import {
    listDecks,
    getDeckById,
    createDeck,
    updateDeck,
    deleteDeck,
} from '../repositories/deckRepository.js';
import { HttpError, parsePositiveInt, validateDeckPayload } from '../utils/validation.js';

export function getAllDecks(req, res) {
    const decks = listDecks(req.app.locals.db);
    res.json(decks);
}

export function getDeck(req, res) {
    const id = parsePositiveInt(req.params.id, 'id');
    const deck = getDeckById(req.app.locals.db, id);
    if (!deck) {
        throw new HttpError(404, 'Deck not found');
    }
    res.json(deck);
}

export function postDeck(req, res) {
    const data = validateDeckPayload(req.body, { partial: false });
    const created = createDeck(req.app.locals.db, data);
    res.status(201).json(created);
}

export function patchDeck(req, res) {
    const id = parsePositiveInt(req.params.id, 'id');
    const updates = validateDeckPayload(req.body, { partial: true });
    const updated = updateDeck(req.app.locals.db, id, updates);
    if (!updated) {
        throw new HttpError(404, 'Deck not found');
    }
    res.json(updated);
}

export function removeDeck(req, res) {
    const id = parsePositiveInt(req.params.id, 'id');
    const deleted = deleteDeck(req.app.locals.db, id);
    if (!deleted) {
        throw new HttpError(404, 'Deck not found');
    }
    res.status(204).send();
}
