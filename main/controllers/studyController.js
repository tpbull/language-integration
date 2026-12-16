import { getDeckById } from '../repositories/deckRepository.js';
import {
    listDeckCardsForStudy,
    recordFlashcardReview,
    getDeckStudyStats,
} from '../repositories/studyRepository.js';
import { orderStudyQueue, toSqliteDateTime } from '../services/studyService.js';
import {
    HttpError,
    parsePositiveInt,
    validateStudyMode,
    validateReviewPayload,
} from '../utils/validation.js';

function assertDeckExists(db, deckId) {
    const deck = getDeckById(db, deckId);
    if (!deck) {
        throw new HttpError(404, 'Deck not found');
    }
    return deck;
}

export function getDeckStudyQueue(req, res) {
    const deckId = parsePositiveInt(req.params.id, 'id');
    const mode = validateStudyMode(req.query.mode);
    assertDeckExists(req.app.locals.db, deckId);

    const now = new Date();
    const nowStr = toSqliteDateTime(now);
    const cards = listDeckCardsForStudy(req.app.locals.db, deckId);
    const orderedCards = orderStudyQueue(cards, mode, now);
    const dueCards = orderedCards.filter((card) => !card.dueAt || card.dueAt <= nowStr).length;

    res.json({
        deckId,
        mode,
        totalCards: orderedCards.length,
        dueCards,
        cards: orderedCards,
    });
}

export function postFlashcardReview(req, res) {
    const flashcardId = parsePositiveInt(req.params.id, 'id');
    const { rating } = validateReviewPayload(req.body);
    const result = recordFlashcardReview(req.app.locals.db, flashcardId, rating);

    if (!result) {
        throw new HttpError(404, 'Flashcard not found');
    }

    res.json(result);
}

export function getDeckStats(req, res) {
    const deckId = parsePositiveInt(req.params.id, 'id');
    assertDeckExists(req.app.locals.db, deckId);

    const stats = getDeckStudyStats(req.app.locals.db, deckId);
    res.json(stats);
}
