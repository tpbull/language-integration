import { api } from '../api.js';
import { getActiveDeck } from '../state.js';
import { el, ICONS, showToast } from '../utils/dom.js';

const STUDY_MODES = [
    { id: 'priority', label: 'Priority', hint: 'Due & lowest mastery first' },
    { id: 'shuffle', label: 'Shuffle', hint: 'Randomized order' },
    { id: 'sequential', label: 'Sequential', hint: 'Original card order' },
];

const RATING_OPTIONS = [
    { id: 'again', key: '1', label: 'Again', sublabel: 'Now', className: 'is-again' },
    { id: 'hard', key: '2', label: 'Hard', sublabel: '10m', className: 'is-hard' },
    { id: 'good', key: '3', label: 'Good', sublabel: '1d', className: 'is-good' },
    { id: 'easy', key: '4', label: 'Easy', sublabel: '4d', className: 'is-easy' },
];

const KEY_TO_RATING = {
    '1': 'again',
    '2': 'hard',
    '3': 'good',
    '4': 'easy',
};

const session = {
    deckId: null,
    mode: 'priority',
    queue: [],
    currentIndex: 0,
    isFlipped: false,
    loading: false,
    error: null,
    submitting: false,
    completed: false,
    stats: null,
    ratings: { again: 0, hard: 0, good: 0, easy: 0 },
    missedCards: [],
    isMissedOnlyRun: false,
    loadToken: 0,
    rootEl: null,
    handlers: null,
};

function resetSessionProgress() {
    session.currentIndex = 0;
    session.isFlipped = false;
    session.submitting = false;
    session.completed = false;
    session.ratings = { again: 0, hard: 0, good: 0, easy: 0 };
    session.missedCards = [];
}

/**
 * Build the shared Manage Cards / Study Mode segmented switcher.
 * @param {'manage' | 'study'} activeView
 * @param {(viewMode: string) => void} onSelectView
 * @returns {HTMLElement}
 */
export function buildViewModeSwitcher(activeView, onSelectView) {
    return el('div', { className: 'ViewModeSwitch', role: 'group', 'aria-label': 'Workspace mode' }, [
        el(
            'button',
            {
                type: 'button',
                className: `ViewModeBtn${activeView === 'manage' ? ' is-active' : ''}`,
                'aria-pressed': activeView === 'manage' ? 'true' : 'false',
                onClick: () => {
                    if (activeView !== 'manage') onSelectView('manage');
                },
            },
            ['Manage Cards']
        ),
        el(
            'button',
            {
                type: 'button',
                className: `ViewModeBtn${activeView === 'study' ? ' is-active' : ''}`,
                'aria-pressed': activeView === 'study' ? 'true' : 'false',
                onClick: () => {
                    if (activeView !== 'study') onSelectView('study');
                },
            },
            [ICONS.play(), el('span', {}, ['Study Mode'])]
        ),
    ]);
}

/**
 * Build a compact deck mastery progress strip from deck or stats counts.
 * @param {{ totalCards: number, masteredCards: number, masteryPct: number, dueCards?: number }} metrics
 * @returns {HTMLElement}
 */
export function buildDeckMasteryStrip(metrics) {
    const pct = Math.max(0, Math.min(100, Math.round(metrics.masteryPct ?? 0)));
    const parts = [
        `${metrics.masteredCards}/${metrics.totalCards} mastered`,
        `${pct}% mastery`,
    ];
    if (typeof metrics.dueCards === 'number') {
        parts.push(`${metrics.dueCards} due`);
    }

    return el('div', { className: 'DeckMasteryIndicator' }, [
        el('div', { className: 'DeckMasteryMeta' }, [parts.join(' · ')]),
        el('div', { className: 'ProgressTrack ProgressTrackCompact' }, [
            el('div', {
                className: 'ProgressFill',
                style: `width: ${pct}%`,
            }),
        ]),
    ]);
}

function getDisplayMetrics(deck) {
    if (session.stats && session.stats.deckId === deck.id) {
        return {
            totalCards: session.stats.totalCards,
            masteredCards: session.stats.masteredCards,
            masteryPct: session.stats.averageMastery,
            dueCards: session.stats.dueCards,
        };
    }

    const totalCards = Number(deck.cardCount ?? 0);
    const masteredCards = Number(deck.masteredCount ?? 0);
    const masteryPct = totalCards > 0 ? Math.round((masteredCards / totalCards) * 100) : 0;
    return { totalCards, masteredCards, masteryPct };
}

