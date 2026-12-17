import { getActiveDeck } from '../state.js';
import { el, ICONS } from '../utils/dom.js';
import {
    buildDeckMasteryStrip,
    buildViewModeSwitcher,
    renderStudyWorkspace,
} from './studyMode.js';

const COMMON_PARTS_OF_SPEECH = [
    'Noun',
    'Verb',
    'Adjective',
    'Adverb',
    'Phrase',
    'Expression',
    'Pronoun',
    'Preposition',
    'Conjunction',
];

function computeDeckStats(deck) {
    const total = Number(deck.cardCount ?? 0);
    const mastered = Number(deck.masteredCount ?? 0);
    const toLearn = Math.max(0, total - mastered);
    const masteryPct = total > 0 ? Math.round((mastered / total) * 100) : 0;
    return { total, mastered, toLearn, masteryPct };
}

function getFilteredAndSortedDecks(decks, deckFilters) {
    const query = (deckFilters.q || '').trim().toLowerCase();

    const filtered = decks.filter((deck) => {
        const { total, toLearn } = computeDeckStats(deck);

        if (deckFilters.status === 'due' && !(total > 0 && toLearn > 0)) {
            return false;
        }
        if (deckFilters.status === 'mastered' && !(total > 0 && toLearn === 0)) {
            return false;
        }
        if (query) {
            const haystack = `${deck.name} ${deck.targetLanguage || ''} ${deck.description || ''}`.toLowerCase();
            if (!haystack.includes(query)) return false;
        }
        return true;
    });

    const sorted = [...filtered];
    if (deckFilters.sort === 'name') {
        sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (deckFilters.sort === 'cards') {
        sorted.sort((a, b) => (b.cardCount ?? 0) - (a.cardCount ?? 0));
    } else {
        sorted.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    }

    return sorted;
}

function buildFeaturedBanner(decks, handlers) {
    if (decks.length === 0) {
        return el('section', { className: 'FeaturedBanner' }, [
            el('div', { className: 'FeaturedInfo' }, [
                el('span', { className: 'FeaturedEyebrow' }, ['GET STARTED']),
                el('h2', { className: 'FeaturedTitle' }, ['Build your first language deck']),
                el('div', { className: 'FeaturedMeta' }, [
                    'Organize words, phonetics, examples, and grammar notes by topic or level.',
                ]),
            ]),
            el('div', { className: 'FeaturedRight' }, [
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnPrimary',
                        onClick: () => handlers.onOpenCreateDeck(),
                    },
                    [ICONS.plus(), el('span', {}, ['Create first deck'])]
                ),
            ]),
        ]);
    }

    const withCards = decks.filter((d) => (d.cardCount ?? 0) > 0);
    const sorted = [...(withCards.length > 0 ? withCards : decks)].sort((a, b) =>
        String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    );
    const featured = sorted[0];
    const stats = computeDeckStats(featured);

    return el('section', { className: 'FeaturedBanner' }, [
        el('div', { className: 'FeaturedInfo' }, [
            el('span', { className: 'FeaturedEyebrow' }, ['CONTINUE LEARNING']),
            el('h2', { className: 'FeaturedTitle' }, [featured.name]),
            el('div', { className: 'FeaturedMeta' }, [
                `${stats.total} cards · ${stats.toLearn} to learn${featured.targetLanguage ? ` · ${featured.targetLanguage}` : ''
                }`,
            ]),
        ]),
        el('div', { className: 'FeaturedRight' }, [
            el('div', { className: 'MasteryBox' }, [
                el('div', { className: 'MasteryRow' }, [
                    el('span', {}, ['Mastery']),
                    el('span', {}, [`${stats.masteryPct}%`]),
                ]),
                el('div', { className: 'ProgressTrack' }, [
                    el('div', {
                        className: 'ProgressFill',
                        style: `width: ${stats.masteryPct}%`,
                    }),
                ]),
            ]),
            stats.total > 0
                ? el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnPrimary',
                        onClick: () => handlers.onStartStudyDeck(featured.id),
                    },
                    [ICONS.play(), el('span', {}, ['Study now'])]
                )
                : null,
            el(
                'button',
                {
                    type: 'button',
                    className: stats.total > 0 ? 'Btn BtnSecondary' : 'Btn BtnPrimary',
                    onClick: () => handlers.onSelectDeck(featured.id),
                },
                ['Open deck']
            ),
        ]),
    ]);
}

