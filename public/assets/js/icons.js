// Weather glyphs, drawn rather than fetched. Stroke follows the text colour,
// so they work in both themes without a second set.

const NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  clear:  ['<circle cx="12" cy="12" r="4.5"/>',
           '<path d="M12 2.5v2.5M12 19v2.5M2.5 12h2.5M19 12h2.5M5.2 5.2l1.8 1.8M17 17l1.8 1.8M18.8 5.2L17 7M7 17l-1.8 1.8"/>'],
  partly: ['<circle cx="8.5" cy="8" r="3.2"/>',
           '<path d="M8.5 1.8v1.8M2.3 8h1.8M4.1 3.6l1.3 1.3M12.9 3.6l-1.3 1.3"/>',
           '<path d="M8.6 19.5a3.6 3.6 0 0 1 .5-7.2 5 5 0 0 1 9.4 1.3 3 3 0 0 1-.4 5.9z"/>'],
  cloudy: ['<path d="M7.4 19.5a4 4 0 0 1 .6-8 5.6 5.6 0 0 1 10.5 1.5 3.3 3.3 0 0 1-.5 6.5z"/>'],
  rain:   ['<path d="M7.4 15.5a4 4 0 0 1 .6-8 5.6 5.6 0 0 1 10.5 1.5 3.3 3.3 0 0 1-.5 6.5z"/>',
           '<path d="M9 18.5l-1 3M13 18.5l-1 3M17 18.5l-1 3"/>'],
  snow:   ['<path d="M7.4 15.5a4 4 0 0 1 .6-8 5.6 5.6 0 0 1 10.5 1.5 3.3 3.3 0 0 1-.5 6.5z"/>',
           '<path d="M9.5 19.2v2.3M8.4 19.8l2.2 1.1M10.6 19.8l-2.2 1.1M15.5 19.2v2.3M14.4 19.8l2.2 1.1M16.6 19.8l-2.2 1.1"/>'],
  fog:    ['<path d="M7.4 13.5a4 4 0 0 1 .6-8 5.6 5.6 0 0 1 10.5 1.5 3.3 3.3 0 0 1-.5 6.5z"/>',
           '<path d="M5 17.5h14M7 21h10"/>']
};

export function weatherIcon(name, size = 18) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('wx-icon');
  svg.innerHTML = (PATHS[name] || PATHS.cloudy).join('');
  return svg;
}