function updateHeaderMasteryUI(deck) {
    const host = document.getElementById('studyHeaderMasteryHost');
    if (!host || !deck) return;
    host.replaceChildren(buildDeckMasteryStrip(getDisplayMetrics(deck)));
}

function updateFlipDomState() {
    if (!session.rootEl) return;

    const cardInner = session.rootEl.querySelector('#studyCardInner');
    const cardTrigger = session.rootEl.querySelector('#studyCardTrigger');
    if (cardInner) {
        cardInner.classList.toggle('is-flipped', session.isFlipped);
    }
    if (cardTrigger) {
        cardTrigger.setAttribute('aria-pressed', session.isFlipped ? 'true' : 'false');
    }

    const ratingHint = session.rootEl.querySelector('#studyRatingHint');
    if (ratingHint) {
        ratingHint.textContent = session.isFlipped
            ? 'Rate how well you remembered (keys 1–4)'
            : 'Flip the card (Space) to reveal the answer before rating';
        ratingHint.classList.toggle('is-ready', session.isFlipped);
    }

    session.rootEl.querySelectorAll('.StudyRatingBtn').forEach((btn) => {
        btn.disabled = !session.isFlipped || session.submitting;
    });
}

function toggleFlip() {
    if (session.loading || session.completed || session.queue.length === 0) return;
    session.isFlipped = !session.isFlipped;
    updateFlipDomState();
}

function goToCard(delta) {
    if (session.loading || session.completed || session.queue.length === 0) return;
    const nextIndex = session.currentIndex + delta;
    if (nextIndex < 0 || nextIndex >= session.queue.length) return;
    session.currentIndex = nextIndex;
    session.isFlipped = false;
    renderStudyStage();
}

async function handleRate(rating) {
    if (!session.isFlipped || session.submitting || session.completed) return;
    const card = session.queue[session.currentIndex];
    if (!card) return;

    session.submitting = true;
    updateFlipDomState();

    try {
        const result = await api.submitReview(card.id, rating);
        const updatedCard = result?.card || card;
        session.queue[session.currentIndex] = updatedCard;
        session.ratings[rating] = (session.ratings[rating] || 0) + 1;

        if (rating === 'again') {
            const alreadyMissed = session.missedCards.some((c) => c.id === updatedCard.id);
            if (!alreadyMissed) {
                session.missedCards.push(updatedCard);
            }
        }

        const freshStats = await api.getDeckStats(session.deckId).catch(() => null);
        if (freshStats) {
            session.stats = freshStats;
            const deck = session.handlers?.getDeckById?.(session.deckId);
            if (deck) {
                updateHeaderMasteryUI(deck);
            }
        }
        session.handlers?.onStudyProgressUpdated?.();

        if (session.currentIndex + 1 < session.queue.length) {
            session.currentIndex += 1;
            session.isFlipped = false;
            session.submitting = false;
            renderStudyStage();
        } else {
            session.completed = true;
            session.submitting = false;
            renderStudyStage();
        }
    } catch (err) {
        session.submitting = false;
        updateFlipDomState();
        showToast(err.message || 'Failed to save review', { isError: true });
    }
}

function startMissedCardsSession() {
    if (session.missedCards.length === 0) return;
    session.queue = [...session.missedCards];
    session.isMissedOnlyRun = true;
    resetSessionProgress();
    renderStudyStage();
}

async function loadStudySession(deckId, mode = session.mode) {
    const token = ++session.loadToken;
    session.deckId = deckId;
    session.mode = mode;
    session.loading = true;
    session.error = null;
    session.isMissedOnlyRun = false;
    resetSessionProgress();
    renderStudyStage();

    try {
        const [queuePayload, statsPayload] = await Promise.all([
            api.getStudyQueue(deckId, mode),
            api.getDeckStats(deckId),
        ]);

        if (token !== session.loadToken) return;

        session.queue = Array.isArray(queuePayload?.cards) ? queuePayload.cards : [];
        session.stats = statsPayload || null;
        session.loading = false;
        renderStudyStage();

        const deck = session.handlers?.getDeckById?.(deckId);
        if (deck) {
            updateHeaderMasteryUI(deck);
        }
    } catch (err) {
        if (token !== session.loadToken) return;
        session.loading = false;
        session.error = err.message || 'Failed to load study session';
        renderStudyStage();
    }
}