function buildDeckCard(deck, handlers) {
    const stats = computeDeckStats(deck);
    const badgeClass = stats.total > 0 && stats.toLearn > 0 ? 'BadgePill BadgeDue' : 'BadgePill BadgeDone';
    const badgeText =
        stats.total === 0 ? 'Empty' : stats.toLearn > 0 ? `${stats.toLearn} to learn` : 'Mastered';

    return el(
        'article',
        {
            className: 'DeckCard',
            tabIndex: 0,
            role: 'button',
            'aria-label': `Open deck ${deck.name}`,
            onClick: () => handlers.onSelectDeck(deck.id),
            onKeydown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    handlers.onSelectDeck(deck.id);
                }
            },
        },
        [
            el('div', {}, [
                el('div', { className: 'DeckCardTop' }, [
                    el('span', { className: 'Eyebrow' }, [
                        deck.targetLanguage ? deck.targetLanguage : 'GENERAL',
                    ]),
                    el('div', { className: 'DeckCardActions' }, [
                        el(
                            'button',
                            {
                                type: 'button',
                                className: 'IconBtn',
                                title: 'Rename or edit deck',
                                'aria-label': `Edit deck ${deck.name}`,
                                onClick: (event) => {
                                    event.stopPropagation();
                                    handlers.onOpenEditDeck(deck);
                                },
                            },
                            [ICONS.edit()]
                        ),
                        el(
                            'button',
                            {
                                type: 'button',
                                className: 'IconBtn is-danger',
                                title: 'Delete deck',
                                'aria-label': `Delete deck ${deck.name}`,
                                onClick: (event) => {
                                    event.stopPropagation();
                                    handlers.onDeleteDeck(deck);
                                },
                            },
                            [ICONS.trash()]
                        ),
                    ]),
                ]),
                el('h3', { className: 'DeckCardTitle' }, [deck.name]),
                deck.description
                    ? el('p', { className: 'DeckCardDesc' }, [deck.description])
                    : null,
            ]),
            el('div', { className: 'DeckCardBottom' }, [
                el('span', { className: 'DeckCardCount' }, [
                    `${stats.total} ${stats.total === 1 ? 'card' : 'cards'}`,
                ]),
                el('span', { className: badgeClass }, [badgeText]),
            ]),
        ]
    );
}

function renderDecksGridSection(host, state, handlers) {
    const visibleDecks = getFilteredAndSortedDecks(state.decks, state.deckFilters);
    const cards = visibleDecks.map((deck) => buildDeckCard(deck, handlers));

    cards.push(
        el(
            'button',
            {
                type: 'button',
                className: 'DeckCardCreate',
                onClick: () => handlers.onOpenCreateDeck(),
            },
            [
                el('span', { className: 'CreateCircle', 'aria-hidden': 'true' }, [ICONS.plus()]),
                el('span', { className: 'CreateTitle' }, ['Create new deck']),
                el('span', { className: 'CreateHint' }, ['Organize words by language or topic']),
            ]
        )
    );

    if (state.loadingDecks && state.decks.length === 0) {
        host.replaceChildren(el('div', { className: 'LoadingState' }, ['Loading decks...']));
        return;
    }

    if (visibleDecks.length === 0 && state.decks.length > 0) {
        host.replaceChildren(
            el('div', { className: 'EmptyState' }, [
                el('h3', { className: 'EmptyTitle' }, ['No matching decks']),
                el('p', { className: 'EmptyText' }, [
                    'No decks match your current search or filter tab.',
                ]),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnSecondary',
                        onClick: () => handlers.onUpdateDeckFilters({ q: '', status: 'all' }),
                    },
                    ['Reset filters']
                ),
            ])
        );
        return;
    }

    host.replaceChildren(el('div', { className: 'DeckGrid' }, cards));
}

