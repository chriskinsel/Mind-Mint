// Sample edition.
//
// Every number and every story in here is invented. It exists so the page has
// something to render while we wire up real sources one at a time. The page
// reads meta.dataMode and shows a banner so a sample edition can never be
// mistaken for a real one.
//
// As each real source lands (src/sources/quotes.js, rss.js, calendar.js...),
// build.js stops calling the matching function here and calls that instead.

// Deterministic pseudo-random so the committed brief.json doesn't churn on
// every build. Not cryptographic; just a repeatable walk for the sparklines.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// A 20-point random walk ending at `last`, drifting by `pct` overall.
// Low noise on purpose: at 54 pixels wide, a jagged line reads as static.
function walk(last, pct, seed) {
  const rand = seeded(seed);
  const start = last / (1 + pct / 100);
  const points = [];
  // Scale the wobble to the size of the day's move, with a small floor,
  // so a 0.1% day doesn't render as a seismograph.
  const wobble = Math.max(Math.abs(last - start) * 0.5, Math.abs(last) * 0.0009);
  let drift = 0;
  for (let i = 0; i < 20; i++) {
    const t = i / 19;
    const trend = start + (last - start) * t;
    drift = drift * 0.72 + (rand() - 0.5) * wobble;
    points.push(Number((trend + drift).toFixed(2)));
  }
  points[points.length - 1] = last;
  return points;
}

function quote(symbol, name, last, changePct, seed, extra = {}) {
  const change = Number((last * (changePct / 100)).toFixed(2));
  return {
    symbol, name, last,
    change,
    changePct,
    spark: walk(last, changePct, seed),
    ...extra
  };
}

export function markets() {
  return {
    status: 'closed',
    statusNote: 'US equities closed. Next session Monday.',
    nextEvent: { label: 'Opening bell', at: '2026-12-28T14:30:00Z' },

    tape: [
      quote('^GSPC', 'S&P 500',   6184.21, 0.31, 101),
      quote('^IXIC', 'Nasdaq',   20412.88, 0.58, 102),
      quote('^DJI',  'Dow',      44980.10, -0.12, 103),
      quote('^VIX',  'VIX',         14.62, -3.40, 104),
      quote('DGS10', '10Y',          4.38, 1.15, 105, { unit: '%' }),
      quote('CL=F',  'WTI',         71.44, -0.85, 106),
      quote('GC=F',  'Gold',      2718.30, 0.44, 107),
      quote('BTC-USD','Bitcoin',  97240.00, 1.92, 108)
    ],

    groups: [
      {
        id: 'indices', label: 'Indices',
        items: [
          quote('^GSPC', 'S&P 500',  6184.21, 0.31, 201),
          quote('^IXIC', 'Nasdaq',  20412.88, 0.58, 202),
          quote('^DJI',  'Dow',     44980.10, -0.12, 203),
          quote('^RUT',  'Russell 2000', 2341.55, -0.74, 204),
          quote('^VIX',  'VIX',        14.62, -3.40, 205)
        ]
      },
      {
        id: 'rates', label: 'Rates & credit',
        items: [
          quote('DGS2',  '2-year',   4.11, 0.74, 206, { unit: '%' }),
          quote('DGS10', '10-year',  4.38, 1.15, 207, { unit: '%' }),
          quote('DGS30', '30-year',  4.61, 0.88, 208, { unit: '%' }),
          quote('T10Y2Y','10Y–2Y spread', 0.27, 7.20, 209, { unit: '%', note: 'Positive. Un-inverted since 2024.' }),
          quote('MORTGAGE30US', '30Y mortgage', 6.54, -0.30, 210, { unit: '%' })
        ]
      },
      {
        id: 'commodities', label: 'Commodities',
        items: [
          quote('CL=F', 'WTI crude',   71.44, -0.85, 211, { unit: '$' }),
          quote('GC=F', 'Gold',      2718.30, 0.44, 212, { unit: '$' }),
          quote('HG=F', 'Copper',       4.41, 1.34, 213, { unit: '$' }),
          quote('NG=F', 'Nat gas',      3.12, -2.10, 214, { unit: '$' })
        ]
      },
      {
        id: 'fx', label: 'FX & crypto',
        items: [
          quote('DX-Y.NYB', 'Dollar index', 104.82, -0.22, 215),
          quote('EURUSD=X', 'EUR/USD',        1.0712, 0.18, 216),
          quote('BTC-USD',  'Bitcoin',    97240.00, 1.92, 217),
          quote('ETH-USD',  'Ethereum',     3418.60, 2.44, 218)
        ]
      }
    ]
  };
}

