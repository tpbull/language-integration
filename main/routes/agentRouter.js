import express from 'express';
import {
    getAgentHistory,
    clearAgentHistory,
    postAgentChat,
    postAgentGenerate,
} from '../controllers/agentController.js';

const router = express.Router();
router.get('/history', getAgentHistory);
router.delete('/history', clearAgentHistory);
router.post('/chat', postAgentChat);
router.post('/generate', postAgentGenerate);

export default router;