function renderDecksDashboard(container, state, handlers) {
    const totalCards = state.decks.reduce((acc, d) => acc + (d.cardCount ?? 0), 0);
    const dueDecksCount = state.decks.filter((d) => {
        const { total, toLearn } = computeDeckStats(d);
        return total > 0 && toLearn > 0;
    }).length;
    const masteredDecksCount = state.decks.filter((d) => {
        const { total, toLearn } = computeDeckStats(d);
        return total > 0 && toLearn === 0;
    }).length;

    const tabs = [
        { id: 'all', label: 'All decks', count: state.decks.length },
        { id: 'due', label: 'In progress', count: dueDecksCount },
        { id: 'mastered', label: 'Mastered', count: masteredDecksCount },
    ];

    const searchInput = el('input', {
        id: 'deckSearchInput',
        type: 'search',
        className: 'SearchInput',
        placeholder: 'Search decks...',
        value: state.deckFilters.q,
        'aria-label': 'Search decks',
        onInput: (event) => handlers.onUpdateDeckFilters({ q: event.target.value }),
    });

    const sortSelect = el(
        'select',
        {
            id: 'deckSortSelect',
            className: 'SortSelect',
            'aria-label': 'Sort decks',
            onChange: (event) => handlers.onUpdateDeckFilters({ sort: event.target.value }),
        },
        [
            el('option', { value: 'recent' }, ['Recently updated']),
            el('option', { value: 'name' }, ['Name (A–Z)']),
            el('option', { value: 'cards' }, ['Most cards']),
        ]
    );
    sortSelect.value = state.deckFilters.sort;

    const tabButtons = tabs.map((tab) =>
        el(
            'button',
            {
                type: 'button',
                className: `TabBtn${state.deckFilters.status === tab.id ? ' is-active' : ''}`,
                dataset: { statusTab: tab.id },
                onClick: () => handlers.onUpdateDeckFilters({ status: tab.id }),
            },
            [el('span', {}, [tab.label]), el('span', { className: 'TabCount' }, [String(tab.count)])]
        )
    );

    const gridHost = el('div', { id: 'decksGridHost' });
    renderDecksGridSection(gridHost, state, handlers);

    container.replaceChildren(
        el('header', { className: 'PageHeader' }, [
            el('div', { className: 'PageHeaderMain' }, [
                el('span', { className: 'Eyebrow' }, [
                    `LIBRARY / ${state.decks.length} DECKS / ${totalCards} CARDS`,
                ]),
                el('h1', { className: 'PageTitle' }, ['Your decks']),
            ]),
            el('div', { className: 'PageActions' }, [
                el('div', { className: 'SearchInputWrap' }, [ICONS.search(), searchInput]),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnPrimary CreateDeckBtn',
                        onClick: () => handlers.onOpenCreateDeck(),
                    },
                    [
                        el('span', { className: 'Icon', 'aria-hidden': 'true' }, [ICONS.plus()]),
                        el('span', { className: 'BtnTitle' }, ['New Deck']),
                    ]
                ),
            ]),
        ]),
        buildFeaturedBanner(state.decks, handlers),
        el('div', { className: 'FilterToolbar' }, [
            el('div', { className: 'TabGroup', id: 'deckStatusTabs' }, tabButtons),
            el('div', { className: 'SortControl' }, [el('span', {}, ['Sort:']), sortSelect]),
        ]),
        gridHost
    );
}