function buildTagChips(tags) {
    if (!Array.isArray(tags) || tags.length === 0) return null;
    return el(
        'div',
        { className: 'StudyTagList' },
        tags.map((tag) => el('span', { className: 'StudyTagChip' }, [`#${tag}`]))
    );
}

function buildActiveCardView(card) {
    const total = session.queue.length;
    const position = session.currentIndex + 1;
    const progressPct = Math.round((position / total) * 100);
    const cardMasteryPct = Math.round(Number(card.masteryScore ?? 0));

    const frontFace = el('div', { className: 'StudyCardFace StudyCardFront' }, [
        el('div', { className: 'StudyCardFaceTop' }, [
            el('div', { className: 'FlashcardBadges' }, [
                card.partOfSpeech ? el('span', { className: 'PosBadge' }, [card.partOfSpeech]) : null,
                el('span', { className: 'MasteryBadge' }, [`${cardMasteryPct}% mastery`]),
            ]),
            el('span', { className: 'Eyebrow' }, ['FRONT']),
        ]),
        el('div', { className: 'StudyCardBody StudyCardBodyCenter' }, [
            el('div', { className: 'StudyCardPrompt' }, [card.front]),
            card.phonetics ? el('div', { className: 'StudyCardPhonetics' }, [card.phonetics]) : null,
        ]),
        el('div', { className: 'StudyCardFaceFooter' }, [
            buildTagChips(card.tags),
            el('span', { className: 'StudyFlipCue' }, ['Click card or press Space to reveal answer']),
        ]),
    ]);

    const backFace = el('div', { className: 'StudyCardFace StudyCardBack' }, [
        el('div', { className: 'StudyCardFaceTop' }, [
            el('div', { className: 'FlashcardBadges' }, [
                card.partOfSpeech ? el('span', { className: 'PosBadge' }, [card.partOfSpeech]) : null,
                el('span', { className: 'MasteryBadge' }, [`${cardMasteryPct}% mastery`]),
            ]),
            el('span', { className: 'Eyebrow' }, ['ANSWER']),
        ]),
        el('div', { className: 'StudyCardBody' }, [
            el('div', { className: 'StudyCardFrontReminder' }, [
                card.front,
                card.phonetics ? ` · ${card.phonetics}` : '',
            ]),
            el('div', { className: 'StudyCardAnswer' }, [card.back]),
            card.exampleSentence || card.exampleTranslation
                ? el('div', { className: 'FlashcardExample StudyCardExample' }, [
                      card.exampleSentence
                          ? el('div', { className: 'FlashcardExampleSentence' }, [card.exampleSentence])
                          : null,
                      card.exampleTranslation
                          ? el('div', { className: 'FlashcardExampleTranslation' }, [
                                card.exampleTranslation,
                            ])
                          : null,
                  ])
                : null,
            card.notes ? el('div', { className: 'StudyCardNotes' }, [card.notes]) : null,
        ]),
        el('div', { className: 'StudyCardFaceFooter' }, [
            buildTagChips(card.tags),
            el('span', { className: 'StudyFlipCue' }, ['Space to flip back']),
        ]),
    ]);

    const cardTrigger = el(
        'div',
        {
            id: 'studyCardTrigger',
            className: 'StudyCardTrigger',
            role: 'button',
            tabIndex: 0,
            'aria-pressed': session.isFlipped ? 'true' : 'false',
            'aria-label': 'Flip flashcard',
            onClick: () => toggleFlip(),
        },
        [
            el(
                'div',
                {
                    id: 'studyCardInner',
                    className: `StudyCardInner${session.isFlipped ? ' is-flipped' : ''}`,
                },
                [frontFace, backFace]
            ),
        ]
    );

    const ratingButtons = RATING_OPTIONS.map((opt) =>
        el(
            'button',
            {
                type: 'button',
                className: `StudyRatingBtn ${opt.className}`,
                disabled: !session.isFlipped || session.submitting,
                onClick: (event) => {
                    event.currentTarget.blur();
                    handleRate(opt.id);
                },
            },
            [
                el('span', { className: 'StudyRatingKey' }, [opt.key]),
                el('span', { className: 'StudyRatingLabel' }, [opt.label]),
                el('span', { className: 'StudyRatingInterval' }, [opt.sublabel]),
            ]
        )
    );

    return el('div', { className: 'StudyArena' }, [
        el('div', { className: 'StudyProgressRow' }, [
            el('span', { className: 'StudyProgressLabel' }, [
                `${session.isMissedOnlyRun ? 'Missed cards · ' : ''}Card ${position} of ${total}`,
            ]),
            el('div', { className: 'ProgressTrack StudyProgressTrack' }, [
                el('div', {
                    className: 'ProgressFill StudyProgressFill',
                    style: `width: ${progressPct}%`,
                }),
            ]),
            el('span', { className: 'StudyProgressPct' }, [`${progressPct}%`]),
        ]),
        el('div', { className: 'StudyCardScene' }, [cardTrigger]),
        el('div', { className: 'StudyNavRow' }, [
            el(
                'button',
                {
                    type: 'button',
                    className: 'Btn BtnSecondary BtnSm',
                    disabled: session.currentIndex === 0,
                    onClick: (event) => {
                        event.currentTarget.blur();
                        goToCard(-1);
                    },
                },
                ['← Previous']
            ),
            el(
                'button',
                {
                    type: 'button',
                    className: 'Btn BtnSecondary BtnSm StudyFlipBtn',
                    onClick: () => toggleFlip(),
                },
                [ICONS.flip(), el('span', {}, ['Flip card (Space)'])]
            ),
            el(
                'button',
                {
                    type: 'button',
                    className: 'Btn BtnSecondary BtnSm',
                    disabled: session.currentIndex >= total - 1,
                    onClick: (event) => {
                        event.currentTarget.blur();
                        goToCard(1);
                    },
                },
                ['Next →']
            ),
        ]),
        el('div', { className: 'StudyRatingSection' }, [
            el(
                'div',
                {
                    id: 'studyRatingHint',
                    className: `StudyRatingHint${session.isFlipped ? ' is-ready' : ''}`,
                },
                [
                    session.isFlipped
                        ? 'Rate how well you remembered (keys 1–4)'
                        : 'Flip the card (Space) to reveal the answer before rating',
                ]
            ),
            el('div', { className: 'StudyRatingGrid' }, ratingButtons),
        ]),
    ]);
}

