import { el, ICONS } from '../utils/dom.js';

/**
 * Render the left dark navigation sidebar and quick deck switcher.
 * @param {HTMLElement} container
 * @param {object} state
 * @param {{
 *   onSelectView: (viewMode: string) => void,
 *   onSelectDeck: (deckId: number | null) => void,
 *   onOpenCreateDeck: () => void,
 *   onToggleAgent: () => void,
 * }} handlers
 */
export function renderDeckSidebar(container, state, handlers) {
    const navItems = [
        { id: 'manage', label: 'Decks', icon: ICONS.grid },
        { id: 'generate', label: 'Generate', icon: ICONS.sparkle },
        { id: 'study', label: 'Study', icon: ICONS.playOutline },
        { id: 'progress', label: 'Progress', icon: ICONS.chart },
    ];

    const navButtons = navItems.map((item) => {
        const isActive = state.viewMode === item.id;
        return el(
            'button',
            {
                type: 'button',
                className: `NavItem${isActive ? ' is-active' : ''}`,
                onClick: () => {
                    if (item.id === 'manage') {
                        handlers.onSelectDeck(null);
                    }
                    handlers.onSelectView(item.id);
                },
            },
            [item.icon(), el('span', {}, [item.label])]
        );
    });

    navButtons.push(
        el(
            'button',
            {
                type: 'button',
                className: `NavItem${state.agentOpen ? ' is-active' : ''}`,
                onClick: () => handlers.onToggleAgent(),
            },
            [ICONS.chat(), el('span', {}, ['AI Tutor'])]
        )
    );

    const deckItems =
        state.decks.length > 0
            ? state.decks.map((deck) => {
                  const isActive =
                      (state.viewMode === 'manage' || state.viewMode === 'study') &&
                      state.activeDeckId === deck.id;
                  return el(
                      'button',
                      {
                          type: 'button',
                          className: `SidebarDeckItem${isActive ? ' is-active' : ''}`,
                          title: deck.name,
                          onClick: () => handlers.onSelectDeck(deck.id),
                      },
                      [
                          el('span', { className: 'SidebarDeckName' }, [deck.name]),
                          el('span', { className: 'SidebarDeckCount' }, [String(deck.cardCount ?? 0)]),
                      ]
                  );
              })
            : [el('div', { className: 'SidebarEmpty' }, ['No decks yet'])];

    container.className = `AppSidebar${state.mobileNavOpen ? ' is-open' : ''}`;

    container.replaceChildren(
        el('div', { className: 'BrandHeader' }, [
            el('span', { className: 'BrandMark', 'aria-hidden': 'true' }),
            el('span', { className: 'BrandName' }, ['Meo']),
        ]),
        el('nav', { className: 'SidebarNav', 'aria-label': 'Workspace views' }, navButtons),
        el('div', { className: 'SidebarSection' }, [
            el('div', { className: 'SidebarSectionHeader' }, [
                el('span', { className: 'SidebarEyebrow' }, ['Your decks']),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'SidebarAddBtn',
                        title: 'Create new deck',
                        'aria-label': 'Create new deck',
                        onClick: () => handlers.onOpenCreateDeck(),
                    },
                    [ICONS.plus()]
                ),
            ]),
            el('div', { className: 'SidebarDeckList' }, deckItems),
        ])
    );
}

