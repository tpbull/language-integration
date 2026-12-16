/**
 * Custom HTTP error with optional validation details.
 */
export class HttpError extends Error {
    /**
     * @param {number} status
     * @param {string} message
     * @param {Array<{ field: string, message: string }>} [details]
     */
    constructor(status, message, details) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
        if (details && details.length > 0) {
            this.details = details;
        }
    }
}

/**
 * Parse a positive integer ID from route/query input.
 * @param {unknown} raw
 * @param {string} [field]
 * @returns {number}
 */
export function parsePositiveInt(raw, field = 'id') {
    if (typeof raw === 'number') {
        if (Number.isInteger(raw) && raw > 0) return raw;
    } else if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
        const parsed = Number(raw.trim());
        if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
    }

    throw new HttpError(400, 'Validation failed', [
        { field, message: `${field} must be a positive integer` },
    ]);
}

function validateOptionalString(body, field, errors, out) {
    if (body[field] === undefined) return;
    if (typeof body[field] !== 'string') {
        errors.push({ field, message: `${field} must be a string` });
        return;
    }
    out[field] = body[field].trim();
}

function validateTagsField(rawTags, field, errors, out) {
    if (rawTags === undefined) return;
    if (!Array.isArray(rawTags) || rawTags.some((item) => typeof item !== 'string')) {
        errors.push({ field, message: `${field} must be an array of strings` });
        return;
    }
    out.tags = rawTags;
}

/**
 * Validate create/update payload for a deck.
 * @param {unknown} body
 * @param {{ partial?: boolean }} [options]
 */
export function validateDeckPayload(body, { partial = false } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'Validation failed', [
            { field: 'body', message: 'Request body must be a JSON object' },
        ]);
    }

    const errors = [];
    const data = {};

    if (!partial || body.name !== undefined) {
        if (typeof body.name !== 'string' || body.name.trim().length === 0) {
            errors.push({ field: 'name', message: 'name is required and must be a non-empty string' });
        } else {
            data.name = body.name.trim();
        }
    }

    validateOptionalString(body, 'description', errors, data);
    validateOptionalString(body, 'targetLanguage', errors, data);

    if (partial && Object.keys(data).length === 0 && errors.length === 0) {
        errors.push({ field: 'body', message: 'At least one updatable field is required' });
    }

    if (errors.length > 0) {
        throw new HttpError(400, 'Validation failed', errors);
    }

    return data;
}

const FLASHCARD_OPTIONAL_STRINGS = [
    'phonetics',
    'partOfSpeech',
    'exampleSentence',
    'exampleTranslation',
    'notes',
];

/**
 * Validate create/update payload for a single flashcard.
 * @param {unknown} body
 * @param {{ partial?: boolean, defaultDeckId?: number, fieldPrefix?: string }} [options]
 */
export function validateFlashcardPayload(
    body,
    { partial = false, defaultDeckId, fieldPrefix = '' } = {}
) {
    const prefix = (field) => (fieldPrefix ? `${fieldPrefix}.${field}` : field);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'Validation failed', [
            { field: fieldPrefix || 'body', message: 'Flashcard payload must be a JSON object' },
        ]);
    }

    const errors = [];
    const data = {};

    const rawDeckId = body.deckId !== undefined ? body.deckId : defaultDeckId;
    if (!partial || body.deckId !== undefined) {
        if (rawDeckId === undefined || rawDeckId === null) {
            errors.push({ field: prefix('deckId'), message: 'deckId is required' });
        } else {
            try {
                data.deckId = parsePositiveInt(rawDeckId, prefix('deckId'));
            } catch (err) {
                errors.push(...(err.details || [{ field: prefix('deckId'), message: err.message }]));
            }
        }
    }

    for (const requiredField of ['front', 'back']) {
        if (!partial || body[requiredField] !== undefined) {
            if (typeof body[requiredField] !== 'string' || body[requiredField].trim().length === 0) {
                errors.push({
                    field: prefix(requiredField),
                    message: `${requiredField} is required and must be a non-empty string`,
                });
            } else {
                data[requiredField] = body[requiredField].trim();
            }
        }
    }

    for (const optField of FLASHCARD_OPTIONAL_STRINGS) {
        if (body[optField] !== undefined) {
            if (typeof body[optField] !== 'string') {
                errors.push({ field: prefix(optField), message: `${optField} must be a string` });
            } else {
                data[optField] = body[optField].trim();
            }
        }
    }

    validateTagsField(body.tags, prefix('tags'), errors, data);

    if (partial && Object.keys(data).length === 0 && errors.length === 0) {
        errors.push({ field: fieldPrefix || 'body', message: 'At least one updatable field is required' });
    }

    if (errors.length > 0) {
        throw new HttpError(400, 'Validation failed', errors);
    }

    return data;
}

