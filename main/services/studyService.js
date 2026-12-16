export const VALID_RATINGS = Object.freeze(['again', 'hard', 'good', 'easy']);
export const VALID_STUDY_MODES = Object.freeze(['priority', 'sequential', 'shuffle']);
export const MASTERED_THRESHOLD = 80;

const RATING_RULES = Object.freeze({
    again: { scoreDelta: -30, intervalMs: 0, isCorrect: false },
    hard: { scoreDelta: 5, intervalMs: 10 * 60 * 1000, isCorrect: true },
    good: { scoreDelta: 20, intervalMs: 24 * 60 * 60 * 1000, isCorrect: true },
    easy: { scoreDelta: 35, intervalMs: 4 * 24 * 60 * 60 * 1000, isCorrect: true },
});

/**
 * Format a Date as UTC 'YYYY-MM-DD HH:MM:SS' to match SQLite's datetime('now') string ordering.
 * @param {Date} date
 * @returns {string}
 */
export function toSqliteDateTime(date = new Date()) {
    return date.toISOString().slice(0, 19).replace('T', ' ');
}

function clampMasteryScore(score) {
    return Math.max(0, Math.min(100, Math.round(score * 100) / 100));
}

/**
 * Compute updated mastery fields and next due timestamp for a flashcard review.
 * @param {{ masteryScore?: number, reviewCount?: number, correctCount?: number }} card
 * @param {'again' | 'hard' | 'good' | 'easy'} rating
 * @param {Date} [now]
 */
export function calculateReviewOutcome(card, rating, now = new Date()) {
    const rule = RATING_RULES[rating];
    if (!rule) {
        throw new Error(`Unsupported review rating: ${rating}`);
    }

    const previousScore = Number(card?.masteryScore ?? 0);
    const nextScore = clampMasteryScore(previousScore + rule.scoreDelta);
    const reviewedAt = toSqliteDateTime(now);
    const dueAt = toSqliteDateTime(new Date(now.getTime() + rule.intervalMs));

    return {
        rating,
        previousMasteryScore: previousScore,
        masteryScore: nextScore,
        reviewCount: Number(card?.reviewCount ?? 0) + 1,
        correctCount: Number(card?.correctCount ?? 0) + (rule.isCorrect ? 1 : 0),
        lastReviewedAt: reviewedAt,
        dueAt,
        reviewedAt,
    };
}

/**
 * Order flashcards for a study session according to the selected mode.
 * @param {Array<object>} cards
 * @param {'priority' | 'sequential' | 'shuffle'} [mode]
 * @param {Date} [now]
 * @param {() => number} [randomFn]
 * @returns {Array<object>}
 */
export function orderStudyQueue(cards, mode = 'priority', now = new Date(), randomFn = Math.random) {
    if (!VALID_STUDY_MODES.includes(mode)) {
        throw new Error(`Unsupported study mode: ${mode}`);
    }

    const copy = [...cards];

    if (mode === 'sequential') {
        return copy.sort((a, b) => a.id - b.id);
    }

    if (mode === 'shuffle') {
        for (let i = copy.length - 1; i > 0; i -= 1) {
            const j = Math.floor(randomFn() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    const nowStr = toSqliteDateTime(now);
    const isDue = (card) => !card.dueAt || card.dueAt <= nowStr;

    return copy.sort((a, b) => {
        const aDue = isDue(a);
        const bDue = isDue(b);
        if (aDue !== bDue) {
            return aDue ? -1 : 1;
        }

        const masteryDiff = Number(a.masteryScore ?? 0) - Number(b.masteryScore ?? 0);
        if (masteryDiff !== 0) {
            return masteryDiff;
        }

        const reviewDiff = Number(a.reviewCount ?? 0) - Number(b.reviewCount ?? 0);
        if (reviewDiff !== 0) {
            return reviewDiff;
        }

        const aDueAt = a.dueAt ?? '';
        const bDueAt = b.dueAt ?? '';
        if (aDueAt !== bDueAt) {
            return aDueAt < bDueAt ? -1 : 1;
        }

        return a.id - b.id;
    });
}