export function holdings(entries) {
  const priced = {
    'AAPL':  { name: 'Apple',              last: 231.40, changePct: 0.52, seed: 301 },
    'MSFT':  { name: 'Microsoft',          last: 438.12, changePct: 0.91, seed: 302 },
    'BRK.B': { name: 'Berkshire Hathaway', last: 471.05, changePct: -0.18, seed: 303 },
    'VTI':   { name: 'Vanguard Total Mkt', last: 298.77, changePct: 0.34, seed: 304 },
    'O':     { name: 'Realty Income',      last:  54.18, changePct: -1.42, seed: 305 }
  };

  return entries.map((e) => {
    const p = priced[e.symbol] || { name: e.symbol, last: 100, changePct: 0, seed: 399 };
    const q = quote(e.symbol, p.name, p.last, p.changePct, p.seed);
    return {
      ...q,
      note: e.note || '',
      // Per-ticker return, if you told us what you paid. Never a portfolio total.
      costBasis: e.costBasis ?? null,
      returnPct: e.costBasis ? Number((((p.last - e.costBasis) / e.costBasis) * 100).toFixed(1)) : null
    };
  });
}

export function watchlist(entries) {
  const priced = {
    'NVDA': { name: 'NVIDIA',        last: 141.22, changePct: 1.84, seed: 401, nextEvent: 'Q4 earnings · Feb 18' },
    'UNH':  { name: 'UnitedHealth',  last: 318.40, changePct: -0.92, seed: 402, nextEvent: 'Q4 earnings · Jan 14' },
    'PLD':  { name: 'Prologis',      last: 108.75, changePct: -1.10, seed: 403, nextEvent: 'Q4 earnings · Jan 21' },
    'TLT':  { name: '20+ Yr Treasury',last: 88.14, changePct: -0.61, seed: 404, nextEvent: 'FOMC · Jan 27–28' },
    'URA':  { name: 'Uranium ETF',   last:  34.90, changePct: 2.21, seed: 405, nextEvent: 'No scheduled catalyst' }
  };

  return entries.map((e) => {
    const p = priced[e.symbol] || { name: e.symbol, last: 100, changePct: 0, seed: 499, nextEvent: '' };
    return {
      ...quote(e.symbol, p.name, p.last, p.changePct, p.seed),
      thesis: e.thesis || '',
      trigger: e.trigger || '',
      nextEvent: p.nextEvent
    };
  });
}