/**
 * Validate bulk flashcard creation payload: { deckId?, cards: [...] }.
 * @param {unknown} body
 */
export function validateBulkFlashcardsPayload(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'Validation failed', [
            { field: 'body', message: 'Request body must be a JSON object' },
        ]);
    }

    let defaultDeckId;
    if (body.deckId !== undefined) {
        defaultDeckId = parsePositiveInt(body.deckId, 'deckId');
    }

    if (!Array.isArray(body.cards) || body.cards.length === 0) {
        throw new HttpError(400, 'Validation failed', [
            { field: 'cards', message: 'cards must be a non-empty array' },
        ]);
    }

    const allErrors = [];
    const validatedCards = [];

    for (let i = 0; i < body.cards.length; i += 1) {
        try {
            validatedCards.push(
                validateFlashcardPayload(body.cards[i], {
                    partial: false,
                    defaultDeckId,
                    fieldPrefix: `cards[${i}]`,
                })
            );
        } catch (err) {
            if (err instanceof HttpError && err.details) {
                allErrors.push(...err.details);
            } else {
                throw err;
            }
        }
    }

    if (allErrors.length > 0) {
        throw new HttpError(400, 'Validation failed', allErrors);
    }

    return validatedCards;
}

const ALLOWED_RATINGS = new Set(['again', 'hard', 'good', 'easy']);
const ALLOWED_STUDY_MODES = new Set(['priority', 'sequential', 'shuffle']);

/**
 * Validate study queue mode query parameter.
 * @param {unknown} rawMode
 * @returns {'priority' | 'sequential' | 'shuffle'}
 */
export function validateStudyMode(rawMode) {
    if (!rawMode) {
        return 'priority';
    }
    if (typeof rawMode !== 'string') {
        throw new HttpError(400, 'Validation failed', [
            { field: 'mode', message: 'mode must be one of: priority, sequential, shuffle' },
        ]);
    }
    const normalized = rawMode.trim().toLowerCase();
    if (!ALLOWED_STUDY_MODES.has(normalized)) {
        throw new HttpError(400, 'Validation failed', [
            { field: 'mode', message: 'mode must be one of: priority, sequential, shuffle' },
        ]);
    }
    return /** @type {'priority' | 'sequential' | 'shuffle'} */ (normalized);
}

/**
 * Validate flashcard review submission payload: { rating }.
 * @param {unknown} body
 * @returns {{ rating: 'again' | 'hard' | 'good' | 'easy' }}
 */
export function validateReviewPayload(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'Validation failed', [
            { field: 'body', message: 'Request body must be a JSON object' },
        ]);
    }

    if (typeof body.rating !== 'string') {
        throw new HttpError(400, 'Validation failed', [
            { field: 'rating', message: 'rating must be one of: again, hard, good, easy' },
        ]);
    }

    const normalized = body.rating.trim().toLowerCase();
    if (!ALLOWED_RATINGS.has(normalized)) {
        throw new HttpError(400, 'Validation failed', [
            { field: 'rating', message: 'rating must be one of: again, hard, good, easy' },
        ]);
    }

    return { rating: /** @type {'again' | 'hard' | 'good' | 'easy'} */ (normalized) };
}
