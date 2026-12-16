import express from 'express';
import {
    getAllFlashcards,
    getFlashcard,
    postFlashcard,
    postBulkFlashcards,
    patchFlashcard,
    removeFlashcard,
} from '../controllers/flashcardsController.js';
import { postFlashcardReview } from '../controllers/studyController.js';

const router = express.Router();

router.get('/', getAllFlashcards);
router.post('/bulk', postBulkFlashcards);
router.post('/:id/review', postFlashcardReview);
router.post('/', postFlashcard);
router.get('/:id', getFlashcard);
router.patch('/:id', patchFlashcard);
router.delete('/:id', removeFlashcard);

export default router;
