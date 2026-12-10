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

const key = (word) => `fd:w:${word}`;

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

export async function cached(word) {
  if (mem.has(word)) return mem.get(word);
  if (!disk) return null;
  const row = (await get(key(word)))[key(word)];
  if (!row || Date.now() - row.t > TTL) return null;
  keepInMemory(word, row.v);
  return row.v;
}

export function remember(word, value) {
  keepInMemory(word, value);
  if (!disk) return;
  void write(word, value);
}

function keepInMemory(word, value) {
  if (mem.size >= MEM) mem.delete(mem.keys().next().value);
  mem.set(word, value);
}

// The index is the eviction order, oldest first. A word looked up again moves
// to the end, so the words actually in use are the ones that survive.
async function write(word, value) {
  const index = ((await get(INDEX))[INDEX] || []).filter((w) => w !== word);
  index.push(word);
  const stale = index.splice(0, Math.max(0, index.length - CAP));
  await set({ [key(word)]: { t: Date.now(), v: value }, [INDEX]: index });
  if (stale.length) {
    try { disk.remove(stale.map(key), () => { void chrome.runtime.lastError; }); } catch { /* full disk */ }
  }
}