function buildFlashcardItem(card, activeTag, handlers) {
    const pos = card.partOfSpeech ? card.partOfSpeech : null;
    const masteryPct = Math.round(Number(card.masteryScore ?? 0));

    return el('article', { className: 'FlashcardItem' }, [
        el('div', {}, [
            el('div', { className: 'FlashcardItemHeader' }, [
                el('div', { className: 'FlashcardBadges' }, [
                    pos ? el('span', { className: 'PosBadge' }, [pos]) : null,
                    el('span', { className: 'MasteryBadge' }, [`${masteryPct}% mastery`]),
                ]),
                el('div', { className: 'FlashcardActions' }, [
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'IconBtn',
                            title: 'Edit flashcard',
                            'aria-label': `Edit ${card.front}`,
                            onClick: () => handlers.onOpenEditCard(card),
                        },
                        [ICONS.edit()]
                    ),
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'IconBtn is-danger',
                            title: 'Delete flashcard',
                            'aria-label': `Delete ${card.front}`,
                            onClick: () => handlers.onDeleteCard(card),
                        },
                        [ICONS.trash()]
                    ),
                ]),
            ]),
            el('div', { className: 'FlashcardFrontBlock' }, [
                el('div', { className: 'FlashcardFront' }, [card.front]),
                card.phonetics
                    ? el('div', { className: 'FlashcardPhonetics' }, [card.phonetics])
                    : null,
            ]),
        ]),
        el('div', { className: 'FlashcardDivider' }),
        el('div', { className: 'FlashcardBack' }, [card.back]),
        card.exampleSentence || card.exampleTranslation
            ? el('div', { className: 'FlashcardExample' }, [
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
        card.notes ? el('div', { className: 'FlashcardNotes' }, [card.notes]) : null,
        Array.isArray(card.tags) && card.tags.length > 0
            ? el(
                'div',
                { className: 'TagList' },
                card.tags.map((tag) => {
                    const isSelected = activeTag.toLowerCase() === tag.toLowerCase();
                    return el(
                        'button',
                        {
                            type: 'button',
                            className: `TagChip${isSelected ? ' is-selected' : ''}`,
                            onClick: () =>
                                handlers.onUpdateCardFilters({
                                    tag: isSelected ? '' : tag,
                                }),
                        },
                        [`#${tag}`]
                    );
                })
            )
            : null,
    ]);
}

function renderFlashcardsGridSection(host, deck, state, handlers) {
    if (state.loadingCards) {
        host.replaceChildren(el('div', { className: 'LoadingState' }, ['Loading flashcards...']));
        return;
    }

    const hasActiveFilters = Boolean(
        state.filters.q || state.filters.partOfSpeech || state.filters.tag
    );

    if (state.flashcards.length === 0) {
        if (hasActiveFilters) {
            host.replaceChildren(
                el('div', { className: 'EmptyState' }, [
                    el('h3', { className: 'EmptyTitle' }, ['No flashcards match your filters']),
                    el('p', { className: 'EmptyText' }, [
                        'Try clearing your search term, part of speech, or tag filter.',
                    ]),
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'Btn BtnSecondary',
                            onClick: () =>
                                handlers.onUpdateCardFilters({
                                    q: '',
                                    partOfSpeech: '',
                                    tag: '',
                                }),
                        },
                        ['Reset filters']
                    ),
                ])
            );
            return;
        }

        host.replaceChildren(
            el('div', { className: 'EmptyState' }, [
                el('h3', { className: 'EmptyTitle' }, ['This deck has no flashcards yet']),
                el('p', { className: 'EmptyText' }, [
                    'Add your first flashcard with pronunciation, part of speech, example sentence, and notes.',
                ]),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnPrimary',
                        onClick: () => handlers.onOpenCreateCard(),
                    },
                    [ICONS.plus(), el('span', {}, ['Add first flashcard'])]
                ),
            ])
        );
        return;
    }

    host.replaceChildren(
        el(
            'div',
            { className: 'FlashcardGrid' },
            state.flashcards.map((card) =>
                buildFlashcardItem(card, state.filters.tag || '', handlers)
            )
        )
    );
}

