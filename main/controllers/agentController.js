import {
    clearChatHistory,
    createChatMessage,
    getChatHistory,
} from '../repositories/chatRepository.js';
import { HttpError } from '../utils/validation.js';
import { detectFlashcardIntent, normalizeGeneratedCards } from '../services/aiAgentService.js';

export function getAgentHistory(req, res) {
    res.json(getChatHistory(req.app.locals.db));
}

export function clearAgentHistory(req, res) {
    clearChatHistory(req.app.locals.db);
    res.status(204).send();
}

export async function postAgentGenerate(req, res) {
    const aiService = req.app.locals.aiService;
    if (!aiService?.isConfigured()) {
        throw new HttpError(503, 'AI service is not configured');
    }
    const body = req.body || {};
    if (typeof body.topic !== 'string' || body.topic.trim().length === 0) {
        throw new HttpError(400, 'Validation failed', [
            { field: 'topic', message: 'topic is required and must be a non-empty string' },
        ]);
    }
    const count = body.count === undefined ? 10 : Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > 20) {
        throw new HttpError(400, 'Validation failed', [
            { field: 'count', message: 'count must be an integer between 1 and 20' },
        ]);
    }

    try {
        const cards = normalizeGeneratedCards(await aiService.generate({
            topic: body.topic.trim(),
            targetLanguage: typeof body.targetLanguage === 'string' ? body.targetLanguage.trim() : '',
            count,
            level: typeof body.level === 'string' ? body.level.trim() : '',
        }), count);
        res.json({ cards });
    } catch (error) {
        console.error('[agentController] generate failed:', error?.status || '', error?.message || error);
        throw new HttpError(502, 'AI provider request failed');
    }
}

export async function postAgentChat(req, res) {
    const aiService = req.app.locals.aiService;
    if (!aiService?.isConfigured()) {
        throw new HttpError(503, 'AI service is not configured');
    }
    const body = req.body || {};
    if (!body.message || typeof body.message !== 'string' || body.message.trim().length === 0) {
        throw new HttpError(400, 'Validation failed', [
            { field: 'message', message: 'message is required and must be a non-empty string' },
        ]);
    }

    const message = body.message.trim();
    const history = getChatHistory(req.app.locals.db);
    createChatMessage(req.app.locals.db, { role: 'user', content: message });

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let fullText = '';
    let generatedCards = null;
    try {
        let deckContext = null;
        if (body.activeDeckId !== undefined) {
            const deckId = Number(body.activeDeckId);
            if (Number.isInteger(deckId) && deckId > 0) {
                const row = req.app.locals.db.prepare(
                    'SELECT name, target_language FROM decks WHERE id = ?'
                ).get(deckId);
                if (row) deckContext = { name: row.name, targetLanguage: row.target_language };
            }
        }

        for await (const event of aiService.streamChat({
            message,
            history,
            deckContext,
            generateCards: Boolean(body.generateCards) || detectFlashcardIntent(message),
        })) {
            if (event.type === 'token') {
                fullText += event.text;
                res.write(`event: token\ndata: ${JSON.stringify({ text: event.text })}\n\n`);
            } else if (event.type === 'cards') {
                generatedCards = normalizeGeneratedCards(event.cards);
                res.write(`event: cards\ndata: ${JSON.stringify({ cards: generatedCards })}\n\n`);
            } else if (event.type === 'done') {
                fullText = event.content || fullText;
            }
        }
        createChatMessage(req.app.locals.db, {
            role: 'assistant',
            content: fullText,
            generatedCards,
        });
        res.write(`event: done\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    } catch (error) {
        console.error('[agentController] chat stream failed:', error?.status || '', error?.message || error);
        res.write(`event: error\ndata: ${JSON.stringify({
            message: 'AI provider request failed',
        })}\n\n`);
    } finally {
        res.end();
    }
}
