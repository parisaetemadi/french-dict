// Two-layer cache for finished entries.
// - a service worker is shut down after ~30s idle, so an in-memory cache is
//   almost always cold: entries are also kept in chrome.storage.local, where a
//   word looked up yesterday comes back in a millisecond
// - oldest-first eviction keeps the store to CAP words; a full disk trims and
//   moves on rather than failing a lookup
// - outside the extension (the test harness) there is no storage and the
//   memory layer is all there is
const MEM = 60;
const CAP = 400;
const TTL = 30 * 24 * 3600 * 1000;
const INDEX = 'fd:index';

const mem = new Map();
const disk = globalThis.chrome?.storage?.local ?? null;

// 'w' holds a finished entry, 'x' the sentences that go with it.
const key = (word, ns) => `fd:${ns}:${word}`;

const get = (k) => new Promise((res) => {
  try {
    disk.get(k, (v) => { void chrome.runtime.lastError; res(v || {}); });
  } catch { res({}); }
});

const set = (obj) => new Promise((res) => {
  try {
    disk.set(obj, () => { void chrome.runtime.lastError; res(); });
  } catch { res(); }
});

export async function cached(word, ns = 'w') {
  const k = key(word, ns);
  if (mem.has(k)) return mem.get(k);
  if (!disk) return null;
  const row = (await get(k))[k];
  if (!row || Date.now() - row.t > TTL) return null;
  keepInMemory(k, row.v);
  return row.v;
}

export function remember(word, value, ns = 'w') {
  keepInMemory(key(word, ns), value);
  if (!disk) return;
  void write(key(word, ns), value);
}

function keepInMemory(k, value) {
  if (mem.size >= MEM) mem.delete(mem.keys().next().value);
  mem.set(k, value);
}

// The index is the eviction order, oldest first. A word looked up again moves
// to the end, so the words actually in use are the ones that survive.
async function write(k, value) {
  const index = ((await get(INDEX))[INDEX] || []).filter((w) => w !== k);
  index.push(k);
  const stale = index.splice(0, Math.max(0, index.length - CAP));
  await set({ [k]: { t: Date.now(), v: value }, [INDEX]: index });
  if (stale.length) {
    try { disk.remove(stale, () => { void chrome.runtime.lastError; }); } catch { /* full disk */ }
  }
}

// The user's own options, read from the same place the card writes them.
export async function settings() {
  if (!disk) return {};
  return (await get('settings')).settings || {};
}