export function happenings() {
  // Dated things worth knowing about, from today out through the next month.
  // Types drive the tag; importance drives the dot.
  return [
    { date: '2026-12-27', type: 'market',   importance: 'low',    label: 'Markets closed — Sunday', detail: 'Futures reopen at 6pm ET.' },
    { date: '2026-12-27', type: 'personal', importance: 'medium', label: 'Four days left to harvest losses', detail: 'Anything you want to realize against 2026 gains has to settle by the 31st.' },

    { date: '2026-12-28', type: 'econ',     importance: 'low',    label: 'Dallas Fed manufacturing', detail: 'Regional survey. A temperature check, not a mover.' },
    { date: '2026-12-28', type: 'market',   importance: 'low',    label: 'Thin holiday liquidity', detail: 'Low volume exaggerates moves all week. Discount what you see.' },

    { date: '2026-12-29', type: 'econ',     importance: 'medium', label: 'Case-Shiller home prices', detail: 'October reading. Your read on whether price declines are broadening past the Sun Belt.' },
    { date: '2026-12-29', type: 'econ',     importance: 'low',    label: 'Consumer confidence', detail: 'The expectations sub-index leads spending by about a quarter.' },

    { date: '2026-12-30', type: 'econ',     importance: 'medium', label: 'Pending home sales', detail: 'Leads existing-home sales by roughly six weeks. Matters for your O position.' },
    { date: '2026-12-30', type: 'econ',     importance: 'low',    label: 'Weekly jobless claims', detail: 'Pulled forward for the holiday.' },

    { date: '2026-12-31', type: 'policy',   importance: 'high',   label: 'Tax year ends', detail: 'Last day for loss harvesting, charitable gifts, and 2026 IRA conversions.' },
    { date: '2026-12-31', type: 'market',   importance: 'low',    label: 'Final session of 2026', detail: 'Early close in bonds at 2pm ET.' },

    { date: '2027-01-01', type: 'market',   importance: 'low',    label: 'New Year\u2019s Day — markets closed', detail: '' },
    { date: '2027-01-01', type: 'policy',   importance: 'medium', label: 'State tax changes take effect', detail: 'Several state income and property tax changes begin today.' },

    { date: '2027-01-02', type: 'econ',     importance: 'medium', label: 'ISM manufacturing', detail: 'First real datapoint of the year. 50 is the line between expansion and contraction.' },

    { date: '2027-01-06', type: 'econ',     importance: 'high',   label: 'December jobs report', detail: 'The number that reprices the front end of the curve. Watch average hourly earnings more than the headline.' },
    { date: '2027-01-06', type: 'fed',      importance: 'medium', label: 'FOMC minutes', detail: 'Minutes from the December meeting. Look for how many members wanted to hold.' },

    { date: '2027-01-08', type: 'econ',     importance: 'low',    label: 'Consumer credit', detail: 'Revolving balances are the tell on whether the consumer is stretching.' },

    { date: '2027-01-13', type: 'econ',     importance: 'high',   label: 'December CPI', detail: 'Core services ex-housing is the line item that moves rates. Everything else is noise.' },

    { date: '2027-01-14', type: 'earnings', importance: 'high',   label: 'Big banks open earnings season', detail: 'Net interest margin and loan-loss provisions. The economy, told sideways.' },
    { date: '2027-01-14', type: 'earnings', importance: 'high',   label: 'UNH reports Q4', detail: 'On your watchlist. Medical loss ratio is the number that decides the story.' },

    { date: '2027-01-15', type: 'econ',     importance: 'medium', label: 'Retail sales', detail: 'The holiday verdict.' },

    { date: '2027-01-18', type: 'market',   importance: 'low',    label: 'MLK Day — markets closed', detail: '' },

    { date: '2027-01-21', type: 'earnings', importance: 'medium', label: 'PLD reports Q4', detail: 'On your watchlist. Same-store net operating income and leasing spreads.' },

    { date: '2027-01-26', type: 'econ',     importance: 'medium', label: 'Case-Shiller home prices', detail: 'November reading.' },

    { date: '2027-01-27', type: 'fed',      importance: 'high',   label: 'FOMC decision, day one', detail: 'Two-day meeting begins.' },
    { date: '2027-01-28', type: 'fed',      importance: 'high',   label: 'FOMC decision and press conference', detail: 'The dot plot tells you more than the decision does.' },
    { date: '2027-01-28', type: 'earnings', importance: 'high',   label: 'AAPL reports Q1', detail: 'You own it. Services revenue and China.' },

    { date: '2027-01-29', type: 'econ',     importance: 'high',   label: 'Q4 GDP, first estimate', detail: 'Watch final sales to private domestic purchasers, not the headline.' },
    { date: '2027-01-29', type: 'earnings', importance: 'high',   label: 'MSFT reports Q2', detail: 'You own it. Azure growth rate and capex guidance.' }
  ];
}

export function trends() {
  return [
    {
      id: 'curve',
      title: 'The yield curve is positive again, and nobody is celebrating',
      summary: 'The 10Y–2Y spread has been positive for most of two years after the longest inversion on record. Historically, un-inversion is the part of the cycle that precedes trouble, not the part that ends it.',
      whyItMatters: 'If you own long-duration assets (your TLT watch, your REIT position), the shape of the curve is the whole trade. A steepener driven by the long end rising is a very different world from one driven by the front end falling.',
      series: { label: '10Y–2Y spread, bps', unit: 'bps', points: [-48, -41, -33, -20, -8, 2, 9, 14, 11, 18, 23, 27] },
      tags: ['rates', 'macro']
    },
    {
      id: 'power',
      title: 'Datacenter power demand is becoming a utilities story',
      summary: 'Load growth forecasts from regional grid operators have been revised up repeatedly. The constraint on AI buildout is shifting from chips to interconnect queues and transformers.',
      whyItMatters: 'This is the second-order trade behind your NVDA watch. The picks-and-shovels layer is now electrical equipment, independent power producers, and anything with a long-term power purchase agreement.',
      series: { label: 'Forecast US load growth, % per year', unit: '%', points: [0.4, 0.5, 0.5, 0.8, 1.2, 1.9, 2.4, 2.6, 2.8, 3.0, 3.1, 3.2] },
      tags: ['tech', 'energy', 'utilities']
    },
    {
      id: 'housing',
      title: 'Housing is frozen, not falling',
      summary: 'Existing-home transaction volume sits near multi-decade lows while prices hold. Owners with sub-4% mortgages are not selling, so supply never arrives to clear the market.',
      whyItMatters: 'A frozen market breaks the usual link between rates and prices. If you are underwriting real estate, volume and days-on-market tell you more right now than the price index does.',
      series: { label: 'Existing-home sales, millions SAAR', unit: 'M', points: [5.9, 5.4, 4.8, 4.3, 4.1, 4.0, 3.9, 4.0, 4.1, 4.0, 4.1, 4.2] },
      tags: ['realestate', 'rates']
    }
  ];
}

