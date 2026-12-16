/**
 * Normalize tags into an array of unique, trimmed, lowercase non-empty strings.
 * @param {unknown} tags
 * @returns {string[]}
 */
export function normalizeTags(tags) {
    if (!Array.isArray(tags)) return [];
    const seen = new Set();
    const normalized = [];

    for (const raw of tags) {
        if (typeof raw !== 'string') continue;
        const clean = raw.trim().toLowerCase();
        if (clean && !seen.has(clean)) {
            seen.add(clean);
            normalized.push(clean);
        }
    }

    return normalized;
}

/**
 * Safely parse a JSON-encoded tags column into a string array.
 * @param {string | null | undefined} rawTags
 * @returns {string[]}
 */
function parseTagsColumn(rawTags) {
    if (!rawTags) return [];
    try {
        const parsed = JSON.parse(rawTags);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

/**
 * Map a SQLite flashcard row to API camelCase shape.
 * @param {Record<string, unknown> | undefined} row
 */
export function mapFlashcardRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        deckId: row.deck_id,
        front: row.front,
        back: row.back,
        phonetics: row.phonetics ?? '',
        partOfSpeech: row.part_of_speech ?? '',
        exampleSentence: row.example_sentence ?? '',
        exampleTranslation: row.example_translation ?? '',
        notes: row.notes ?? '',
        tags: parseTagsColumn(row.tags),
        masteryScore: Number(row.mastery_score ?? 0),
        reviewCount: Number(row.review_count ?? 0),
        correctCount: Number(row.correct_count ?? 0),
        lastReviewedAt: row.last_reviewed_at ?? null,
        dueAt: row.due_at ?? null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

/**
 * Query flashcards with optional filters: deckId, q, tag, partOfSpeech.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ deckId?: number, q?: string, tag?: string, partOfSpeech?: string }} [filters]
 */
export function listFlashcards(db, { deckId, q, tag, partOfSpeech } = {}) {
    const conditions = [];
    const params = [];

    if (deckId !== undefined) {
        conditions.push('deck_id = ?');
        params.push(deckId);
    }

    if (q) {
        const pattern = `%${q.trim().toLowerCase()}%`;
        conditions.push(
            '(LOWER(front) LIKE ? OR LOWER(back) LIKE ? OR LOWER(example_sentence) LIKE ? OR LOWER(notes) LIKE ?)'
        );
        params.push(pattern, pattern, pattern, pattern);
    }

    if (partOfSpeech) {
        conditions.push('LOWER(part_of_speech) = ?');
        params.push(partOfSpeech.trim().toLowerCase());
    }

    if (tag) {
        const normalizedTag = tag.trim().toLowerCase();
        conditions.push(
            'EXISTS (SELECT 1 FROM json_each(flashcards.tags) WHERE json_each.value = ?)'
        );
        params.push(normalizedTag);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
        .prepare(`SELECT * FROM flashcards ${whereClause} ORDER BY id DESC`)
        .all(...params);

    return rows.map(mapFlashcardRow);
}

/**
 * Fetch a single flashcard by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} id
 */
export function getFlashcardById(db, id) {
    const row = db.prepare('SELECT * FROM flashcards WHERE id = ?').get(id);
    return mapFlashcardRow(row);
}

const INSERT_FLASHCARD_SQL = `
    INSERT INTO flashcards (
        deck_id,
        front,
        back,
        phonetics,
        part_of_speech,
        example_sentence,
        example_translation,
        notes,
        tags
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

/**
 * Create a single flashcard.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} data
 */
export function createFlashcard(db, data) {
    const tagsJson = JSON.stringify(normalizeTags(data.tags));
    const result = db
        .prepare(INSERT_FLASHCARD_SQL)
        .run(
            data.deckId,
            data.front,
            data.back,
            data.phonetics ?? '',
            data.partOfSpeech ?? '',
            data.exampleSentence ?? '',
            data.exampleTranslation ?? '',
            data.notes ?? '',
            tagsJson
        );

    return getFlashcardById(db, Number(result.lastInsertRowid));
}

/**
 * Create multiple flashcards in a single SQLite transaction.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Array<object>} items
 */
export function bulkCreateFlashcards(db, items) {
    const insertStmt = db.prepare(INSERT_FLASHCARD_SQL);
    const createdIds = [];

    db.exec('BEGIN');
    try {
        for (const item of items) {
            const tagsJson = JSON.stringify(normalizeTags(item.tags));
            const result = insertStmt.run(
                item.deckId,
                item.front,
                item.back,
                item.phonetics ?? '',
                item.partOfSpeech ?? '',
                item.exampleSentence ?? '',
                item.exampleTranslation ?? '',
                item.notes ?? '',
                tagsJson
            );
            createdIds.push(Number(result.lastInsertRowid));
        }
        db.exec('COMMIT');
    } catch (err) {
        db.exec('ROLLBACK');
        throw err;
    }

    return createdIds.map((id) => getFlashcardById(db, id));
}

/**
 * Update an existing flashcard.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} id
 * @param {object} updates
 */
export function updateFlashcard(db, id, updates) {
    const columnMap = {
        deckId: 'deck_id',
        front: 'front',
        back: 'back',
        phonetics: 'phonetics',
        partOfSpeech: 'part_of_speech',
        exampleSentence: 'example_sentence',
        exampleTranslation: 'example_translation',
        notes: 'notes',
    };

    const fields = [];
    const params = [];

    for (const [key, column] of Object.entries(columnMap)) {
        if (updates[key] !== undefined) {
            fields.push(`${column} = ?`);
            params.push(updates[key]);
        }
    }

    if (updates.tags !== undefined) {
        fields.push('tags = ?');
        params.push(JSON.stringify(normalizeTags(updates.tags)));
    }

    if (fields.length === 0) {
        return getFlashcardById(db, id);
    }

    fields.push("updated_at = datetime('now')");
    params.push(id);

    const result = db
        .prepare(`UPDATE flashcards SET ${fields.join(', ')} WHERE id = ?`)
        .run(...params);

    if (result.changes === 0) {
        return null;
    }

    return getFlashcardById(db, id);
}

/**
 * Delete a flashcard by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} id
 * @returns {boolean}
 */
export function deleteFlashcard(db, id) {
    const result = db.prepare('DELETE FROM flashcards WHERE id = ?').run(id);
    return result.changes > 0;
}
