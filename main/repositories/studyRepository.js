import { getFlashcardById, mapFlashcardRow } from './flashcardRepository.js';
import {
    MASTERED_THRESHOLD,
    calculateReviewOutcome,
    toSqliteDateTime,
} from '../services/studyService.js';

/**
 * Fetch all flashcards belonging to a deck, ordered deterministically by id ASC.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} deckId
 */
export function listDeckCardsForStudy(db, deckId) {
    const rows = db
        .prepare('SELECT * FROM flashcards WHERE deck_id = ? ORDER BY id ASC')
        .all(deckId);
    return rows.map(mapFlashcardRow);
}

/**
 * Update a flashcard's mastery metadata and append a study_reviews entry in one transaction.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} flashcardId
 * @param {'again' | 'hard' | 'good' | 'easy'} rating
 * @param {Date} [now]
 */
export function recordFlashcardReview(db, flashcardId, rating, now = new Date()) {
    const existing = getFlashcardById(db, flashcardId);
    if (!existing) {
        return null;
    }

    const outcome = calculateReviewOutcome(existing, rating, now);

    db.exec('BEGIN');
    let reviewId;
    try {
        db.prepare(
            `UPDATE flashcards
             SET mastery_score = ?,
                 review_count = ?,
                 correct_count = ?,
                 last_reviewed_at = ?,
                 due_at = ?,
                 updated_at = datetime('now')
             WHERE id = ?`
        ).run(
            outcome.masteryScore,
            outcome.reviewCount,
            outcome.correctCount,
            outcome.lastReviewedAt,
            outcome.dueAt,
            flashcardId
        );

        const reviewResult = db
            .prepare(
                `INSERT INTO study_reviews (flashcard_id, rating, reviewed_at)
                 VALUES (?, ?, ?)`
            )
            .run(flashcardId, outcome.rating, outcome.reviewedAt);

        reviewId = Number(reviewResult.lastInsertRowid);
        db.exec('COMMIT');
    } catch (err) {
        db.exec('ROLLBACK');
        throw err;
    }

    const updatedCard = getFlashcardById(db, flashcardId);
    return {
        card: updatedCard,
        review: {
            id: reviewId,
            flashcardId,
            rating: outcome.rating,
            reviewedAt: outcome.reviewedAt,
            previousMasteryScore: outcome.previousMasteryScore,
            masteryScore: outcome.masteryScore,
            dueAt: outcome.dueAt,
        },
    };
}

/**
 * Aggregate study progress statistics for a deck.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} deckId
 * @param {Date} [now]
 */
export function getDeckStudyStats(db, deckId, now = new Date()) {
    const nowStr = toSqliteDateTime(now);
    const row = db
        .prepare(
            `SELECT
                COUNT(*) AS total_cards,
                COALESCE(SUM(CASE WHEN mastery_score >= ? THEN 1 ELSE 0 END), 0) AS mastered_cards,
                COALESCE(SUM(CASE WHEN review_count = 0 THEN 1 ELSE 0 END), 0) AS unseen_cards,
                COALESCE(SUM(CASE WHEN review_count > 0 AND mastery_score < ? THEN 1 ELSE 0 END), 0) AS learning_cards,
                COALESCE(SUM(CASE WHEN due_at IS NULL OR due_at <= ? THEN 1 ELSE 0 END), 0) AS due_cards,
                COALESCE(AVG(mastery_score), 0) AS average_mastery,
                COALESCE(SUM(review_count), 0) AS total_reviews
             FROM flashcards
             WHERE deck_id = ?`
        )
        .get(MASTERED_THRESHOLD, MASTERED_THRESHOLD, nowStr, deckId);

    return {
        deckId,
        totalCards: Number(row?.total_cards ?? 0),
        masteredCards: Number(row?.mastered_cards ?? 0),
        learningCards: Number(row?.learning_cards ?? 0),
        unseenCards: Number(row?.unseen_cards ?? 0),
        dueCards: Number(row?.due_cards ?? 0),
        averageMastery: Math.round(Number(row?.average_mastery ?? 0) * 100) / 100,
        totalReviews: Number(row?.total_reviews ?? 0),
    };
}
