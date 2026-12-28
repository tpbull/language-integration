import { GoogleGenAI, Type } from '@google/genai';

export function detectFlashcardIntent(message) {
    if (typeof message !== 'string') return false;
    const text = message.trim();
    if (!text) return false;
    const hasActionVerb = /\b(generate|create|make|build|draft|prepare|produce|give me|suggest|write)\b/i.test(text);
    const hasCardTarget = /\b(flash\s*cards?|cards?|deck|desk)\b/i.test(text);
    return hasActionVerb && hasCardTarget;
}

export function extractRequestedCardCount(message, defaultCount = 10, maxCount = 20) {
    if (typeof message !== 'string') return defaultCount;
    const match = message.match(/\b(\d{1,3})\s*(?:flash\s*cards?|cards?|words?|phrases?)\b/i);
    if (!match) return defaultCount;
    const parsed = Number(match[1]);
    if (!Number.isInteger(parsed) || parsed < 1) return defaultCount;
    return Math.min(maxCount, parsed);
}

export function normalizeGeneratedCards(rawCards, count = 20) {
    if (!Array.isArray(rawCards)) return [];
    return rawCards.slice(0, Math.max(1, Math.min(20, Number(count) || 20)))
        .filter((card) => card && typeof card === 'object')
        .map((card) => ({
            front: typeof card.front === 'string' ? card.front.trim() : '',
            back: typeof card.back === 'string' ? card.back.trim() : '',
            phonetics: typeof card.phonetics === 'string' ? card.phonetics.trim() : '',
            partOfSpeech: typeof card.partOfSpeech === 'string' ? card.partOfSpeech.trim() : '',
            exampleSentence: typeof card.exampleSentence === 'string' ? card.exampleSentence.trim() : '',
            exampleTranslation: typeof card.exampleTranslation === 'string' ? card.exampleTranslation.trim() : '',
            notes: typeof card.notes === 'string' ? card.notes.trim() : '',
            tags: Array.isArray(card.tags)
                ? [...new Set(card.tags.filter((tag) => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean))]
                : [],
        }))
        .filter((card) => card.front && card.back);
}

export class AiAgentService {
    constructor({ apiKey = process.env.GEMINI_API_KEY, model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' } = {}) {
        this.apiKey = apiKey;
        this.model = model;
        this.client = apiKey ? new GoogleGenAI({ apiKey }) : null;
    }

    isConfigured() {
        return Boolean(this.apiKey);
    }

    async *streamChat({ message, history = [], deckContext = null, generateCards = false }) {
        if (!this.isConfigured()) throw new Error('AI service is not configured');

        const context = deckContext
            ? `Active deck: ${deckContext.name || 'Unknown'}; target language: ${deckContext.targetLanguage || 'unspecified'}.`
            : '';
        const cardInstruction = generateCards
            ? ' Provide a concise, helpful explanation only; structured flashcards will be generated separately and attached automatically.'
            : '';
        const contents = [
            ...history.slice(-12).map((item) => ({
                role: item.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: item.content }],
            })),
            { role: 'user', parts: [{ text: `${message}${cardInstruction}` }] },
        ];

        const response = await this.client.models.generateContentStream({
            model: this.model,
            contents,
            config: {
                systemInstruction: `You are a helpful language tutor. ${context}`,
            },
        });

        let fullText = '';
        for await (const chunk of response) {
            const text = typeof chunk.text === 'string' ? chunk.text : '';
            if (text) {
                fullText += text;
                yield { type: 'token', text };
            }
        }

        if (generateCards) {
            const requestedCount = extractRequestedCardCount(message, 10, 20);
            const cards = await this.generate({
                topic: message,
                targetLanguage: deckContext?.targetLanguage || '',
                count: requestedCount,
            });
            yield { type: 'cards', cards };
        }
        yield { type: 'done', content: fullText };
    }

    async generate({ topic, targetLanguage = '', count = 10, level = '' }) {
        if (!this.isConfigured()) throw new Error('AI service is not configured');
        const normalizedCount = Math.max(1, Math.min(20, Number(count) || 10));
        const prompt = [
            `Create ${normalizedCount} useful language flashcards.`,
            topic ? `Topic: ${topic}.` : '',
            targetLanguage ? `Target language: ${targetLanguage}.` : '',
            level ? `Learner level: ${level}.` : '',
        ].filter(Boolean).join(' ');

        const cardSchema = {
            type: Type.OBJECT,
            properties: {
                front: { type: Type.STRING },
                back: { type: Type.STRING },
                phonetics: { type: Type.STRING },
                partOfSpeech: { type: Type.STRING },
                exampleSentence: { type: Type.STRING },
                exampleTranslation: { type: Type.STRING },
                notes: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['front', 'back'],
        };

        const response = await this.client.models.generateContent({
            model: this.model,
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            config: {
                responseMimeType: 'application/json',
                responseSchema: {
                    type: Type.ARRAY,
                    items: cardSchema,
                },
            },
        });

        const text = typeof response.text === 'string' ? response.text : '';
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch {
            throw new Error('AI provider returned invalid JSON');
        }
        const cards = normalizeGeneratedCards(parsed, normalizedCount);
        if (cards.length === 0) throw new Error('AI provider returned no valid flashcards');
        return cards;
    }
}