function renderDeckDetailView(container, deck, state, handlers) {
    const stats = computeDeckStats(deck);
    const hasActiveFilters = Boolean(
        state.filters.q || state.filters.partOfSpeech || state.filters.tag
    );

    const posOptions = Array.from(
        new Set([...COMMON_PARTS_OF_SPEECH, ...(state.deckMetaOptions.partsOfSpeech || [])])
    );

    const posSelect = el(
        'select',
        {
            id: 'cardPosFilter',
            className: 'FilterSelect',
            'aria-label': 'Filter by part of speech',
            onChange: (event) => handlers.onUpdateCardFilters({ partOfSpeech: event.target.value }),
        },
        [
            el('option', { value: '' }, ['All parts of speech']),
            ...posOptions.map((pos) => el('option', { value: pos }, [pos])),
        ]
    );
    posSelect.value = state.filters.partOfSpeech || '';

    const tagSelect = el(
        'select',
        {
            id: 'cardTagFilter',
            className: 'FilterSelect',
            'aria-label': 'Filter by tag',
            onChange: (event) => handlers.onUpdateCardFilters({ tag: event.target.value }),
        },
        [
            el('option', { value: '' }, ['All tags']),
            ...(state.deckMetaOptions.tags || []).map((tag) =>
                el('option', { value: tag }, [`#${tag}`])
            ),
        ]
    );
    tagSelect.value = state.filters.tag || '';

    const searchInput = el('input', {
        id: 'cardSearchInput',
        type: 'search',
        className: 'SearchInput',
        placeholder: 'Search front, back, examples, notes...',
        value: state.filters.q,
        'aria-label': 'Search flashcards',
        onInput: (event) => handlers.onUpdateCardFilters({ q: event.target.value }),
    });

    const clearFiltersBtn = el(
        'button',
        {
            id: 'clearCardFiltersBtn',
            type: 'button',
            className: 'Btn BtnSecondary BtnSm',
            hidden: !hasActiveFilters,
            onClick: () => handlers.onUpdateCardFilters({ q: '', partOfSpeech: '', tag: '' }),
        },
        ['Clear filters']
    );

    const gridHost = el('div', { id: 'flashcardGridHost' });
    renderFlashcardsGridSection(gridHost, deck, state, handlers);

    container.replaceChildren(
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
                `LIBRARY / ${deck.targetLanguage ? deck.targetLanguage.toUpperCase() : 'GENERAL'} / ${deck.name.toUpperCase()}`,
            ]),
        ]),
        el('header', { className: 'PageHeader' }, [
            el('div', { className: 'PageHeaderMain' }, [
                el('h1', { className: 'PageTitle' }, [deck.name]),
                deck.description
                    ? el('p', { className: 'PageSubtitle' }, [deck.description])
                    : null,
                el('div', { className: 'DeckSummaryStrip' }, [
                    el('span', { className: 'MetaChip' }, [
                        `${stats.total} ${stats.total === 1 ? 'card' : 'cards'}`,
                    ]),
                    buildDeckMasteryStrip({
                        totalCards: stats.total,
                        masteredCards: stats.mastered,
                        masteryPct: stats.masteryPct,
                    }),
                ]),
            ]),
            el('div', { className: 'PageActions' }, [
                buildViewModeSwitcher('manage', handlers.onSelectView),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnSecondary',
                        onClick: () => handlers.onOpenEditDeck(deck),
                    },
                    ['Rename deck']
                ),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnDangerGhost',
                        onClick: () => handlers.onDeleteDeck(deck),
                    },
                    ['Delete deck']
                ),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnPrimary',
                        onClick: () => handlers.onOpenCreateCard(),
                    },
                    [ICONS.plus(), el('span', {}, ['New card'])]
                ),
            ]),
        ]),
        el('div', { className: 'CardControlsBar' }, [
            el('div', { className: 'SearchInputWrap' }, [ICONS.search(), searchInput]),
            posSelect,
            tagSelect,
            clearFiltersBtn,
        ]),
        gridHost
    );
}

function renderProgressView(container, state, handlers) {
    const totalDecks = state.decks.length;
    const totalCards = state.decks.reduce((sum, d) => sum + (d.cardCount ?? 0), 0);
    const totalMastered = state.decks.reduce((sum, d) => sum + (d.masteredCount ?? 0), 0);
    const overallPct = totalCards > 0 ? Math.round((totalMastered / totalCards) * 100) : 0;

    container.replaceChildren(
        el('header', { className: 'PageHeader' }, [
            el('div', { className: 'PageHeaderMain' }, [
                el('span', { className: 'Eyebrow' }, ['OVERVIEW']),
                el('h1', { className: 'PageTitle' }, ['Your progress']),
            ]),
            el('div', { className: 'PageActions' }, [
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'Btn BtnSecondary',
                        onClick: () => {
                            handlers.onSelectDeck(null);
                            handlers.onSelectView('manage');
                        },
                    },
                    ['Back to decks']
                ),
            ]),
        ]),
        el('div', { className: 'ProgressGrid' }, [
            el('div', { className: 'StatCard' }, [
                el('span', { className: 'Eyebrow' }, ['TOTAL DECKS']),
                el('div', { className: 'StatValue' }, [String(totalDecks)]),
            ]),
            el('div', { className: 'StatCard' }, [
                el('span', { className: 'Eyebrow' }, ['TOTAL FLASHCARDS']),
                el('div', { className: 'StatValue' }, [String(totalCards)]),
            ]),
            el('div', { className: 'StatCard' }, [
                el('span', { className: 'Eyebrow' }, ['MASTERED CARDS']),
                el('div', { className: 'StatValue' }, [String(totalMastered)]),
            ]),
            el('div', { className: 'StatCard' }, [
                el('span', { className: 'Eyebrow' }, ['OVERALL MASTERY']),
                el('div', { className: 'StatValue' }, [`${overallPct}%`]),
            ]),
        ]),
        state.decks.length === 0
            ? el('div', { className: 'EmptyState' }, [
                el('h3', { className: 'EmptyTitle' }, ['No decks to track yet']),
                el('p', { className: 'EmptyText' }, [
                    'Create a deck and add flashcards to start tracking mastery.',
                ]),
            ])
            : el(
                'div',
                { className: 'DeckGrid' },
                state.decks.map((deck) => buildDeckCard(deck, handlers))
            )
    );
}

