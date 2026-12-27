// Everything the reader changes — what's been read, what's saved, notes on a
// ticker, the brief/deep setting — lives in this browser only. No account, no
// server. If localStorage is unavailable (private windows, some embeds) the
// page still works; it just forgets.

const KEY = 'sightline.v1';

const EMPTY = { read: {}, saved: {}, notes: {}, mode: null, theme: null, topics: null };

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...JSON.parse(raw) } : { ...EMPTY };
  } catch {
    return { ...EMPTY };
  }
}

let state = load();

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* Out of quota or storage blocked. Keep going in memory. */
  }
}

export const store = {
  get: (key) => state[key],

  isRead:  (id) => Boolean(state.read[id]),
  isSaved: (id) => Boolean(state.saved[id]),

  toggleRead(id) {
    if (state.read[id]) delete state.read[id];
    else state.read[id] = Date.now();
    persist();
    return Boolean(state.read[id]);
  },

  toggleSaved(id, payload) {
    if (state.saved[id]) delete state.saved[id];
    else state.saved[id] = { ...payload, savedAt: Date.now() };
    persist();
    return Boolean(state.saved[id]);
  },

  savedItems() {
    return Object.entries(state.saved)
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => b.savedAt - a.savedAt);
  },

  note:    (symbol) => state.notes[symbol] || '',
  setNote(symbol, text) {
    if (text.trim()) state.notes[symbol] = text;
    else delete state.notes[symbol];
    persist();
  },

  set(key, value) { state[key] = value; persist(); }
};
