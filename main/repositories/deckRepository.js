/**
 * Map a SQLite deck row (with aggregated counts) to API camelCase shape.
 * @param {Record<string, unknown> | undefined} row
 */
function mapDeckRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        name: row.name,
        description: row.description ?? '',
        targetLanguage: row.target_language ?? '',
        cardCount: Number(row.card_count ?? 0),
        masteredCount: Number(row.mastered_count ?? 0),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

const DECK_SELECT_SQL = `
    SELECT
        d.id,
        d.name,
        d.description,
        d.target_language,
        d.created_at,
        d.updated_at,
        COUNT(f.id) AS card_count,
        COALESCE(SUM(CASE WHEN f.mastery_score >= 80 THEN 1 ELSE 0 END), 0) AS mastered_count
    FROM decks d
    LEFT JOIN flashcards f ON f.deck_id = d.id
`;

/**
 * List all decks with cardCount and masteredCount.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function listDecks(db) {
    const rows = db
        .prepare(`${DECK_SELECT_SQL} GROUP BY d.id ORDER BY d.id ASC`)
        .all();
    return rows.map(mapDeckRow);
}

/**
 * Fetch a single deck by ID with cardCount and masteredCount.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} id
 */
export function getDeckById(db, id) {
    const row = db
        .prepare(`${DECK_SELECT_SQL} WHERE d.id = ? GROUP BY d.id`)
        .get(id);
    return mapDeckRow(row);
}

/**
 * Create a new deck.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ name: string, description?: string, targetLanguage?: string }} data
 */
export function createDeck(db, { name, description = '', targetLanguage = '' }) {
    const result = db
        .prepare(
            `INSERT INTO decks (name, description, target_language)
              VALUES (?, ?, ?)`
        )
        .run(name, description, targetLanguage);

    return getDeckById(db, Number(result.lastInsertRowid));
}

/**
 * Update an existing deck's metadata.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} id
 * @param {{ name?: string, description?: string, targetLanguage?: string }} updates
 */
export function updateDeck(db, id, updates) {
    const fields = [];
    const params = [];

    if (updates.name !== undefined) {
        fields.push('name = ?');
        params.push(updates.name);
    }
    if (updates.description !== undefined) {
        fields.push('description = ?');
        params.push(updates.description);
    }
    if (updates.targetLanguage !== undefined) {
        fields.push('target_language = ?');
        params.push(updates.targetLanguage);
    }

    if (fields.length === 0) {
        return getDeckById(db, id);
    }

    fields.push("updated_at = datetime('now')");
    params.push(id);

    const result = db
        .prepare(`UPDATE decks SET ${fields.join(', ')} WHERE id = ?`)
        .run(...params);

    if (result.changes === 0) {
        return null;
    }

    return getDeckById(db, id);
}

/**
 * Delete a deck by ID (cascades to flashcards and study_reviews).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} id
 * @returns {boolean}
 */
export function deleteDeck(db, id) {
    const result = db.prepare('DELETE FROM decks WHERE id = ?').run(id);
    return result.changes > 0;
}
