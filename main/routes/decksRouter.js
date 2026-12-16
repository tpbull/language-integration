import express from 'express';
import {
    getAllDecks,
    getDeck,
    postDeck,
    patchDeck,
    removeDeck,
} from '../controllers/decksController.js';
import { getDeckStudyQueue, getDeckStats } from '../controllers/studyController.js';

const router = express.Router();

router.get('/', getAllDecks);
router.get('/:id/study', getDeckStudyQueue);
router.get('/:id/stats', getDeckStats);
router.get('/:id', getDeck);
router.post('/', postDeck);
router.patch('/:id', patchDeck);
router.delete('/:id', removeDeck);

export default router;