function buildSessionSummaryView() {
    const totalReviewed =
        session.ratings.again + session.ratings.hard + session.ratings.good + session.ratings.easy;
    const recalledCount = totalReviewed - session.ratings.again;
    const accuracyPct = totalReviewed > 0 ? Math.round((recalledCount / totalReviewed) * 100) : 0;

    return el('div', { className: 'StudySummaryCard' }, [
        el('div', { className: 'StudySummaryHeader' }, [
            el('span', { className: 'StudySummaryBadge' }, [ICONS.check(), el('span', {}, ['Session complete'])]),
            el('h2', { className: 'StudySummaryTitle' }, [
                totalReviewed > 0
                    ? `You reviewed ${totalReviewed} ${totalReviewed === 1 ? 'card' : 'cards'}`
                    : 'Session complete',
            ]),
            el('p', { className: 'StudySummarySubtitle' }, [
                `Recall accuracy: ${accuracyPct}% (${recalledCount} of ${totalReviewed} recalled)`,
            ]),
        ]),
        el('div', { className: 'StudySummaryStats' }, [
            el('div', { className: 'StudySummaryStat is-again' }, [
                el('span', { className: 'Eyebrow' }, ['AGAIN']),
                el('div', { className: 'StudySummaryStatValue' }, [String(session.ratings.again)]),
            ]),
            el('div', { className: 'StudySummaryStat is-hard' }, [
                el('span', { className: 'Eyebrow' }, ['HARD']),
                el('div', { className: 'StudySummaryStatValue' }, [String(session.ratings.hard)]),
            ]),
            el('div', { className: 'StudySummaryStat is-good' }, [
                el('span', { className: 'Eyebrow' }, ['GOOD']),
                el('div', { className: 'StudySummaryStatValue' }, [String(session.ratings.good)]),
            ]),
            el('div', { className: 'StudySummaryStat is-easy' }, [
                el('span', { className: 'Eyebrow' }, ['EASY']),
                el('div', { className: 'StudySummaryStatValue' }, [String(session.ratings.easy)]),
            ]),
        ]),
        el('div', { className: 'StudySummaryActions' }, [
            session.missedCards.length > 0
                ? el(
                      'button',
                      {
                          type: 'button',
                          className: 'Btn BtnAccent',
                          onClick: () => startMissedCardsSession(),
                      },
                      [`Study Missed Cards (${session.missedCards.length})`]
                  )
                : null,
            el(
                'button',
                {
                    type: 'button',
                    className: 'Btn BtnPrimary',
                    onClick: () => loadStudySession(session.deckId, session.mode),
                },
                ['Study again']
            ),
            el(
                'button',
                {
                    type: 'button',
                    className: 'Btn BtnSecondary',
                    onClick: () => session.handlers?.onSelectView('manage'),
                },
                ['Back to Manage Cards']
            ),
        ]),
    ]);
}

