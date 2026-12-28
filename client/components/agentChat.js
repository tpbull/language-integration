import { api } from '../api.js';
import { el, svgIcon, ICONS, showToast } from '../utils/dom.js';

const QUICK_PROMPTS = [
    { label: 'Generate 5 travel phrases', prompt: 'Generate 5 essential travel phrases', generateCards: true },
    { label: 'Explain grammar from this deck', prompt: 'Explain a key grammar pattern useful for this deck', generateCards: false },
    { label: 'Draft 5 daily expressions', prompt: 'Draft 5 everyday conversational expressions', generateCards: true },
];

function appendInlineFormatted(parent, text) {
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
        }
        const token = match[0];
        if (token.startsWith('**') && token.endsWith('**')) {
            parent.appendChild(el('strong', {}, [token.slice(2, -2)]));
        } else if (token.startsWith('`') && token.endsWith('`')) {
            parent.appendChild(el('code', { className: 'ChatInlineCode' }, [token.slice(1, -1)]));
        }
        lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < text.length) {
        parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
}

function renderSafeText(text) {
    const fragment = document.createDocumentFragment();
    const lines = String(text || '').split('\n');
    lines.forEach((line, index) => {
        appendInlineFormatted(fragment, line);
        if (index < lines.length - 1) {
            fragment.appendChild(document.createElement('br'));
        }
    });
    return fragment;
}

function normalizeCardDraft(card) {
    return {
        front: String(card.front || ''),
        back: String(card.back || ''),
        phonetics: String(card.phonetics || ''),
        partOfSpeech: String(card.partOfSpeech || ''),
        exampleSentence: String(card.exampleSentence || ''),
        exampleTranslation: String(card.exampleTranslation || ''),
        notes: String(card.notes || ''),
        tags: Array.isArray(card.tags) ? card.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    };
}

function serializeCardPayload(draft, deckId) {
    return {
        deckId: Number(deckId),
        front: draft.front.trim(),
        back: draft.back.trim(),
        phonetics: draft.phonetics.trim(),
        partOfSpeech: draft.partOfSpeech.trim(),
        exampleSentence: draft.exampleSentence.trim(),
        exampleTranslation: draft.exampleTranslation.trim(),
        notes: draft.notes.trim(),
        tags: draft.tags.map((t) => String(t).trim()).filter(Boolean),
    };
}

