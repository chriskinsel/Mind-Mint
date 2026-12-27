// Renders the brief from data/brief.json and wires up the controls.
//
// The shape of brief.json is the contract between the pipeline (src/) and this
// page. Change it in one place and you change it in both.

import { store } from './store.js';
import { sparkline, trendChart } from './sparkline.js';

const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ------------------------------------------------------------ formatting -- */

const money = (n, digits = 2) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });

const compact = (n) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });

const pct = (n) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;

const signClass = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');

const num = (n, unit) => {
  if (unit === '%') return `${n.toFixed(2)}%`;
  if (unit === '$' || unit === undefined) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n.toLocaleString('en-US');
};

function ago(iso) {
  const mins = Math.round((Date.now() - new Date(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

const shortDate = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/* Build an element from a tag, attributes and children. Keeps render code flat. */
function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

/* ---------------------------------------------------------------- render -- */

function renderMasthead(meta) {
  $('#brand-name').textContent = meta.brand.name;
  $('#brand-tagline').textContent = meta.brand.tagline;
  document.title = `${meta.brand.name} — ${meta.edition}`;
  $('#edition').textContent = meta.edition;
  $('#greeting').textContent = meta.brand.reader ? `Good morning, ${meta.brand.reader}` : 'Good morning';
  $('#generated').textContent = `built ${ago(meta.generatedAt)}`;

  if (meta.dataMode === 'sample') {
    $('#sample-banner').hidden = false;
    $('#sample-sections').textContent = meta.sampleSections.join(', ');
  }
}

function quoteRow(q) {
  return h('div', { class: 'quote-row' },
    h('span', { class: 'quote-row__name' },
      h('span', { class: 'quote-row__label' }, q.name),
      h('span', { class: 'quote-row__sub num' }, q.symbol)
    ),
    sparkline(q.spark, q.changePct),
    h('span', { class: 'quote-row__nums' },
      h('span', { class: `quote-row__last num` }, num(q.last, q.unit)),
      h('span', { class: `quote-row__delta num ${signClass(q.changePct)}` }, pct(q.changePct))
    )
  );
}

function renderTape(markets) {
  const strip = $('#tape-strip');
  strip.replaceChildren(...markets.tape.map((q) =>
    h('span', { class: 'tape__item' },
      h('span', { class: 'tape__label' }, q.name),
      h('span', { class: 'tape__last num' }, num(q.last, q.unit)),
      h('span', { class: `tape__delta num ${signClass(q.changePct)}` }, pct(q.changePct))
    )
  ));
  $('#market-status').textContent = markets.statusNote;
}

function renderMarkets(markets) {
  const body = $('#markets-body');
  body.replaceChildren(...markets.groups.flatMap((g) => [
    h('h3', { class: 'eyebrow group-label' }, g.label),
    ...g.items.map(quoteRow)
  ]));
}

function renderPortfolio(pf) {
  $('#pf-value').textContent = compact(pf.totalValue);
  const delta = $('#pf-delta');
  delta.className = `pf-summary__delta num ${signClass(pf.dayChange)}`;
  delta.textContent = `${pf.dayChange > 0 ? '+' : ''}${money(pf.dayChange, 0)} · ${pct(pf.dayChangePct)}`;
  $('#pf-asof').textContent = `close ${shortDate(pf.asOf.slice(0, 10))}`;

  const body = $('#portfolio-body');
  body.replaceChildren(...pf.positions.flatMap((p) => {
    const detailId = `pos-${p.symbol.replace(/\W/g, '')}`;

    const detail = h('div', { class: 'position-detail', id: detailId, hidden: true },
      h('dl', { class: 'kv' },
        h('div', {}, h('dt', {}, 'Shares'),     h('dd', {}, p.shares)),
        h('div', {}, h('dt', {}, 'Last'),       h('dd', {}, money(p.last))),
        h('div', {}, h('dt', {}, 'Cost basis'), h('dd', {}, money(p.costBasis))),
        h('div', {}, h('dt', {}, 'Value'),      h('dd', {}, money(p.value, 0))),
        h('div', {}, h('dt', {}, 'Day'),        h('dd', { class: signClass(p.dayChange) }, money(p.dayChange, 0))),
        h('div', {}, h('dt', {}, 'Total gain'), h('dd', { class: signClass(p.totalGain) }, `${money(p.totalGain, 0)} (${pct(p.totalGainPct)})`))
      ),
      p.note && h('p', { class: 'why' }, h('b', {}, 'Your thesis'), p.note),
      h('label', {},
        h('span', { class: 'eyebrow' }, 'Note'),
        h('textarea', {
          class: 'note-field',
          id: `note-${p.symbol.replace(/\W/g, '')}`,
          placeholder: 'Anything you want to remember about this position…',
          oninput: (e) => store.setNote(p.symbol, e.target.value)
        })
      )
    );

    $$('textarea', detail).forEach((t) => { t.value = store.note(p.symbol); });

    const row = h('button', {
      class: 'position',
      type: 'button',
      'aria-expanded': 'false',
      'aria-controls': detailId,
      onclick: () => {
        const open = detail.hidden;
        detail.hidden = !open;
        row.setAttribute('aria-expanded', String(open));
      }
    },
      h('span', { class: 'quote-row__name' },
        h('span', { class: 'position__sym' }, p.symbol),
        h('span', { class: 'position__name' }, `${p.name} · ${p.weight}%`),
        h('span', { class: 'position__weight' }, h('i', { style: `width:${p.weight}%` }))
      ),
      sparkline(p.spark, p.changePct),
      h('span', { class: 'quote-row__nums' },
        h('span', { class: 'quote-row__last num' }, money(p.last)),
        h('span', { class: `quote-row__delta num ${signClass(p.changePct)}` }, pct(p.changePct))
      )
    );

    return [row, detail];
  }));
}

function renderWatchlist(items) {
  $('#watchlist-body').replaceChildren(...items.map((w) =>
    h('div', { class: 'watch-item' },
      h('div', { class: 'watch-item__top' },
        h('span', { class: 'watch-item__sym' }, w.symbol),
        h('span', { class: `num ${signClass(w.changePct)}` }, `${money(w.last)} · ${pct(w.changePct)}`)
      ),
      h('p', { class: 'watch-item__thesis' }, w.thesis),
      w.trigger && h('span', { class: 'watch-item__trigger' }, w.trigger),
      w.nextEvent && h('p', { class: 'watch-item__next' }, w.nextEvent)
    )
  ));
}

function renderCalendar(items) {
  $('#calendar-body').replaceChildren(...items.map((c) =>
    h('div', { class: 'cal-item' },
      h('span', { class: 'cal-item__date' }, shortDate(c.date)),
      h('div', {},
        h('span', { class: 'cal-item__label' },
          h('span', { class: `dot dot--${c.importance}`, title: `${c.importance} importance` }),
          c.label
        ),
        h('p', { class: 'cal-item__detail' }, c.detail)
      )
    )
  ));
}

function renderTrends(trends) {
  $('#trends-body').replaceChildren(...trends.map((t) => {
    const pts = t.series.points;
    return h('article', { class: 'trend' },
      h('h3', { class: 'trend__title' }, t.title),
      h('div', { class: 'trend__chart' },
        trendChart(pts),
        h('div', { class: 'trend__axis' },
          h('span', { class: 'num' }, `${pts[0]}${t.series.unit}`),
          h('span', {}, t.series.label),
          h('span', { class: 'num' }, `${pts.at(-1)}${t.series.unit}`)
        )
      ),
      h('p', { class: 'trend__body' }, t.summary),
      h('p', { class: 'why' }, h('b', {}, 'Why it matters to you'), t.whyItMatters)
    );
  }));
}

function renderStories(stories, topics) {
  $('#filters').replaceChildren(
    h('button', { class: 'chip', type: 'button', 'aria-pressed': 'true', 'data-topic': 'all' }, 'All'),
    ...topics.map((t) => h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false', 'data-topic': t.id }, t.label))
  );

  const label = Object.fromEntries(topics.map((t) => [t.id, t.label]));

  $('#stories-body').replaceChildren(...stories.map((s) => {
    const read  = h('button', { class: 'mark', type: 'button', 'aria-pressed': String(store.isRead(s.id)), title: 'Mark as read' }, '✓');
    const save  = h('button', { class: 'mark mark--save', type: 'button', 'aria-pressed': String(store.isSaved(s.id)), title: 'Save for later' }, '★');

    const article = h('article', {
      class: `story ${s.weight === 'lead' ? 'story--lead' : ''}`,
      'data-topic': s.topic,
      'data-id': s.id,
      'data-read': String(store.isRead(s.id)),
      tabindex: '-1'
    },
      h('div', { class: 'story__marks' }, read, save),
      h('div', {},
        h('div', { class: 'story__kicker' },
          h('span', { class: 'topic-tag' }, label[s.topic] || s.topic),
          h('span', { class: 'story__source' }, `${s.source} · ${ago(s.publishedAt)} · ${s.readMinutes} min`)
        ),
        h('h3', { class: 'story__headline' },
          s.url ? h('a', { href: s.url, rel: 'noopener' }, s.headline) : s.headline
        ),
        h('p', { class: 'story__summary' }, s.summary),
        s.whyItMatters && h('p', { class: 'why' }, h('b', {}, 'Why it matters'), s.whyItMatters)
      )
    );

    read.addEventListener('click', () => {
      const on = store.toggleRead(s.id);
      read.setAttribute('aria-pressed', String(on));
      article.dataset.read = String(on);
    });

    save.addEventListener('click', () => {
      const on = store.toggleSaved(s.id, { title: s.headline, source: s.source, url: s.url });
      save.setAttribute('aria-pressed', String(on));
      renderTray();
    });

    return article;
  }));
}

function renderVoices(voices) {
  $('#voices-body').replaceChildren(...voices.map((v) =>
    h('article', { class: 'voice' },
      h('div', { class: 'voice__meta' },
        h('span', { class: 'voice__kind' }, v.kind),
        h('span', { class: 'voice__author' }, v.author),
        h('span', { class: 'voice__outlet' },
          [v.handle, v.outlet, v.durationMinutes && `${v.durationMinutes} min`].filter(Boolean).join(' · ')
        ),
        h('span', { class: 'voice__outlet' }, ago(v.publishedAt))
      ),
      h('h3', { class: 'voice__title' }, v.url ? h('a', { href: v.url, rel: 'noopener' }, v.title) : v.title),
      h('p', { class: 'voice__excerpt' }, v.excerpt),
      v.takeaway && h('p', { class: 'voice__takeaway' }, v.takeaway)
    )
  ));
}

function renderChallenge(c) {
  $('#challenge-body').replaceChildren(
    h('div', { class: 'big-number' },
      h('span', { class: 'big-number__value' }, c.number.value),
      h('span', { class: 'big-number__label' }, c.number.label),
      h('p', { class: 'big-number__context' }, c.number.context)
    ),

    h('section', { class: 'module' },
      h('span', { class: 'eyebrow' }, 'Steelman'),
      h('h3', { class: 'module__title' }, c.steelman.claim),
      h('p', {}, h('strong', {}, 'What almost everyone thinks: '), c.steelman.consensus),
      h('p', {}, c.steelman.theOtherSide),
      h('p', { class: 'module__question' }, c.steelman.question)
    ),

    h('section', { class: 'module' },
      h('span', { class: 'eyebrow' }, 'Two takes'),
      h('h3', { class: 'module__title' }, c.twoTakes.subject),
      h('div', { class: 'takes' },
        h('div', { class: 'take take--a' }, h('b', {}, c.twoTakes.sideA.label), h('p', {}, c.twoTakes.sideA.text)),
        h('div', { class: 'take take--b' }, h('b', {}, c.twoTakes.sideB.label), h('p', {}, c.twoTakes.sideB.text))
      )
    ),

    h('section', { class: 'module' },
      h('span', { class: 'eyebrow' }, 'Learn one thing'),
      h('h3', { class: 'module__title' }, c.learn.term),
      h('p', {}, c.learn.definition),
      h('p', {}, h('strong', {}, 'Why you care: '), c.learn.why),
      h('p', {}, h('strong', {}, 'In practice: '), c.learn.example)
    )
  );
}

function renderTray() {
  const items = store.savedItems();
  $('#tray-count').textContent = items.length;
  $('#tray-list').replaceChildren(
    items.length
      ? items.map((i) => h('div', { class: 'tray__item' },
          i.url ? h('a', { href: i.url, rel: 'noopener' }, i.title) : h('span', {}, i.title),
          h('span', {}, i.source)
        ))
      : h('p', { class: 'tray__empty' }, 'Nothing saved yet. Press ★ on a story to keep it here.')
  );
}

/* --------------------------------------------------------------- controls -- */

function wireControls() {
  // Brief / Deep
  const mode = store.get('mode') || document.body.dataset.mode || 'brief';
  setMode(mode);
  $$('#mode-switch button').forEach((b) =>
    b.addEventListener('click', () => setMode(b.dataset.mode))
  );

  // Theme
  const saved = store.get('theme');
  if (saved) document.documentElement.setAttribute('data-theme', saved);
  $('#theme-toggle').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme')
      || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    store.set('theme', next);
  });

  // Topic filters
  $('#filters').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    $$('#filters .chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    const topic = chip.dataset.topic;
    $$('.story').forEach((s) => { s.hidden = topic !== 'all' && s.dataset.topic !== topic; });
  });

  // Collapse any panel
  $$('.panel__toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = btn.closest('.panel');
      const collapsed = panel.dataset.collapsed === 'true';
      panel.dataset.collapsed = String(!collapsed);
      btn.textContent = collapsed ? 'Hide' : 'Show';
      btn.setAttribute('aria-expanded', String(collapsed));
    });
  });

  // Saved tray
  $('#tray-toggle').addEventListener('click', () => {
    const tray = $('#tray');
    tray.hidden = !tray.hidden;
    $('#tray-toggle').setAttribute('aria-pressed', String(!tray.hidden));
  });
  $('#tray-close').addEventListener('click', () => {
    $('#tray').hidden = true;
    $('#tray-toggle').setAttribute('aria-pressed', 'false');
  });

  // Search filters stories by headline text
  $('#search').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    $$('.story').forEach((s) => {
      s.hidden = Boolean(q) && !s.textContent.toLowerCase().includes(q);
    });
  });

  wireKeyboard();
}

