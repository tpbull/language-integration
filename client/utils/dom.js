/**
 * Create an HTML element safely without interpolating user strings into HTML.
 * @param {string} tag
 * @param {Record<string, unknown>} [props]
 * @param {Array<Node | string | null | undefined | false>} [children]
 * @returns {HTMLElement}
 */
export function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);

    for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null || value === false) continue;
        if (key === 'className') {
            node.className = String(value);
        } else if (key === 'dataset' && typeof value === 'object') {
            for (const [dataKey, dataVal] of Object.entries(value)) {
                if (dataVal !== undefined && dataVal !== null) {
                    node.dataset[dataKey] = String(dataVal);
                }
            }
        } else if (key.startsWith('on') && typeof value === 'function') {
            node.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (key in node && key !== 'list') {
            node[key] = value;
        } else {
            node.setAttribute(key, value === true ? '' : String(value));
        }
    }

    for (const child of children) {
        if (child === undefined || child === null || child === false) continue;
        node.append(typeof child === 'string' ? document.createTextNode(child) : child);
    }

    return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Build an inline SVG icon safely via DOM APIs.
 * @param {string[]} paths
 * @param {{ size?: number, viewBox?: string, fill?: string, strokeWidth?: number }} [options]
 */
export function svgIcon(paths, { size = 16, viewBox = '0 0 24 24', fill = 'none', strokeWidth = 2 } = {}) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('fill', fill);
    svg.setAttribute('stroke', fill === 'none' ? 'currentColor' : 'none');
    svg.setAttribute('stroke-width', String(strokeWidth));
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    for (const d of paths) {
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', d);
        svg.appendChild(path);
    }

    return svg;
}

export const ICONS = {
    grid: () =>
        svgIcon([
            'M3 3h7v7H3z',
            'M14 3h7v7h-7z',
            'M14 14h7v7h-7z',
            'M3 14h7v7H3z',
        ]),
    sparkle: () =>
        svgIcon(['M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z']),
    play: () =>
        svgIcon(['M6 4l14 8-14 8z'], { fill: 'currentColor' }),
    playOutline: () =>
        svgIcon(['M6 4l14 8-14 8z']),
    chart: () =>
        svgIcon(['M6 20V14', 'M12 20V4', 'M18 20v-9']),
    chat: () =>
        svgIcon(['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z']),
    search: () =>
        svgIcon(['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M21 21l-4.35-4.35']),
    edit: () =>
        svgIcon([
            'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7',
            'M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
        ]),
    trash: () =>
        svgIcon([
            'M3 6h18',
            'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
            'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
        ]),
    back: () =>
        svgIcon(['M19 12H5', 'M12 19l-7-7 7-7']),
    plus: () =>
        svgIcon(['M12 5v14', 'M5 12h14']),
    chevronRight: () =>
        svgIcon(['M9 18l6-6-6-6']),
    flip: () =>
        svgIcon([
            'M3 12a9 9 0 0 1 15-6.7L21 8',
            'M21 3v5h-5',
            'M21 12a9 9 0 0 1-15 6.7L3 16',
            'M3 21v-5h5',
        ]),
    check: () =>
        svgIcon(['M20 6L9 17l-5-5']),
};

export function showToast(message, { isError = false, duration = 2800 } = {}) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = el('div', { className: `Toast${isError ? ' is-error' : ''}` }, [message]);
    container.appendChild(toast);

    window.setTimeout(() => {
        toast.remove();
    }, duration);
}

