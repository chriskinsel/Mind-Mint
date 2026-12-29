// Renders the brief from data/brief.json.
//
// One idea runs through this file: everything is a scannable row, and detail
// opens in place. Nothing long is visible until you ask for it.

import { store } from './store.js';
import { sparkline, trendChart } from './sparkline.js';
import { weatherIcon } from './icons.js';

const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ------------------------------------------------------------ formatting -- */

const pct = (n) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
const signClass = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');

const price = (n, unit) =>
  unit === '%' ? `${n.toFixed(2)}%`
               : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function ago(iso) {
  const mins = Math.round((Date.now() - new Date(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m`;
  const hrs = Math.round(mins / 60);
  return hrs < 24 ? `${hrs}h` : `${Math.round(hrs / 24)}d`;
}

const asDate = (ymd) => new Date(`${ymd}T12:00:00Z`);
const ymd = (d) => d.toISOString().slice(0, 10);
const shift = (ymdStr, days) => {
  const d = asDate(ymdStr);
  d.setUTCDate(d.getUTCDate() + days);
  return ymd(d);
};
const fmtDay = (ymdStr, opts) =>
  asDate(ymdStr).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

/* --------------------------------------------------------------- the row -- */

// A scannable line that opens in place. `trigger` is what you always see;
// `detail` is what appears when you click. `marks` sit outside the button
// because a button can't contain other buttons.
function row(className, { trigger, detail = null, marks = null, attrs = {} }) {
  const node = h('article', { class: `row ${className}`, ...attrs });
  const hasDetail = detail && detail.filter(Boolean).length;

  const head = hasDetail
    ? h('button', { class: 'row__trigger', type: 'button', 'aria-expanded': 'false' }, ...trigger)
    : h('div', { class: 'row__trigger' }, ...trigger);

  node.append(head);
  if (marks) node.append(h('div', { class: 'row__marks' }, ...marks));

  if (hasDetail) {
    node.append(h('div', { class: 'row__detail' }, ...detail));
    head.addEventListener('click', () => {
      const open = node.dataset.open !== 'true';
      node.dataset.open = String(open);
      head.setAttribute('aria-expanded', String(open));
    });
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

  // Offline, the service worker serves the last brief it saw. Say so rather
  // than letting yesterday's numbers pass for today's.
  const hoursOld = (Date.now() - new Date(meta.generatedAt)) / 3600000;
  if (hoursOld > 20) {
    $('#stale-banner').hidden = false;
    $('#stale-detail').textContent =
      `This is the brief from ${meta.edition}, saved on this device. ` +
      `Reconnect and reload to get today's.`;
  }

  if (meta.dataMode === 'sample') {
    $('#sample-banner').hidden = false;
    $('#sample-sections').textContent = meta.sampleSections.join(', ');
  }
}

/* ---- weather -------------------------------------------------------- */

function renderWeather(wx) {
  if (!wx) return;
  const detail = $('#weather-detail');

  const chip = h('button', {
    class: 'wx-chip', type: 'button',
    'aria-expanded': 'false', 'aria-controls': 'weather-detail',
    title: 'Show the week'
  },
    weatherIcon(wx.now.icon, 17),
    h('span', { class: 'wx-chip__temp' }, `${wx.now.temp}\u00B0`),
    h('span', {}, wx.now.condition),
    h('span', { class: 'wx-chip__hilo' }, `${wx.today.high}/${wx.today.low}`)
  );

  chip.addEventListener('click', () => {
    const open = detail.hidden;
    detail.hidden = !open;
    chip.setAttribute('aria-expanded', String(open));
  });

  $('#weather-slot').replaceChildren(chip);

  detail.replaceChildren(
    h('p', { class: 'wx-summary' },
      h('b', {}, `${wx.location}. `),
      wx.today.summary,
      ` Feels like ${wx.now.feelsLike}\u00B0. Sunrise ${wx.today.sunrise}, sunset ${wx.today.sunset}.`
    ),
    h('div', { class: 'wx-days' }, ...wx.days.map((d) =>
      h('div', { class: 'wx-day' },
        h('span', { class: 'wx-day__name' }, fmtDay(d.date, { weekday: 'short' })),
        weatherIcon(d.icon, 22),
        h('span', { class: 'wx-day__temps' }, h('b', {}, `${d.high}\u00B0`), ' ', h('span', {}, `${d.low}\u00B0`)),
        h('span', { class: 'wx-day__pop' }, d.precipChance >= 20 ? `${d.precipChance}%` : '')
      )
    ))
  );
}

/* ---- big ideas and the last word ------------------------------------ */

function renderBigIdeas(ideas) {
  if (!ideas || !ideas.length) { $('#bigideas').hidden = true; return; }

  $('#bigideas-body').replaceChildren(...ideas.map((idea, i) =>
    h('article', { class: 'idea' },
      h('span', { class: 'idea__num' }, String(i + 1).padStart(2, '0')),
      h('div', { class: 'idea__body' },
        h('span', { class: 'idea__title' }, idea.title),
        h('p', { class: 'idea__claim' }, idea.claim),
        h('p', { class: 'idea__explain' }, idea.explain),
        h('p', { class: 'why why--signal' }, h('b', {}, 'What to do with it'), idea.soWhat),
        idea.origin && h('p', { class: 'idea__origin' }, idea.origin)
      )
    )
  ));
}

function renderQuote(q) {
  if (!q) { $('#last-word').hidden = true; return; }
  $('#last-word').replaceChildren(
    h('span', { class: 'eyebrow' }, 'The last word'),
    h('blockquote', { class: 'last-word__quote' }, `\u201C${q.text}\u201D`),
    h('p', { class: 'last-word__attr' },
      h('b', {}, q.author),
      q.source && h('span', {}, ` \u00B7 ${q.source}`)
    )
  );
}

/* ---- tickers -------------------------------------------------------- */

// Two lines per row, because a rail is narrow and three figures abreast of a
// name does not fit: symbol and price on top, then name, month shape, and the
// two changes. The sparkline spans the month so it matches the month figure
// beside it rather than telling a second, shorter story.
function watchTrigger(q) {
  // A ticker with no price yet says so, instead of borrowing the look of a
  // real quote. The dashes are deliberate: they read as absent, not as zero.
  if (q.awaitingPrices || q.last === null || q.last === undefined) {
    return [
      h('span', { class: 'wl__top' },
        h('span', { class: 'wl__sym' }, q.symbol),
        h('span', { class: 'wl__last wl__last--none' }, '—')
      ),
      h('span', { class: 'wl__bot' },
        h('span', { class: 'wl__name' }, q.name),
        h('span', { class: 'wl__awaiting' }, 'No price source connected')
      )
    ];
  }
  return [
    h('span', { class: 'wl__top' },
      h('span', { class: 'wl__sym' }, q.symbol),
      h('span', { class: 'wl__last' }, price(q.last, q.unit))
    ),
    h('span', { class: 'wl__bot' },
      h('span', { class: 'wl__name' }, q.name),
      sparkline(q.spark, q.monthPct),
      h('span', { class: `wl__day ${signClass(q.changePct)}` }, pct(q.changePct)),
      h('span', { class: `wl__mo ${signClass(q.monthPct)}` }, pct(q.monthPct))
    )
  ];
}

function renderWatchlist(items) {
  if (!items || !items.length) { $('#watchlist').hidden = true; return; }
  $('#watchlist').hidden = false;
  $('#watchlist-body').replaceChildren(...items.map((w) => {
    const id = w.symbol.replace(/\W/g, '');
    const field = h('textarea', {
      class: 'note-field', id: `note-${id}`,
      placeholder: 'Anything you want to remember about this one…',
      oninput: (e) => store.setNote(w.symbol, e.target.value)
    });
    field.value = store.note(w.symbol);

    return row('wl-row', {
      trigger: watchTrigger(w),
      detail: [
        w.note && h('p', { class: 'why why--signal' }, h('b', {}, 'Why it\'s here'), w.note),
        w.trigger && h('div', { class: 'kv' },
          h('span', { class: 'trigger-badge' }, w.trigger)
        ),
        field
      ]
    });
  }));
}

// Market-wide, deliberately: the question this answers is what moved that you
// weren't already watching. The reason sits in the detail like every other
// row on the page, so Expand opens all six at once.
function moverRow(m) {
  return row('mv-row', {
    trigger: [
      h('span', { class: 'mv__id' },
        h('span', { class: 'mv__sym' }, m.symbol),
        h('span', { class: 'mv__name' }, m.name)
      ),
      h('span', { class: `mv__delta ${signClass(m.changePct)}` }, pct(m.changePct))
    ],
    detail: [
      m.why && h('p', {}, m.why),
      m.sector && h('p', { class: 'row__source' }, m.sector)
    ]
  });
}

function moverGroup(label, rows, emptyNote) {
  return h('div', { class: 'mv-group' },
    h('h3', { class: 'mv-group__title' }, label),
    rows.length
      ? h('div', {}, ...rows.map(moverRow))
      // An empty list is explained rather than left blank: the monthly ranking
      // needs a month of mornings behind it and says so until it has one.
      : h('p', { class: 'panel__note' }, emptyNote)
  );
}

function renderDigest(digest) {
  if (!digest || !digest.length) { $('#digest').hidden = true; return; }
  $('#digest').hidden = false;
  $('#digest-body').replaceChildren(...digest.map((e) => {
    const outlets = e.publishers.length === 1
      ? e.publishers[0]
      : `${e.publishers.length} outlets`;
    return row('digest-row', {
      trigger: [
        h('span', { class: 'digest__line' }, e.line),
        h('span', { class: 'row__meta' },
          [outlets, e.pieces > 1 ? `${e.pieces} pieces` : null, ago(e.newest)]
            .filter(Boolean).join(' \u00b7 '))
      ],
      detail: [
        // The underlying coverage, for anyone who wants to go further than the
        // line. The point of the line is not needing to.
        h('ul', { class: 'digest__sources' }, ...e.sources.map((s) =>
          h('li', {},
            h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.headline),
            h('span', { class: 'digest__outlet' }, s.source)
          )
        )),
        // Says whether the line was written or borrowed. A reader should be
        // able to tell a summary from one outlet's headline.
        e.written === false
          ? h('p', { class: 'row__source' },
              'Headline taken from the coverage \u2014 no summary key configured.')
          : null
      ]
    });
  }));
}

function renderMovers(movers) {
  // Older cached briefs held a plain array here. Accept both rather than
  // throwing at a visitor whose browser kept yesterday's shape.
  const shaped = Array.isArray(movers)
    ? { daily: movers, monthly: [], monthlyReady: false }
    : movers;
  if (!shaped) { $('#movers').hidden = true; return; }
  // An empty panel that explains why is kept; one with nothing to say is not.
  if (!shaped.daily?.length && !shaped.monthly?.length && !shaped.awaitingPrices
      && shaped.monthlyReady !== false) {
    $('#movers').hidden = true;
    return;
  }
  $('#movers').hidden = false;
  const noSource = shaped.awaitingPrices === true;
  $('#movers-body').replaceChildren(
    moverGroup('Today', shaped.daily ?? [],
      noSource ? 'No price source connected.' : 'No prices came back this morning.'),
    moverGroup('This month', shaped.monthly ?? [],
      noSource ? 'No price source connected.'
        : shaped.monthlyReady === false
          ? 'Monthly ranking starts once a month of daily prices has been collected.'
          : 'No monthly moves to report.')
  );
}

function renderMarkets(markets) {
  $('#tape-strip').replaceChildren(...markets.tape.map((q) =>
    h('span', { class: 'tape__item' },
      h('span', { class: 'tape__label' }, q.name),
      h('span', { class: 'tape__last num' }, price(q.last, q.unit)),
      h('span', { class: `tape__delta num ${signClass(q.changePct)}` }, pct(q.changePct))
    )
  ));
  $('#market-status').textContent = markets.statusNote;
}

/* ---- happenings ----------------------------------------------------- */

// Today / this week / this month, measured forward from the edition date.
const SCOPES = {
  today: { label: 'Today', days: 0,  title: 'Just today' },
  week:  { label: 'Week',  days: 6,  title: 'Today and the next six days' },
  month: { label: 'Month', days: 34, title: 'Today and the next five weeks' }
};

let allHappenings = [];
let todayYmd = '';

function inScope(scope) {
  const last = shift(todayYmd, SCOPES[scope].days);
  return allHappenings.filter((e) => e.date >= todayYmd && e.date <= last);
}

function dayLabel(date) {
  if (date === todayYmd) return 'Today';
  if (date === shift(todayYmd, 1)) return 'Tomorrow';
  return fmtDay(date, { weekday: 'long' });
}

// The tab counts, the date range and aria-selected describe the tabs, not the
// list, so they are set before the list is built. They used to live at the end
// of this function, after the early return for an empty scope — so a quiet day
// left the counts blank, the range stale and the wrong tab marked selected to
// a screen reader. A real calendar has empty days; the chrome cannot depend on
// there being something to show.
function renderScopeChrome(scope) {
  const last = shift(todayYmd, SCOPES[scope].days);
  $('#scope-range').textContent = scope === 'today'
    ? fmtDay(todayYmd, { weekday: 'long', month: 'long', day: 'numeric' })
    : `${fmtDay(todayYmd, { month: 'short', day: 'numeric' })} – ${fmtDay(last, { month: 'short', day: 'numeric' })}`;

  for (const [key, meta] of Object.entries(SCOPES)) {
    $(`#tab-${key} .tabs__count`).textContent = inScope(key).length;
    $(`#tab-${key}`).setAttribute('aria-selected', String(key === scope));
    $(`#tab-${key}`).title = meta.title;
  }
}

function renderHappenings(scope) {
  const events = inScope(scope);
  const body = $('#happenings-body');
  renderScopeChrome(scope);

  if (!events.length) {
    const next = allHappenings.find((e) => e.date >= todayYmd);
    body.replaceChildren(h('p', { class: 'empty' },
      next
        ? `Nothing ${scope === 'today' ? 'today' : 'in this window'}. Next up: ${next.label}, ${fmtDay(next.date, { month: 'short', day: 'numeric' })}.`
        : 'Nothing scheduled.'
    ));
    return;
  }

  const byDay = new Map();
  for (const e of events) {
    if (!byDay.has(e.date)) byDay.set(e.date, []);
    byDay.get(e.date).push(e);
  }

  const out = [];
  for (const [date, items] of byDay) {
    // In the Today view a date header is just noise.
    if (scope !== 'today') {
      out.push(h('div', { class: `day-head ${date === todayYmd ? 'day-head--today' : ''}` },
        h('b', {}, dayLabel(date)),
        h('span', {}, fmtDay(date, { month: 'short', day: 'numeric' }))
      ));
    }
    out.push(...items.map((e) => row('hap-row', {
      trigger: [
        h('span', { class: `dot dot--${e.importance}`, title: `${e.importance} importance` }),
        h('span', { class: 'row__title' }, e.label),
        h('span', { class: 'type-tag' }, e.type)
      ],
      detail: e.detail ? [h('p', {}, e.detail)] : null
    })));
  }
  body.replaceChildren(...out);

}

/* ---- the read ------------------------------------------------------- */

function renderStories(stories, topics) {
  $('#filters').replaceChildren(
    h('button', { class: 'chip', type: 'button', 'aria-pressed': 'true', 'data-topic': 'all' }, 'All'),
    ...topics.map((t) => h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false', 'data-topic': t.id }, t.label))
  );

  const label = Object.fromEntries(topics.map((t) => [t.id, t.label]));

  $('#stories-body').replaceChildren(...stories.map((s) => {
    const read = h('button', { class: 'mark', type: 'button', 'aria-pressed': String(store.isRead(s.id)), title: 'Mark read (x)' }, '✓');
    const save = h('button', { class: 'mark mark--save', type: 'button', 'aria-pressed': String(store.isSaved(s.id)), title: 'Save for later (s)' }, '★');

    const node = row(`news-row ${s.weight === 'lead' ? 'news-row--lead' : ''}`, {
      attrs: { 'data-topic': s.topic, 'data-id': s.id, 'data-read': String(store.isRead(s.id)), tabindex: '-1' },
      trigger: [
        h('span', { class: 'topic-tag' }, label[s.topic] || s.topic),
        h('span', { class: 'row__title' }, s.headline),
        h('span', { class: 'row__meta' }, `${ago(s.publishedAt)} · ${s.readMinutes}m`)
      ],
      marks: [read, save],
      detail: [
        h('p', {}, s.summary),
        s.whyItMatters && h('p', { class: 'why' }, h('b', {}, 'Why it matters'), s.whyItMatters),
        s.url && h('p', {}, h('a', { href: s.url, rel: 'noopener' }, `Read it at ${s.source} →`))
      ]
    });

    read.addEventListener('click', () => {
      const on = store.toggleRead(s.id);
      read.setAttribute('aria-pressed', String(on));
      node.dataset.read = String(on);
    });
    save.addEventListener('click', () => {
      const on = store.toggleSaved(s.id, { title: s.headline, source: s.source, url: s.url });
      save.setAttribute('aria-pressed', String(on));
      renderTray();
    });

    return node;
  }));
}

function renderTrends(trends) {
  $('#trends-body').replaceChildren(...trends.map((t) => {
    const pts = t.series.points;
    const chart = trendChart(pts, { height: 64 });
    chart.classList.add('chart');
    return row('trend-row', {
      trigger: [
        h('span', { class: 'row__title' }, t.title),
        // The current reading is the thing worth seeing at a glance; the chart
        // is context for it. Sample data carries no reading, so fall back to
        // the bare endpoints rather than printing 'undefined'.
        t.reading
          ? h('span', { class: 'trend__reading', 'data-direction': t.reading.direction },
              h('b', {}, t.reading.value),
              h('span', {}, `${t.reading.change} ${t.reading.over}`))
          : null,
        chart,
        h('span', { class: 'trend__axis' },
          h('span', {}, `${pts[0]}${t.series.unit}`),
          h('span', {}, t.series.label),
          h('span', {}, `${pts.at(-1)}${t.series.unit}`)
        )
      ],
      detail: [
        h('p', {}, t.summary),
        h('p', { class: 'why' }, h('b', {}, 'Why it matters to you'), t.whyItMatters),
        t.reading && t.source
          ? h('p', { class: 'row__source' }, `${t.source}, latest reading ${t.reading.asOf}`)
          : null
      ]
    });
  }));
}

// For a podcast the running time is the fact that decides whether you press
// play, and it was sitting in the data unused. Hours and minutes rather than
// "96 min", because nobody thinks in minutes past about ninety.
function runLength(v) {
  const m = v.durationMinutes;
  if (!m) return '';
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

function renderVoices(voices) {
  $('#voices-body').replaceChildren(...voices.map((v) =>
    row('voice-row', {
      trigger: [
        h('span', { class: 'voice__kind' }, v.kind),
        h('span', { class: 'row__title' }, v.title),
        h('span', { class: 'row__meta' }, [v.author, runLength(v), ago(v.publishedAt)].filter(Boolean).join(' · '))
      ],
      detail: [
        h('p', {}, v.excerpt),
        v.takeaway && h('p', { class: 'why why--signal' }, h('b', {}, 'Takeaway'), v.takeaway),
        v.url && h('p', {}, h('a', { href: v.url, rel: 'noopener' }, `Open at ${v.outlet} →`))
      ]
    })
  ));
}

function renderChallenge(c) {
  $('#challenge-body').replaceChildren(
    // The value is live; if FRED did not answer it is null, and a label and
    // commentary with an empty space where the figure should be reads as a
    // broken page. Better to drop the block than to show a hole.
    c.number.value
      ? h('div', { class: 'big-number' },
          h('span', { class: 'big-number__value' }, c.number.value),
          h('span', { class: 'big-number__label' }, c.number.label),
          h('p', { class: 'big-number__context' }, c.number.context),
          c.number.asOf
            ? h('p', { class: 'row__source' }, `${c.number.source}, ${c.number.asOf}`)
            : null
        )
      : null,

    h('div', { class: 'module' }, row('', {
      trigger: [
        h('span', { class: 'eyebrow' }, 'Steelman'),
        h('span', { class: 'row__title' }, c.steelman.claim)
      ],
      detail: [
        h('p', {}, h('b', {}, 'What almost everyone thinks: '), c.steelman.consensus),
        h('p', {}, c.steelman.theOtherSide),
        h('p', { class: 'module__question' }, c.steelman.question)
      ]
    })),

    h('div', { class: 'module' }, row('', {
      trigger: [
        h('span', { class: 'eyebrow' }, 'Two takes'),
        h('span', { class: 'row__title' }, c.twoTakes.subject)
      ],
      detail: [
        h('div', { class: 'takes' },
          h('div', { class: 'take take--a' }, h('b', {}, c.twoTakes.sideA.label), h('p', {}, c.twoTakes.sideA.text)),
          h('div', { class: 'take take--b' }, h('b', {}, c.twoTakes.sideB.label), h('p', {}, c.twoTakes.sideB.text))
        )
      ]
    })),

    h('div', { class: 'module' }, row('', {
      trigger: [
        h('span', { class: 'eyebrow' }, 'Learn one thing'),
        h('span', { class: 'row__title' }, c.learn.term)
      ],
      detail: [
        h('p', {}, c.learn.definition),
        h('p', {}, h('b', {}, 'Why you care: '), c.learn.why),
        h('p', {}, h('b', {}, 'In practice: '), c.learn.example)
      ]
    }))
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
      : h('p', { class: 'empty' }, 'Nothing saved. Press ★ on a row to keep it here.')
  );
}

/* --------------------------------------------------------------- controls -- */

function setMode(mode) {
  document.body.dataset.mode = mode;
  store.set('mode', mode);
  // Switching mode clears per-row overrides, so the toggle always wins.
  $$('.row[data-open]').forEach((r) => r.removeAttribute('data-open'));
  $$('.row__trigger[aria-expanded]').forEach((t) => t.setAttribute('aria-expanded', String(mode === 'deep')));
  $$('#mode-switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
}

function wireControls() {
  setMode(store.get('mode') || 'brief');
  $$('#mode-switch button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  const savedTheme = store.get('theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
  $('#theme-toggle').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme')
      || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    store.set('theme', next);
  });

  $('#filters').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    $$('#filters .chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    const topic = chip.dataset.topic;
    $$('.news-row').forEach((s) => { s.hidden = topic !== 'all' && s.dataset.topic !== topic; });
  });

  $('#tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) renderHappenings(tab.dataset.scope);
  });

  $$('.panel__toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = btn.closest('.panel');
      const collapsed = panel.dataset.collapsed === 'true';
      panel.dataset.collapsed = String(!collapsed);
      btn.textContent = collapsed ? 'Hide' : 'Show';
      btn.setAttribute('aria-expanded', String(collapsed));
    });
  });

  $('#tray-toggle').addEventListener('click', () => {
    const tray = $('#tray');
    tray.hidden = !tray.hidden;
    $('#tray-toggle').setAttribute('aria-pressed', String(!tray.hidden));
  });
  $('#tray-close').addEventListener('click', () => {
    $('#tray').hidden = true;
    $('#tray-toggle').setAttribute('aria-pressed', 'false');
  });

  $('#search').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    $$('.news-row').forEach((s) => { s.hidden = Boolean(q) && !s.textContent.toLowerCase().includes(q); });
  });

  wireKeyboard();
}