function renderStudyStage() {
    if (!session.rootEl) return;
    const stageHost = session.rootEl.querySelector('#studyStageHost');
    if (!stageHost) return;

    if (session.loading) {
        stageHost.replaceChildren(el('div', { className: 'LoadingState' }, ['Loading study session...']));
        return;
    }

    if (session.error) {
        stageHost.replaceChildren(
            el('div', { className: 'EmptyState' }, [
                el('h3', { className: 'EmptyTitle' }, ['Could not load study session']),
                el('p', { className: 'EmptyText' }, [session.error]),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnPrimary',
                        onClick: () => loadStudySession(session.deckId, session.mode),
                    },
                    ['Try again']
                ),
            ])
        );
        return;
    }

    if (session.queue.length === 0) {
        stageHost.replaceChildren(
            el('div', { className: 'EmptyState' }, [
                el('h3', { className: 'EmptyTitle' }, ['This deck has no flashcards yet']),
                el('p', { className: 'EmptyText' }, [
                    'Add or generate some flashcards first before starting a study session.',
                ]),
                el('div', { className: 'PageActions' }, [
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'Btn BtnPrimary',
                            onClick: () => session.handlers?.onOpenCreateCard(),
                        },
                        [ICONS.plus(), el('span', {}, ['Add flashcard'])]
                    ),
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'Btn BtnSecondary',
                            onClick: () => session.handlers?.onSelectView('manage'),
                        },
                        ['Manage Cards']
                    ),
                ]),
            ])
        );
        return;
    }

    if (session.completed) {
        stageHost.replaceChildren(buildSessionSummaryView());
        return;
    }

    const currentCard = session.queue[session.currentIndex];
    if (!currentCard) {
        session.completed = true;
        stageHost.replaceChildren(buildSessionSummaryView());
        return;
    }

    stageHost.replaceChildren(buildActiveCardView(currentCard));
}

function buildStudyShell(deck, state, handlers) {
    const deckSelect = el(
        'select',
        {
            id: 'studyDeckSelect',
            className: 'FilterSelect',
            'aria-label': 'Select deck to study',
            onChange: (event) => {
                const nextDeckId = Number(event.target.value);
                if (Number.isInteger(nextDeckId) && nextDeckId > 0) {
                    handlers.onSelectStudyDeck(nextDeckId);
                }
            },
        },
        state.decks.map((d) =>
            el('option', { value: String(d.id) }, [`${d.name} (${d.cardCount ?? 0})`])
        )
    );
    deckSelect.value = String(deck.id);

    const modeButtons = STUDY_MODES.map((m) =>
        el(
            'button',
            {
                type: 'button',
                className: `StudyModePill${session.mode === m.id ? ' is-active' : ''}`,
                title: m.hint,
                'aria-pressed': session.mode === m.id ? 'true' : 'false',
                onClick: (event) => {
                    const btn = event.currentTarget;
                    btn.blur();
                    if (session.mode === m.id && !session.completed && !session.isMissedOnlyRun) {
                        return;
                    }
                    session.rootEl?.querySelectorAll('.StudyModePill').forEach((pill, index) => {
                        const isSelected = STUDY_MODES[index].id === m.id;
                        pill.classList.toggle('is-active', isSelected);
                        pill.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
                    });
                    loadStudySession(deck.id, m.id);
                },
            },
            [m.label]
        )
    );

    const headerMasteryHost = el('div', { id: 'studyHeaderMasteryHost' }, [
        buildDeckMasteryStrip(getDisplayMetrics(deck)),
    ]);

    const stageHost = el('div', { id: 'studyStageHost' });

    const root = el('div', { id: 'studyViewRoot', className: 'StudyViewRoot' }, [
        el('div', { className: 'BreadcrumbRow' }, [
            el(
                'button',
                {
                    type: 'button',
                    className: 'BackBtn',
                    onClick: () => handlers.onSelectDeck(null),
                },
                [ICONS.back(), el('span', {}, ['All decks'])]
            ),
            el('span', { className: 'Eyebrow' }, [
                `STUDY SESSION / ${deck.targetLanguage ? deck.targetLanguage.toUpperCase() : 'GENERAL'} / ${deck.name.toUpperCase()}`,
            ]),
        ]),
        el('header', { className: 'PageHeader' }, [
            el('div', { className: 'PageHeaderMain' }, [
                el('h1', { className: 'PageTitle' }, [deck.name]),
                headerMasteryHost,
            ]),
            el('div', { className: 'PageActions' }, [
                state.decks.length > 1 ? deckSelect : null,
                buildViewModeSwitcher('study', handlers.onSelectView),
            ]),
        ]),
        el('div', { className: 'StudyToolbar' }, [
            el('div', { className: 'StudyModeGroup', role: 'group', 'aria-label': 'Study order' }, modeButtons),
            el('div', { className: 'StudyShortcutsLegend' }, [
                el('span', {}, ['Shortcuts: Space flip · 1–4 rate · ←/→ browse']),
            ]),
        ]),
        stageHost,
    ]);

    return root;
}

