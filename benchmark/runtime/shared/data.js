// Data and operation scripts shared by every framework's app, so each one does the
// same work on the same input. Deterministic: a seeded generator, no Math.random.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ADJECTIVES = ["pretty", "large", "big", "small", "tall", "short", "long", "handsome", "plain", "quaint", "clean", "elegant", "easy", "angry", "crazy", "helpful", "mushy", "odd", "unsightly", "adorable", "important", "inexpensive", "cheap", "expensive", "fancy"];
const COLOURS = ["red", "yellow", "blue", "green", "pink", "brown", "purple", "brown", "white", "black", "orange"];
const NOUNS = ["table", "chair", "house", "bbq", "desk", "car", "pony", "cookie", "sandwich", "burger", "pizza", "mouse", "keyboard"];

/** The rows fixture: labels come from one seeded stream, in the order operations ask for them. */
export function rowSource(seed = 1) {
  const next = rng(seed);
  let nextId = 1;
  const pick = (list) => list[Math.floor(next() * list.length)];
  return {
    make(count) {
      const out = [];
      for (let i = 0; i < count; i++) {
        out.push({ id: nextId++, label: `${pick(ADJECTIVES)} ${pick(COLOURS)} ${pick(NOUNS)}` });
      }
      return out;
    },
  };
}

/** The todo fixture's starting list and the text of the Nth added item. */
export function initialTodos(count) {
  return Array.from({ length: count }, (_, i) => ({ id: i + 1, text: `Task number ${i + 1}`, done: i % 3 === 0 }));
}
export const todoText = (n) => `Added task ${n}`;

/** The dashboard fixture. */
export const STAT_LABELS = ["Requests", "Errors", "Latency p50", "Latency p95", "CPU", "Memory", "Disk", "Network in", "Network out", "Queue depth", "Open sockets", "Cache hits"];
export const STATUSES = ["ok", "warn", "down"];

export function initialDashboard() {
  const next = rng(7);
  const stats = STAT_LABELS.map((label, i) => ({ label, value: Math.round(next() * 1000) + i }));
  const rows = Array.from({ length: 200 }, (_, i) => ({
    id: i + 1,
    name: `service-${String(i + 1).padStart(3, "0")}`,
    status: STATUSES[Math.floor(next() * 3)],
    value: Math.round(next() * 10000) / 10,
    change: 0,
  }));
  return { stats, rows };
}

/** One dashboard tick: which rows change, by how much, and which stats move. Same for every framework. */
export function dashboardTick(step) {
  const next = rng(1000 + step);
  const rows = [];
  for (let i = 0; i < 30; i++) {
    rows.push({
      index: Math.floor(next() * 200),
      delta: Math.round((next() - 0.5) * 200) / 10,
      status: next() < 0.1 ? STATUSES[Math.floor(next() * 3)] : null,
    });
  }
  const stats = [];
  for (let i = 0; i < 4; i++) stats.push({ index: Math.floor(next() * STAT_LABELS.length), delta: Math.round((next() - 0.5) * 20) });
  return { rows, stats };
}

export const formatValue = (n) => n.toFixed(1);
export const formatChange = (n) => (n > 0 ? `+${n.toFixed(1)}` : n.toFixed(1));

/** Rows shown on the dashboard: filtered by status, optionally sorted by value, high to low. */
export function visibleRows(rows, filter, sorted) {
  const list = rows.filter((row) => filter === "all" || row.status === filter);
  return sorted ? list.slice().sort((a, b) => b.value - a.value || a.id - b.id) : list;
}
export const round1 = (n) => Math.round(n * 10) / 10;