export function stories() {
  return [
    { id: 's1', topic: 'markets', weight: 'lead', source: 'Sample wire', url: '', publishedAt: '2026-12-27T10:40:00Z', readMinutes: 4,
      headline: 'Placeholder: Treasury yields back up ahead of quarterly refunding',
      summary: 'Illustrative story used to show how a market lead renders. Real text arrives when the RSS pipeline is wired.',
      whyItMatters: 'The "why it matters" line is written for you, not scraped. It is the part of the brief that should make you smarter, so it gets its own field in the data and its own typographic treatment on the page.' },

    { id: 's2', topic: 'national', weight: 'lead', source: 'Sample wire', url: '', publishedAt: '2026-12-27T09:15:00Z', readMinutes: 5,
      headline: 'Placeholder: Federal spending deal faces a January deadline',
      summary: 'Illustrative national story. Shows the lead treatment in the second slot.',
      whyItMatters: 'Fiscal deadlines move the front end of the curve and the dollar before they move headlines. Watch the date, not the rhetoric.' },

    { id: 's3', topic: 'geopolitics', weight: 'standard', source: 'Sample wire', url: '', publishedAt: '2026-12-27T08:02:00Z', readMinutes: 6,
      headline: 'Placeholder: Shipping rates rise on a re-routed trade lane',
      summary: 'Illustrative geopolitics item.',
      whyItMatters: 'Freight rates are one of the few real-time reads on whether a geopolitical event is actually affecting commerce or only the news cycle.' },

    { id: 's4', topic: 'tech', weight: 'standard', source: 'Sample wire', url: '', publishedAt: '2026-12-27T07:30:00Z', readMinutes: 3,
      headline: 'Placeholder: Another model release, another capex revision',
      summary: 'Illustrative tech item.',
      whyItMatters: 'Capex guidance is the number that reaches your portfolio. Model benchmarks mostly do not.' },

    { id: 's5', topic: 'realestate', weight: 'standard', source: 'Sample wire', url: '', publishedAt: '2026-12-27T06:50:00Z', readMinutes: 4,
      headline: 'Placeholder: Office conversions clear a financing hurdle in two metros',
      summary: 'Illustrative real-estate item.',
      whyItMatters: 'Conversion economics are the hinge on whether the office write-down cycle ends in 2027 or 2030.' },

    { id: 's6', topic: 'politics', weight: 'standard', source: 'Sample wire', url: '', publishedAt: '2026-12-27T06:10:00Z', readMinutes: 5,
      headline: 'Placeholder: State-level tax changes take effect January 1',
      summary: 'Illustrative politics item.',
      whyItMatters: 'Policy that changes after-tax returns is investment news wearing a politics costume.' },

    { id: 's7', topic: 'markets', weight: 'standard', source: 'Sample wire', url: '', publishedAt: '2026-12-27T05:45:00Z', readMinutes: 3,
      headline: 'Placeholder: Small caps lag again as the index narrows',
      summary: 'Illustrative market breadth item.',
      whyItMatters: 'Breadth tells you how much of the rally you actually own.' },

    { id: 's8', topic: 'tech', weight: 'standard', source: 'Sample wire', url: '', publishedAt: '2026-12-27T05:00:00Z', readMinutes: 7,
      headline: 'Placeholder: A long read on chip supply outside Taiwan',
      summary: 'Illustrative long-form tech item, included to show the read-time badge at the top of its range.',
      whyItMatters: 'Concentration risk in one strait is the largest unhedged position most portfolios hold.' }
  ];
}