export function initAgentChat(containerEl, handlers = {}) {
    if (!containerEl) {
        return { update() {} };
    }

    const localState = {
        decks: [],
        activeDeckId: null,
        decksSignature: '',
        messages: [],
        loadingHistory: false,
        streaming: false,
        abortController: null,
        generateMode: false,
        msgCounter: 0,
        cardStates: new Map(),
        panelStates: new Map(),
    };

    const nextMsgKey = () => `local-${++localState.msgCounter}`;

    function getPanelState(msgKey) {
        if (!localState.panelStates.has(msgKey)) {
            localState.panelStates.set(msgKey, {
                importingBulk: false,
            });
        }
        return localState.panelStates.get(msgKey);
    }

    function getCardState(msgKey, index, card) {
        const key = `${msgKey}:${index}`;
        if (!localState.cardStates.has(key)) {
            localState.cardStates.set(key, {
                selected: true,
                imported: false,
                importing: false,
                editing: false,
                draft: normalizeCardDraft(card),
            });
        }
        return localState.cardStates.get(key);
    }

    // Build static shell once so composer input retains focus across stream tokens.
    const statusDot = el('span', { className: 'StatusDot', 'aria-hidden': 'true' });
    const statusText = el('span', {}, ['Ready']);
    const statusPill = el('span', { className: 'StatusPill' }, [statusDot, statusText]);

    const clearBtn = el('button', {
        type: 'button',
        className: 'IconBtn',
        title: 'Clear chat history',
        'aria-label': 'Clear chat history',
        onClick: handleClearClick,
    }, [ICONS.trash()]);

    const closeBtn = el('button', {
        type: 'button',
        className: 'IconBtn AgentCloseBtn',
        id: 'closeAgentBtn',
        'aria-label': 'Close AI panel',
        onClick: () => handlers.onClose?.(),
    }, [svgIcon(['M18 6L6 18', 'M6 6l18 18'], { size: 18 })]);

    const headerEl = el('div', { className: 'AgentHeader' }, [
        el('div', { className: 'AgentIdentity' }, [
            el('div', { className: 'AgentAvatar', 'aria-hidden': 'true' }, [
                svgIcon(['M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z'], {
                    size: 18,
                    fill: 'currentColor',
                }),
            ]),
            el('div', {}, [
                el('div', { className: 'AgentTitle' }, ['Meo AI']),
                el('div', { className: 'AgentSubtitle' }, ['Language & deck tutor']),
            ]),
        ]),
        el('div', { className: 'AgentHeaderActions' }, [statusPill, clearBtn, closeBtn]),
    ]);

    const messagesEl = el('div', { className: 'AgentMessages', role: 'log', 'aria-live': 'polite' });

    const generateToggleBtn = el('button', {
        type: 'button',
        className: 'GenerateModeToggle',
        'aria-pressed': 'false',
        onClick: () => {
            localState.generateMode = !localState.generateMode;
            syncComposer();
        },
    }, [
        ICONS.sparkle(),
        el('span', {}, ['Generate flashcards']),
    ]);

    const composerInput = el('textarea', {
        className: 'ComposerInput',
        rows: 1,
        placeholder: 'Ask Meo AI anything or request flashcards...',
        'aria-label': 'AI Tutor message input',
        onInput: () => {
            composerInput.style.height = 'auto';
            composerInput.style.height = `${Math.min(composerInput.scrollHeight, 108)}px`;
            syncComposer();
        },
        onKeydown: (event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                if (!localState.streaming && composerInput.value.trim()) {
                    sendMessage(composerInput.value);
                }
            }
        },
    });

    const sendBtn = el('button', {
        type: 'button',
        className: 'ComposerSendBtn',
        'aria-label': 'Send message',
        onClick: () => {
            if (localState.streaming) {
                localState.abortController?.abort();
            } else if (composerInput.value.trim()) {
                sendMessage(composerInput.value);
            }
        },
    }, []);

    const quickChipRow = el('div', { className: 'PromptChipRow' }, QUICK_PROMPTS.map((item) =>
        el('button', {
            type: 'button',
            className: 'PromptChip',
            onClick: () => {
                if (localState.streaming) return;
                sendMessage(item.prompt, { generateCards: item.generateCards });
            },
        }, [item.label])
    ));

    const composerEl = el('div', { className: 'AgentComposer' }, [
        el('div', { className: 'AgentComposerMeta' }, [generateToggleBtn]),
        quickChipRow,
        el('div', { className: 'ComposerBox' }, [composerInput, sendBtn]),
    ]);

    containerEl.replaceChildren(headerEl, messagesEl, composerEl);

    function syncComposer() {
        const hasText = composerInput.value.trim().length > 0;
        clearBtn.disabled = localState.streaming || localState.messages.length === 0;

        statusPill.classList.toggle('is-streaming', localState.streaming);
        statusText.textContent = localState.streaming ? 'Thinking...' : 'Ready';

        generateToggleBtn.classList.toggle('is-active', localState.generateMode);
        generateToggleBtn.setAttribute('aria-pressed', String(localState.generateMode));
        composerInput.placeholder = localState.generateMode
            ? 'Describe the flashcards to generate...'
            : 'Ask Meo AI anything or request flashcards...';

        sendBtn.classList.toggle('is-stop', localState.streaming);
        sendBtn.classList.toggle('is-ready', !localState.streaming && hasText);
        sendBtn.disabled = !localState.streaming && !hasText;
        sendBtn.setAttribute('aria-label', localState.streaming ? 'Stop response' : 'Send message');
        sendBtn.title = localState.streaming ? 'Stop response' : 'Send message';
        sendBtn.replaceChildren(
            localState.streaming
                ? svgIcon(['M7 7h10v10H7z'], { size: 12, fill: 'currentColor' })
                : svgIcon(['M12 19V5', 'M5 12l7-7 7 7'], { size: 16, strokeWidth: 2.2 })
        );

        for (const chip of quickChipRow.querySelectorAll('button')) {
            chip.disabled = localState.streaming;
        }
    }

    function scrollToBottom() {
        messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    async function resolveTargetDeckFromChoice(choice) {
        if (choice.mode === 'existing') {
            const parsed = Number(choice.deckId);
            if (Number.isInteger(parsed) && parsed > 0) {
                const existing = localState.decks.find((d) => d.id === parsed);
                return { deckId: parsed, deckName: existing?.name || 'deck' };
            }
            throw new Error('Select a valid target deck');
        }

        const name = String(choice.newDeck?.name || '').trim();
        if (!name) {
            throw new Error('Deck name is required.');
        }

        const created = await api.createDeck({
            name,
            targetLanguage: String(choice.newDeck?.targetLanguage || '').trim(),
            description: String(choice.newDeck?.description || '').trim(),
        });

        await handlers.onDeckCreated?.(created);
        return { deckId: created.id, deckName: created.name };
    }

    function importSingleCard(msgKey, index, card) {
        const cState = getCardState(msgKey, index, card);
        if (cState.imported || cState.importing) return;

        if (!cState.draft.front.trim() || !cState.draft.back.trim()) {
            showToast('Card front and back are required before importing', { isError: true });
            return;
        }

        const executeImport = async (choice) => {
            cState.importing = true;
            renderMessages();
            try {
                const { deckId, deckName } = await resolveTargetDeckFromChoice(choice);
                await api.createFlashcard(serializeCardPayload(cState.draft, deckId));
                cState.imported = true;
                cState.selected = false;
                cState.editing = false;
                showToast(`Flashcard added to "${deckName}"`);
                await handlers.onCardsImported?.(deckId);
            } finally {
                cState.importing = false;
                renderMessages();
            }
        };

        if (typeof handlers.onRequestImportDeck === 'function') {
            handlers.onRequestImportDeck({ cardCount: 1, onConfirm: executeImport });
        }
    }

    function importSelectedCards(msgKey, cards) {
        const panelState = getPanelState(msgKey);
        if (panelState.importingBulk) return;

        const targets = cards
            .map((card, index) => ({ index, card, cState: getCardState(msgKey, index, card) }))
            .filter(({ cState }) => cState.selected && !cState.imported);

        if (targets.length === 0) return;

        const invalid = targets.find(({ cState }) => !cState.draft.front.trim() || !cState.draft.back.trim());
        if (invalid) {
            showToast('Selected cards need both front and back text', { isError: true });
            return;
        }

        const executeBulkImport = async (choice) => {
            panelState.importingBulk = true;
            renderMessages();
            try {
                const { deckId, deckName } = await resolveTargetDeckFromChoice(choice);
                const payloadCards = targets.map(({ cState }) => serializeCardPayload(cState.draft, deckId));
                await api.bulkCreateFlashcards({ deckId, cards: payloadCards });

                for (const { cState } of targets) {
                    cState.imported = true;
                    cState.selected = false;
                    cState.editing = false;
                }
                showToast(`Imported ${targets.length} flashcard${targets.length === 1 ? '' : 's'} to "${deckName}"`);
                await handlers.onCardsImported?.(deckId);
            } finally {
                panelState.importingBulk = false;
                renderMessages();
            }
        };

        if (typeof handlers.onRequestImportDeck === 'function') {
            handlers.onRequestImportDeck({ cardCount: targets.length, onConfirm: executeBulkImport });
        }
    }

    function buildCandidateEditForm(cState, msgKey) {
        const updateField = (field, value) => {
            cState.draft[field] = value;
        };

        return el('div', { className: 'CandidateEditForm' }, [
            el('div', { className: 'CandidateEditRow' }, [
                el('label', { className: 'CandidateField' }, [
                    el('span', { className: 'CandidateFieldLabel' }, ['Front *']),
                    el('input', {
                        type: 'text',
                        className: 'CandidateInput',
                        value: cState.draft.front,
                        onInput: (e) => updateField('front', e.target.value),
                    }),
                ]),
                el('label', { className: 'CandidateField' }, [
                    el('span', { className: 'CandidateFieldLabel' }, ['Back *']),
                    el('input', {
                        type: 'text',
                        className: 'CandidateInput',
                        value: cState.draft.back,
                        onInput: (e) => updateField('back', e.target.value),
                    }),
                ]),
            ]),
            el('div', { className: 'CandidateEditRow' }, [
                el('label', { className: 'CandidateField' }, [
                    el('span', { className: 'CandidateFieldLabel' }, ['Phonetics']),
                    el('input', {
                        type: 'text',
                        className: 'CandidateInput',
                        value: cState.draft.phonetics,
                        onInput: (e) => updateField('phonetics', e.target.value),
                    }),
                ]),
                el('label', { className: 'CandidateField' }, [
                    el('span', { className: 'CandidateFieldLabel' }, ['Part of speech']),
                    el('input', {
                        type: 'text',
                        className: 'CandidateInput',
                        value: cState.draft.partOfSpeech,
                        onInput: (e) => updateField('partOfSpeech', e.target.value),
                    }),
                ]),
            ]),
            el('label', { className: 'CandidateField' }, [
                el('span', { className: 'CandidateFieldLabel' }, ['Example sentence']),
                el('input', {
                    type: 'text',
                    className: 'CandidateInput',
                    value: cState.draft.exampleSentence,
                    onInput: (e) => updateField('exampleSentence', e.target.value),
                }),
            ]),
            el('label', { className: 'CandidateField' }, [
                el('span', { className: 'CandidateFieldLabel' }, ['Example translation']),
                el('input', {
                    type: 'text',
                    className: 'CandidateInput',
                    value: cState.draft.exampleTranslation,
                    onInput: (e) => updateField('exampleTranslation', e.target.value),
                }),
            ]),
            el('label', { className: 'CandidateField' }, [
                el('span', { className: 'CandidateFieldLabel' }, ['Notes']),
                el('textarea', {
                    className: 'CandidateInput CandidateTextarea',
                    rows: 2,
                    value: cState.draft.notes,
                    onInput: (e) => updateField('notes', e.target.value),
                }),
            ]),
            el('label', { className: 'CandidateField' }, [
                el('span', { className: 'CandidateFieldLabel' }, ['Tags (comma-separated)']),
                el('input', {
                    type: 'text',
                    className: 'CandidateInput',
                    value: cState.draft.tags.join(', '),
                    onInput: (e) => {
                        cState.draft.tags = e.target.value
                            .split(',')
                            .map((t) => t.trim())
                            .filter(Boolean);
                    },
                }),
            ]),
            el('div', { className: 'CandidateEditFooter' }, [
                el('button', {
                    type: 'button',
                    className: 'Btn BtnSecondary BtnSm',
                    onClick: () => {
                        cState.editing = false;
                        renderMessages();
                    },
                }, ['Done']),
            ]),
        ]);
    }

    function buildGeneratedCardsPanel(msg) {
        const msgKey = msg.key;
        const cards = msg.generatedCards;
        const panelState = getPanelState(msgKey);

        const cardEntries = cards.map((card, index) => ({
            index,
            card,
            cState: getCardState(msgKey, index, card),
        }));

        const unimportedCount = cardEntries.filter(({ cState }) => !cState.imported).length;
        const selectedCount = cardEntries.filter(({ cState }) => cState.selected && !cState.imported).length;
        const allSelected = unimportedCount > 0 && selectedCount === unimportedCount;

        const cardNodes = cardEntries.map(({ index, card, cState }) => {
            const draft = cState.draft;
            const checkbox = el('input', {
                type: 'checkbox',
                className: 'CandidateCheckbox',
                checked: cState.selected && !cState.imported,
                disabled: cState.imported || cState.importing || panelState.importingBulk,
                'aria-label': `Select card ${draft.front}`,
                onChange: (event) => {
                    cState.selected = event.target.checked;
                    renderMessages();
                },
            });

            const editBtn = !cState.imported
                ? el('button', {
                    type: 'button',
                    className: 'CandidateLinkBtn',
                    onClick: () => {
                        cState.editing = !cState.editing;
                        renderMessages();
                    },
                }, [cState.editing ? 'Close' : 'Edit'])
                : null;

            const actionControl = cState.imported
                ? el('span', { className: 'AddedBadge' }, [ICONS.check(), 'Added'])
                : el('button', {
                    type: 'button',
                    className: 'Btn BtnSecondary BtnSm CandidateAddBtn',
                    disabled: cState.importing || panelState.importingBulk,
                    onClick: () => importSingleCard(msgKey, index, card),
                }, [cState.importing ? 'Adding...' : 'Add to Deck']);

            const bodyNode = cState.editing
                ? buildCandidateEditForm(cState, msgKey)
                : el('div', { className: 'CandidateBody' }, [
                    el('div', { className: 'CandidateFrontRow' }, [
                        el('span', { className: 'CandidateFront' }, [draft.front]),
                        draft.partOfSpeech ? el('span', { className: 'PosBadge' }, [draft.partOfSpeech]) : null,
                    ]),
                    draft.phonetics ? el('div', { className: 'CandidatePhonetics' }, [draft.phonetics]) : null,
                    el('div', { className: 'CandidateBack' }, [draft.back]),
                    draft.exampleSentence
                        ? el('div', { className: 'CandidateExample' }, [
                            el('div', { className: 'CandidateExampleSentence' }, [draft.exampleSentence]),
                            draft.exampleTranslation
                                ? el('div', { className: 'CandidateExampleTranslation' }, [draft.exampleTranslation])
                                : null,
                        ])
                        : null,
                    draft.notes ? el('div', { className: 'CandidateNotes' }, [draft.notes]) : null,
                    draft.tags.length > 0
                        ? el('div', { className: 'CandidateTags' }, draft.tags.map((tag) =>
                            el('span', { className: 'CandidateTag' }, [tag])
                        ))
                        : null,
                ]);

            return el('div', {
                className: `CandidateCard${cState.imported ? ' is-imported' : ''}${cState.selected && !cState.imported ? ' is-selected' : ''}`,
            }, [
                el('div', { className: 'CandidateCardTop' }, [
                    el('div', { className: 'CandidateCardTopLeft' }, [
                        checkbox,
                        el('span', { className: 'CandidateIndex' }, [`#${index + 1}`]),
                        editBtn,
                    ]),
                    actionControl,
                ]),
                bodyNode,
            ]);
        });

        const bulkImportBtn = unimportedCount > 0
            ? el('button', {
                type: 'button',
                className: 'Btn BtnAccent BtnFull',
                disabled: selectedCount === 0 || panelState.importingBulk,
                onClick: () => importSelectedCards(msgKey, cards),
            }, [
                panelState.importingBulk
                    ? 'Importing...'
                    : `Import Selected (${selectedCount})`,
            ])
            : el('div', { className: 'AllImportedBanner' }, [
                ICONS.check(),
                el('span', {}, ['All suggested cards added to your library']),
            ]);

        return el('div', { className: 'GeneratedCardsPanel' }, [
            el('div', { className: 'SuggestedCardHeader' }, [
                el('span', { className: 'Eyebrow' }, [`SUGGESTED FLASHCARDS (${cards.length})`]),
                unimportedCount > 0
                    ? el('button', {
                        type: 'button',
                        className: 'CandidateLinkBtn',
                        onClick: () => {
                            const nextVal = !allSelected;
                            for (const { cState } of cardEntries) {
                                if (!cState.imported) cState.selected = nextVal;
                            }
                            renderMessages();
                        },
                    }, [allSelected ? 'Deselect all' : 'Select all'])
                    : el('span', { className: 'YellowChip' }, ['Imported']),
            ]),
            el('div', { className: 'CandidateCardList' }, cardNodes),
            bulkImportBtn,
        ]);
    }

    function renderMessages({ scroll = false } = {}) {
        const nodes = [];

        if (localState.loadingHistory) {
            nodes.push(el('div', { className: 'AgentEmptyState' }, [
                el('div', { className: 'AgentEmptyText' }, ['Loading conversation...']),
            ]));
        } else if (localState.messages.length === 0) {
            nodes.push(el('div', { className: 'AgentEmptyState' }, [
                el('div', { className: 'AgentEmptyIcon', 'aria-hidden': 'true' }, [ICONS.sparkle()]),
                el('div', { className: 'AgentEmptyTitle' }, ['Meet Meo AI']),
                el('div', { className: 'AgentEmptyText' }, [
                    'Ask grammar questions, practice phrasing, or request flashcards you can import straight into any deck.',
                ]),
            ]));
        } else {
            for (const msg of localState.messages) {
                if (msg.role === 'user') {
                    nodes.push(el('div', { className: 'ChatBubble ChatBubbleUser' }, [
                        renderSafeText(msg.content),
                    ]));
                } else {
                    const bubbleChildren = [];
                    if (msg.content) {
                        bubbleChildren.push(renderSafeText(msg.content));
                    } else if (msg.isStreaming) {
                        bubbleChildren.push(el('span', { className: 'StreamingDots', 'aria-label': 'Generating response' }, [
                            el('span'),
                            el('span'),
                            el('span'),
                        ]));
                    } else if (msg.error) {
                        bubbleChildren.push(msg.error);
                    }

                    nodes.push(el('div', {
                        className: `ChatBubble ChatBubbleAssistant${msg.error ? ' is-error' : ''}`,
                    }, bubbleChildren));

                    if (Array.isArray(msg.generatedCards) && msg.generatedCards.length > 0) {
                        nodes.push(buildGeneratedCardsPanel(msg));
                    }
                }
            }
        }

        messagesEl.replaceChildren(...nodes);
        if (scroll) {
            scrollToBottom();
        }
    }

    async function loadHistory() {
        localState.loadingHistory = true;
        renderMessages();
        try {
            const history = await api.getChatHistory();
            localState.messages = Array.isArray(history)
                ? history.map((item) => ({
                    key: `db-${item.id}`,
                    id: item.id,
                    role: item.role,
                    content: item.content || '',
                    generatedCards: Array.isArray(item.generatedCards) ? item.generatedCards : null,
                }))
                : [];
        } catch (err) {
            showToast(err.message || 'Failed to load chat history', { isError: true });
        } finally {
            localState.loadingHistory = false;
            syncComposer();
            renderMessages({ scroll: true });
        }
    }

    async function sendMessage(rawText, options = {}) {
        const message = String(rawText || '').trim();
        if (!message || localState.streaming) return;

        const generateCards = options.generateCards ?? localState.generateMode;
        const userMsg = { key: nextMsgKey(), role: 'user', content: message };
        const assistantMsg = {
            key: nextMsgKey(),
            role: 'assistant',
            content: '',
            generatedCards: null,
            isStreaming: true,
        };

        localState.messages.push(userMsg, assistantMsg);
        localState.streaming = true;
        const controller = new AbortController();
        localState.abortController = controller;

        composerInput.value = '';
        composerInput.style.height = 'auto';
        syncComposer();
        renderMessages({ scroll: true });

        try {
            await api.streamChat(
                {
                    message,
                    activeDeckId: localState.activeDeckId ?? undefined,
                    generateCards,
                },
                {
                    signal: controller.signal,
                    onEvent(event) {
                        if (event.type === 'token' && typeof event.text === 'string') {
                            assistantMsg.content += event.text;
                            renderMessages({ scroll: true });
                        } else if (event.type === 'cards' && Array.isArray(event.cards)) {
                            assistantMsg.generatedCards = event.cards;
                            renderMessages({ scroll: true });
                        } else if (event.type === 'error') {
                            assistantMsg.error = event.message || 'AI provider request failed';
                            renderMessages({ scroll: true });
                        }
                    },
                }
            );
        } catch (err) {
            if (err.name === 'AbortError') {
                if (!assistantMsg.content) {
                    assistantMsg.content = 'Response stopped.';
                }
            } else {
                assistantMsg.error = err.message || 'Unable to reach AI tutor.';
                showToast(assistantMsg.error, { isError: true });
            }
        } finally {
            assistantMsg.isStreaming = false;
            localState.streaming = false;
            localState.abortController = null;
            syncComposer();
            renderMessages({ scroll: true });
        }
    }

    function handleClearClick() {
        if (localState.streaming || localState.messages.length === 0) return;

        const doClear = async () => {
            try {
                await api.clearChatHistory();
                localState.messages = [];
                localState.cardStates.clear();
                localState.panelStates.clear();
                syncComposer();
                renderMessages();
                showToast('Chat history cleared');
            } catch (err) {
                showToast(err.message || 'Failed to clear chat history', { isError: true });
            }
        };

        if (typeof handlers.onConfirmClear === 'function') {
            handlers.onConfirmClear(doClear);
        } else {
            doClear();
        }
    }

    function update(appState) {
        const nextDecks = Array.isArray(appState.decks) ? appState.decks : [];
        const nextActiveId = appState.activeDeckId ?? null;
        const nextSignature = `${nextActiveId}|${nextDecks.map((d) => `${d.id}:${d.name}`).join(',')}`;

        localState.decks = nextDecks;
        localState.activeDeckId = nextActiveId;

        if (nextSignature !== localState.decksSignature) {
            localState.decksSignature = nextSignature;
            if (!localState.loadingHistory) {
                const hasAnyGeneratedCards = localState.messages.some(
                    (m) => Array.isArray(m.generatedCards) && m.generatedCards.length > 0
                );
                if (hasAnyGeneratedCards) {
                    renderMessages();
                }
            }
        }
    }

    syncComposer();
    loadHistory();

    return { update };
}