// j/k move, Enter opens, x marks read, s saves.
function wireKeyboard() {
  let cursor = -1;
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;

    const visible = $$('.news-row').filter((s) => !s.hidden);
    if (!visible.length) return;

    if (e.key === 'j' || e.key === 'k') {
      e.preventDefault();
      cursor = Math.max(0, Math.min(visible.length - 1, cursor + (e.key === 'j' ? 1 : -1)));
      visible[cursor].scrollIntoView({ block: 'center', behavior: 'smooth' });
      visible[cursor].focus({ preventScroll: true });
    } else if (e.key === 'x' || e.key === 's') {
      const story = e.target.closest?.('.news-row') || visible[cursor];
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
    $('#load-error-detail').textContent = navigator.onLine
      ? `Couldn't read data/brief.json (${err.message}). Run "npm start" — opening index.html ` +
        `straight from the file system won't work, because browsers block fetch over file://.`
      : `You're offline and no brief has been saved on this device yet. ` +
        `Open Mind Mint once with a connection and it will work offline after that.`;
    return;
  }

  allHappenings = brief.happenings;
  todayYmd = brief.meta.today;

  renderMasthead(brief.meta);
  renderWeather(brief.weather);
  renderMarkets(brief.markets);
  renderWatchlist(brief.watchlist);
  renderDigest(brief.digest);
  renderMovers(brief.movers);
  renderHappenings('today');
  renderStories(brief.stories, brief.meta.topics);
  renderTrends(brief.trends);
  renderVoices(brief.voices);
  renderBigIdeas(brief.bigIdeas);
  renderChallenge(brief.challenge);
  renderQuote(brief.quote);
  renderTray();
  wireControls();
}

boot();