function renderComingSoonView(container, { eyebrow, title, description }, handlers) {
    container.replaceChildren(
        el('header', { className: 'PageHeader' }, [
            el('div', { className: 'PageHeaderMain' }, [
                el('span', { className: 'Eyebrow' }, [eyebrow]),
                el('h1', { className: 'PageTitle' }, [title]),
            ]),
        ]),
        el('div', { className: 'EmptyState' }, [
            el('h3', { className: 'EmptyTitle' }, [title]),
            el('p', { className: 'EmptyText' }, [description]),
            el(
                'button',
                {
                    type: 'button',
                    className: 'Btn BtnPrimary',
                    onClick: () => handlers.onSelectView('manage'),
                },
                ['Go to your decks']
            ),
        ])
    );
}

let lastRenderedContext = null;

/**
 * Render the main workspace pane cleanly, avoiding full DOM replacement during search typing.
 * @param {HTMLElement} container
 * @param {object} state
 * @param {object} handlers
 */
export function renderWorkspace(container, state, handlers) {
    const activeDeck = getActiveDeck(state);
    const contextKey = `${state.viewMode}:${activeDeck ? activeDeck.id : 'dashboard'}`;

    if (state.viewMode === 'study') {
        lastRenderedContext = contextKey;
        renderStudyWorkspace(container, state, handlers);
        return;
    }

    if (state.viewMode === 'generate') {
        lastRenderedContext = contextKey;
        renderComingSoonView(
            container,
            {
                eyebrow: 'PHASE 3 / AI GENERATOR',
                title: 'Turn notes into flashcards',
                description:
                    'AI-powered flashcard drafting and one-click deck import will connect in Phase 3 (Tasks 3.1 & 3.2).',
            },
            handlers
        );
        return;
    }

    if (state.viewMode === 'progress') {
        lastRenderedContext = contextKey;
        renderProgressView(container, state, handlers);
        return;
    }

    if (activeDeck) {
        const existingGridHost = document.getElementById('flashcardGridHost');
        const activeId = document.activeElement?.id;
        if (lastRenderedContext === contextKey && existingGridHost && activeId === 'cardSearchInput') {
            renderFlashcardsGridSection(existingGridHost, activeDeck, state, handlers);
            const clearBtn = document.getElementById('clearCardFiltersBtn');
            if (clearBtn) {
                clearBtn.hidden = !(
                    state.filters.q ||
                    state.filters.partOfSpeech ||
                    state.filters.tag
                );
            }
            return;
        }
        lastRenderedContext = contextKey;
        renderDeckDetailView(container, activeDeck, state, handlers);
        return;
    }

    const existingDecksGridHost = document.getElementById('decksGridHost');
    if (
        lastRenderedContext === contextKey &&
        existingDecksGridHost &&
        document.activeElement?.id === 'deckSearchInput'
    ) {
        renderDecksGridSection(existingDecksGridHost, state, handlers);
        return;
    }

    lastRenderedContext = contextKey;
    renderDecksDashboard(container, state, handlers);
}

