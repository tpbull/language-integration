import { initDatabase } from './db/database.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;
const db = initDatabase();
const app = createApp(db);

const server = app.listen(port, () => {
    console.log(`Server is running at http://localhost:${port}`);
});

function shutdown() {
    server.close(() => {
        db.close();
        process.exit(0);
    });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