export function voices() {
  return [
    { id: 'v1', kind: 'essay', author: 'Sample author', handle: '', outlet: 'Sample Substack', publishedAt: '2026-12-26T14:00:00Z', url: '',
      title: 'Placeholder: What the frozen housing market does to household formation',
      excerpt: 'An illustrative excerpt. When the essay pipeline is wired this will hold the first few lines of the piece.',
      takeaway: 'The demographic consequence of low transaction volume is the part almost nobody prices.' },

    { id: 'v2', kind: 'podcast', author: 'Sample host', handle: '', outlet: 'Sample Podcast', publishedAt: '2026-12-26T09:00:00Z', url: '', durationMinutes: 68,
      title: 'Placeholder: An hour on energy constraints and AI buildout',
      excerpt: 'Illustrative episode description.',
      takeaway: 'Interconnect queues, not chips, are the binding constraint through 2028.' },

    { id: 'v3', kind: 'post', author: 'Sample thinker', handle: '@sample', outlet: 'X', publishedAt: '2026-12-27T02:11:00Z', url: '',
      title: 'Placeholder: A short thread on breadth and index concentration',
      excerpt: 'Illustrative post text. X is the hardest source to automate and may stay a curated list.',
      takeaway: 'Worth reading in full rather than summarized.' }
  ];
}

export function weather(location) {
  return {
    location: location || 'Your city',
    now: { temp: 38, feelsLike: 33, condition: 'Partly cloudy', icon: 'partly' },
    today: {
      high: 47, low: 31, precipChance: 10,
      sunrise: '6:52a', sunset: '4:38p',
      summary: 'Cold start, mild by mid-afternoon. Wind out of the southwest. No rain until Tuesday.'
    },
    days: [
      { date: '2026-12-28', high: 51, low: 36, condition: 'Cloudy',       icon: 'cloudy', precipChance: 20 },
      { date: '2026-12-29', high: 44, low: 38, condition: 'Rain',         icon: 'rain',   precipChance: 80 },
      { date: '2026-12-30', high: 39, low: 27, condition: 'Clearing',     icon: 'clear',  precipChance: 10 },
      { date: '2026-12-31', high: 42, low: 26, condition: 'Sunny',        icon: 'clear',  precipChance: 0 },
      { date: '2027-01-01', high: 36, low: 24, condition: 'Snow showers', icon: 'snow',   precipChance: 60 }
    ]
  };
}

export function challenge() {
  return {
    steelman: {
      consensus: 'The Fed will cut two or three times in 2027 and the long end follows it down.',
      claim: 'The long end does not follow.',
      theOtherSide: 'Cuts at the front end can steepen the curve rather than shift it down, if the market prices the cuts as inflationary or as fiscal accommodation. In 2024 the Fed cut 100bp and the 10-year rose about 100bp. If that happens again, every long-duration asset you own gets hurt by the thing most people expect to help it.',
      question: 'If the Fed cut three times next year and the 10-year went to 5.25%, which of your positions breaks first, and would you have a plan ready or be improvising?'
    },
    twoTakes: {
      subject: 'Tax-loss harvesting before December 31',
      sideA: { label: 'For', text: 'Realizing losses now offsets gains dollar-for-dollar and up to $3,000 of ordinary income. The position can be re-entered after 31 days, or replaced with a correlated fund immediately.', source: 'Sample' },
      sideB: { label: 'Against', text: 'You are converting a high-basis position into a low-basis one. The deferred tax is a loan from the government that comes due at an unknown future rate, and you pay it with a frozen cost basis.', source: 'Sample' }
    },
    learn: {
      term: 'Duration',
      definition: 'The approximate percentage a bond or bond fund moves for a 1% move in interest rates, in the opposite direction.',
      why: 'It is the single number that explains why TLT and your REIT move together, and why both move against the 10-year.',
      example: 'TLT has duration near 16. If the 10-year yield rises 1%, expect roughly a 16% price decline before coupons.'
    },
    number: {
      value: '3.9M',
      label: 'Existing-home sales, annualized',
      context: 'Near the lowest since 1995, with a population about 25% larger. The market is not cheap or expensive. It is closed.'
    }
  };
}
