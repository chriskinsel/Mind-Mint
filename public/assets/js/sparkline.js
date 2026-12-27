// Hand-rolled SVG sparklines and trend charts. No charting library: these are
// a polyline and a filled area, and writing them yourself is about 40 lines.

const NS = 'http://www.w3.org/2000/svg';

function el(name, attrs) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function scale(points, width, height, pad = 2) {
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const usable = height - pad * 2;
  return points.map((p, i) => [
    (i / (points.length - 1)) * width,
    pad + usable - ((p - min) / span) * usable
  ]);
}

/* A 54x20 sparkline for a quote row. Coloured by direction, endpoint marked. */
export function sparkline(points, direction) {
  const W = 54, H = 20;
  const svg = el('svg', { class: 'spark', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
  if (!points || points.length < 2) return svg;

  const stroke = direction > 0 ? 'var(--up)' : direction < 0 ? 'var(--down)' : 'var(--ink-faint)';
  const xy = scale(points, W, H);
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  // No area fill here: at 48 pixels wide a filled shape reads as a blob
  // rather than a direction. The trend charts below are wide enough for one.
  svg.append(
    el('polyline', {
      points: line, fill: 'none', stroke,
      'stroke-width': '1.25',
      'stroke-linejoin': 'round', 'stroke-linecap': 'round'
    }),
    el('circle', {
      cx: xy[xy.length - 1][0].toFixed(1),
      cy: xy[xy.length - 1][1].toFixed(1),
      r: '1.75', fill: stroke
    })
  );
  return svg;
}

/* A wider chart for the trends section: faint baseline grid, area, endpoint. */
export function trendChart(points, { height = 72 } = {}) {
  const W = 600, H = height;
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none',
    role: 'img', 'aria-hidden': 'true'
  });
  if (!points || points.length < 2) return svg;

  const xy = scale(points, W, H, 6);
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const crossesZero = Math.min(...points) < 0 && Math.max(...points) > 0;

  // Three faint gridlines so the eye has something to measure against.
  for (const frac of [0.25, 0.5, 0.75]) {
    svg.append(el('line', {
      x1: 0, x2: W, y1: H * frac, y2: H * frac,
      stroke: 'var(--rule-soft)', 'stroke-width': '1'
    }));
  }

  if (crossesZero) {
    const [, zeroY] = scale([...points, 0], W, H, 6).at(-1);
    svg.append(el('line', {
      x1: 0, x2: W, y1: zeroY, y2: zeroY,
      stroke: 'var(--ink-faint)', 'stroke-width': '1', 'stroke-dasharray': '3 3'
    }));
  }

  svg.append(
    el('polygon', { points: `0,${H} ${line} ${W},${H}`, fill: 'var(--accent)', 'fill-opacity': '0.1' }),
    el('polyline', { points: line, fill: 'none', stroke: 'var(--accent)', 'stroke-width': '2', 'stroke-linejoin': 'round' }),
    el('circle', { cx: xy.at(-1)[0].toFixed(1), cy: xy.at(-1)[1].toFixed(1), r: '3', fill: 'var(--accent)' })
  );
  return svg;
}
