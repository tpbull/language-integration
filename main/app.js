import path from 'node:path';
import express from 'express';
import { PROJECT_ROOT } from './db/database.js';
import decksRouter from './routes/decksRouter.js';
import flashcardsRouter from './routes/flashcardsRouter.js';
import agentRouter from './routes/agentRouter.js';
import { AiAgentService } from './services/aiAgentService.js';

/**
 * Create and configure the Express application.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {import('express').Express}
 */
export function createApp(db, options = {}) {
    const app = express();
    app.locals.db = db;
    app.locals.aiService = options.aiService || new AiAgentService();

    app.use(express.json({ limit: '1mb' }));

    app.use((req, res, next) => {
        const start = Date.now();
        res.on('finish', () => {
            if (process.env.NODE_ENV !== 'test') {
                const durationMs = Date.now() - start;
                console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${durationMs}ms)`);
            }
        });
        next();
    });

    // Expose only explicit frontend directories so server code and .env remain unreachable
    app.use('/styles', express.static(path.join(PROJECT_ROOT, 'styles')));
    app.use('/client', express.static(path.join(PROJECT_ROOT, 'client')));

    app.get('/', (req, res, next) => {
        res.sendFile(path.join(PROJECT_ROOT, 'index.html'), (err) => {
            if (err) next(err);
        });
    });

    app.get('/api/health', (req, res) => {
        res.json({
            status: 'ok',
            timestamp: new Date().toISOString(),
        });
    });

    app.use('/api/decks', decksRouter);
    app.use('/api/flashcards', flashcardsRouter);
    app.use('/api/agent', agentRouter);

    app.use((req, res) => {
        if (req.path.startsWith('/api')) {
            return res.status(404).json({ error: 'API endpoint not found' });
        }
        return res.status(404).send('Page not found');
    });

    app.use((err, req, res, _next) => {
        const isJsonParseError = err.type === 'entity.parse.failed';
        const status = err.status || (isJsonParseError ? 400 : 500);
        const message = isJsonParseError ? 'Invalid JSON payload' : err.message || 'Internal Server Error';

        if (process.env.NODE_ENV !== 'test') {
            console.error(err);
        }

        if (req.path.startsWith('/api')) {
            const payload = { error: message };
            if (err.details) {
                payload.details = err.details;
            }
            return res.status(status).json(payload);
        }
        return res.status(status).send(message);
    });

    return app;
}