/**
 * Mount or update the Study Mode workspace without interrupting active sessions on background deck refreshes.
 * @param {HTMLElement} container
 * @param {object} state
 * @param {object} handlers
 */
export function renderStudyWorkspace(container, state, handlers) {
    session.handlers = handlers;

    if (state.loadingDecks && state.decks.length === 0) {
        session.rootEl = null;
        container.replaceChildren(el('div', { className: 'LoadingState' }, ['Loading decks...']));
        return;
    }

    if (state.decks.length === 0) {
        session.rootEl = null;
        container.replaceChildren(
            el('header', { className: 'PageHeader' }, [
                el('div', { className: 'PageHeaderMain' }, [
                    el('span', { className: 'Eyebrow' }, ['STUDY SESSION']),
                    el('h1', { className: 'PageTitle' }, ['Study Mode']),
                ]),
            ]),
            el('div', { className: 'EmptyState' }, [
                el('h3', { className: 'EmptyTitle' }, ['No decks to study yet']),
                el('p', { className: 'EmptyText' }, [
                    'Create a deck and add flashcards first to start studying.',
                ]),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnPrimary',
                        onClick: () => handlers.onOpenCreateDeck(),
                    },
                    [ICONS.plus(), el('span', {}, ['Create first deck'])]
                ),
            ])
        );
        return;
    }

    const activeDeck = getActiveDeck(state) || state.decks[0];
    const existingRoot = container.querySelector('#studyViewRoot');

    if (existingRoot && session.rootEl === existingRoot && session.deckId === activeDeck.id) {
        if (
            session.queue.length === 0 &&
            !session.loading &&
            !session.error &&
            Number(activeDeck.cardCount ?? 0) > 0
        ) {
            loadStudySession(activeDeck.id, session.mode);
            return;
        }
        updateHeaderMasteryUI(activeDeck);
        return;
    }

    const root = buildStudyShell(activeDeck, state, handlers);
    session.rootEl = root;
    container.replaceChildren(root);
    loadStudySession(activeDeck.id, session.mode);
}

/**
 * Handle Study Mode keyboard shortcuts safely without interfering with inputs, modals, or chat.
 * @param {KeyboardEvent} event
 * @param {object} state
 */
export function handleStudyKeydown(event, state) {
    if (state.viewMode !== 'study') return;
    if (!session.rootEl || !document.body.contains(session.rootEl)) return;
    if (session.loading || session.completed || session.queue.length === 0) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (document.querySelector('dialog[open]')) return;

    const target = event.target;
    if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
            return;
        }
        if (target.closest('#agentContainer')) {
            return;
        }
    }

    if (event.code === 'Space' || event.key === ' ' || event.key === 'Enter') {
        if (target instanceof HTMLElement) {
            const interactive = target.closest('button, a, [role="button"]');
            if (
                interactive &&
                !interactive.classList.contains('StudyCardTrigger') &&
                !interactive.classList.contains('StudyFlipBtn')
            ) {
                return;
            }
        }
        event.preventDefault();
        toggleFlip();
        return;
    }

    if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goToCard(-1);
        return;
    }

    if (event.key === 'ArrowRight') {
        event.preventDefault();
        goToCard(1);
        return;
    }

    const rating = KEY_TO_RATING[event.key];
    if (rating && session.isFlipped && !session.submitting) {
        event.preventDefault();
        handleRate(rating);
    }
}
