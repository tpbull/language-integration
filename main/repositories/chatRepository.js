export function getChatHistory(db) {
    return db.prepare(
        `SELECT id, role, content, generated_cards, created_at
         FROM chat_messages
         ORDER BY id ASC`
    ).all().map(mapChatMessage);
}

export function createChatMessage(db, { role, content, generatedCards = null }) {
    const generatedCardsJson = generatedCards ? JSON.stringify(generatedCards) : null;
    const result = db.prepare(
        `INSERT INTO chat_messages (role, content, generated_cards)
         VALUES (?, ?, ?)`
    ).run(role, content, generatedCardsJson);
    const row = db.prepare(
        `SELECT id, role, content, generated_cards, created_at
         FROM chat_messages WHERE id = ?`
    ).get(result.lastInsertRowid);
    return mapChatMessage(row);
}

export function clearChatHistory(db) {
    db.prepare('DELETE FROM chat_messages').run();
}

function mapChatMessage(row) {
    if (!row) return null;
    let generatedCards = null;
    if (row.generated_cards) {
        try {
            generatedCards = JSON.parse(row.generated_cards);
        } catch {
            generatedCards = null;
        }
    }
    return {
        id: Number(row.id),
        role: row.role,
        content: row.content,
        generatedCards,
        createdAt: row.created_at,
    };
}
