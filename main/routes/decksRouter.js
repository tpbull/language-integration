import express from 'express';
import {
    getAllDecks,
    getDeck,
    postDeck,
    patchDeck,
    removeDeck,
} from '../controllers/decksController.js';

const router = express.Router();

router.get('/', getAllDecks);
router.get('/:id', getDeck);
router.post('/', postDeck);
router.patch('/:id', patchDeck);
router.delete('/:id', removeDeck);

export default router;