function setMode(mode) {
  document.body.dataset.mode = mode;
  store.set('mode', mode);
  $$('#mode-switch button').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
  );
}

// j / k move through stories, x marks read, s saves. Reading a brief should
// not require a mouse.
function wireKeyboard() {
  let cursor = -1;
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;

    const visible = $$('.story').filter((s) => !s.hidden);
    if (!visible.length) return;

    if (e.key === 'j' || e.key === 'k') {
      e.preventDefault();
      cursor = Math.max(0, Math.min(visible.length - 1, cursor + (e.key === 'j' ? 1 : -1)));
      const target = visible[cursor];
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.focus({ preventScroll: true });
    } else if (e.key === 'x' || e.key === 's') {
      const story = e.target.closest?.('.story') || visible[cursor];
      if (!story) return;
      e.preventDefault();
      $(e.key === 'x' ? '.mark' : '.mark--save', story).click();
    }
  });
}

/* ------------------------------------------------------------------- boot -- */

async function boot() {
  let brief;
  try {
    const res = await fetch(`data/brief.json?t=${Date.now()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    brief = await res.json();
  } catch (err) {
    $('#load-error').hidden = false;
    $('#load-error-detail').textContent =
      `Couldn't read data/brief.json (${err.message}). Run "npm run build", then reload. ` +
      `Opening index.html straight from the file system won't work either — use "npm start".`;
    return;
  }

  renderMasthead(brief.meta);
  renderTape(brief.markets);
  renderMarkets(brief.markets);
  renderPortfolio(brief.portfolio);
  renderWatchlist(brief.watchlist);
  renderCalendar(brief.calendar);
  renderTrends(brief.trends);
  renderStories(brief.stories, brief.meta.topics);
  renderVoices(brief.voices);
  renderChallenge(brief.challenge);
  renderTray();
  wireControls();
}

boot();
