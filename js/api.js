const ASTERANK_ORIGIN = "https://www.asterank.com";
const BELT_URL = new URL("../data/belt.json", import.meta.url);

let backendAvailable = null;
let staticBelt = null;

function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(/[^\d.eE+-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function padDes(value) {
  const raw = String(value || "").trim();
  if (/^\d+$/.test(raw)) return raw.padStart(5, "0");
  return raw;
}

function mpcEpochToJd(epoch) {
  if (!epoch || String(epoch).length < 5) return 2458600.5;
  const text = String(epoch).trim();
  const centuryMap = { I: 1800, J: 1900, K: 2000 };
  const century = centuryMap[text[0]];
  if (!century) return 2458600.5;
  const year = century + Number(text.slice(1, 3));
  const month = parseInt(text[3], 36);
  const day = parseInt(text[4], 36);
  if (!year || !month || !day) return 2458600.5;
  const utc = Date.UTC(year, month - 1, day);
  return utc / 86400000 + 2440587.5;
}

function classifyOrbit(a, e) {
  const q = a * (1 - e);
  if (q < 1.3) return "NEO";
  if (a >= 2.0 && a <= 3.5) return "Main Belt";
  if (a > 1.3 && a < 2.0) return "Mars-crosser";
  return "Other";
}

function normalizeMpc(row) {
  const a = toNumber(row.a);
  const e = toNumber(row.e);
  const i = toNumber(row.i);
  const om = toNumber(row.om);
  const w = toNumber(row.w);
  const M = toNumber(row.M);
  if ([a, e, i, om, w, M].some((v) => v === null)) return null;
  const n = toNumber(row.d) || 0.9856076686 / Math.pow(a, 1.5);
  const H = toNumber(row.H);
  const readable = String(row.readable_des || row.des || "").trim();
  const nameMatch = readable.match(/^\(([^)]+)\)\s*(.*)$/);
  return {
    des: String(row.des || "").trim(),
    readable_des: readable,
    number: nameMatch ? nameMatch[1].trim() : String(row.des || "").trim(),
    name: nameMatch && nameMatch[2] ? nameMatch[2].trim() : readable,
    a,
    e,
    i,
    om,
    w,
    M,
    n,
    H,
    epoch: row.epoch || "",
    epochJd: mpcEpochToJd(row.epoch),
    q: a * (1 - e),
    orbitClass: classifyOrbit(a, e),
  };
}

function searchTokens(raw) {
  return String(raw || "")
    .trim()
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ");
}

async function fetchJson(url, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function mpcQuery(query, limit) {
  const url = `${ASTERANK_ORIGIN}/api/mpc?query=${encodeURIComponent(JSON.stringify(query))}&limit=${limit}`;
  const data = await fetchJson(url);
  if (!Array.isArray(data)) throw new Error("MPC API returned an unexpected response");
  return data;
}

async function asterankQuery(query, limit) {
  const url = `${ASTERANK_ORIGIN}/api/asterank?query=${encodeURIComponent(JSON.stringify(query))}&limit=${limit}`;
  const data = await fetchJson(url);
  if (!Array.isArray(data)) throw new Error("Asterank API returned an unexpected response");
  return data;
}

function mergeAsteroids(lists) {
  const map = new Map();
  for (const list of lists) {
    for (const row of list) {
      const item = row && row.orbitClass && row.epochJd ? row : normalizeMpc(row);
      if (!item) continue;
      const key = item.des || item.readable_des;
      if (!map.has(key)) map.set(key, item);
    }
  }
  return [...map.values()];
}

export async function hasBackend() {
  if (backendAvailable !== null) return backendAvailable;
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    backendAvailable = response.ok;
  } catch {
    backendAvailable = false;
  }
  return backendAvailable;
}

export async function loadBelt() {
  if (await hasBackend()) {
    const response = await fetch("/api/belt");
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Belt data could not be loaded");
    return payload;
  }
  if (!staticBelt) {
    const response = await fetch(BELT_URL);
    if (!response.ok) throw new Error("Belt data could not be loaded");
    staticBelt = await response.json();
  }
  return staticBelt;
}

export async function searchAsteroids(query) {
  const q = searchTokens(query);
  if (!q) return [];
  if (await hasBackend()) {
    const payload = await fetchJson(`/api/search?q=${encodeURIComponent(q)}`);
    return Array.isArray(payload.results) ? payload.results : [];
  }

  const belt = await loadBelt();
  const local = [];
  const needle = q.toLowerCase();
  for (const item of belt.asteroids || []) {
    const hay = `${item.readable_des} ${item.name} ${item.number} ${item.des}`.toLowerCase();
    if (hay.includes(needle)) local.push(item);
    if (local.length >= 12) break;
  }

  const remote = [];
  try {
    if (/^\d+$/.test(q)) {
      remote.push(...(await mpcQuery({ des: padDes(q) }, 3)));
      remote.push(...(await asterankQuery({ pdes: Number(q) }, 1).catch(() => [])));
    } else {
      const titled = q.replace(/\b\w/g, (ch) => ch.toUpperCase());
      remote.push(...(await mpcQuery({ readable_des: { $regex: q, $options: "i" } }, 8).catch(() => [])));
      remote.push(...(await asterankQuery({ name: titled }, 3).catch(() => [])));
    }
  } catch {
    // keep local matches if the remote catalog is unavailable
  }

  const merged = mergeAsteroids([remote.filter((row) => row && row.a !== undefined)]);
  const byKey = new Map();
  for (const item of [...local, ...merged]) {
    byKey.set(item.des || item.readable_des, item);
  }
  return [...byKey.values()]
    .sort((a, b) => {
      const score = (item) => {
        const name = String(item.name || "").toLowerCase();
        const number = String(item.number || "").toLowerCase();
        if (name === needle || number === needle) return 0;
        if (name.startsWith(needle)) return 1;
        return 2;
      };
      return score(a) - score(b);
    })
    .slice(0, 12);
}

function asterankLookupQueries(asteroid) {
  const queries = [];
  if (asteroid.number && /^\d+$/.test(String(asteroid.number))) {
    queries.push({ pdes: Number(asteroid.number) });
  }
  if (asteroid.name && !/^\d+$/.test(asteroid.name) && !/^\d{4}\s/.test(asteroid.name)) {
    queries.push({ name: asteroid.name });
  }
  if (asteroid.readable_des) {
    queries.push({ full_name: asteroid.readable_des.replace(/[()]/g, "").trim() });
  }
  return queries;
}

export async function lookupAsterank(item) {
  const params = new URLSearchParams({
    number: item.number || "",
    name: item.name || "",
    readable_des: item.readable_des || "",
  });
  if (await hasBackend()) {
    const payload = await fetchJson(`/api/asterank?${params}`);
    return payload.result || null;
  }
  for (const query of asterankLookupQueries(item)) {
    const rows = await asterankQuery(query, 1);
    if (rows.length) return rows[0];
  }
  return null;
}

function skymorphTargets(item) {
  const names = [];
  const push = (value) => {
    const text = String(value || "").trim();
    if (text && !names.includes(text)) names.push(text);
  };
  push(item.number);
  push(item.name);
  if (item.readable_des) {
    push(item.readable_des.replace(/[()]/g, "").trim());
    push(item.readable_des);
  }
  if (item.number && item.name) push(`${item.number} ${item.name}`);
  return names.slice(0, 4);
}

export async function searchSkymorph(item) {
  const params = new URLSearchParams({
    name: item.name || "",
    number: item.number || "",
    readable_des: item.readable_des || "",
  });
  if (await hasBackend()) {
    return fetchJson(`/api/skymorph/search?${params}`, 40000);
  }

  const targets = skymorphTargets(item);
  let anyOk = false;
  for (const target of targets) {
    try {
      const payload = await fetchJson(`${ASTERANK_ORIGIN}/api/skymorph/search?target=${encodeURIComponent(target)}`, 8000);
      anyOk = true;
      const results = payload && Array.isArray(payload.results) ? payload.results : [];
      if (results.length) return { ok: true, target, results };
    } catch {
      // try the next target name
    }
  }
  return { ok: anyOk, target: targets[0] || "", results: [], unreachable: targets.length > 0 && !anyOk };
}

export async function skyImageUrls(key) {
  const encoded = encodeURIComponent(key);
  if (await hasBackend()) {
    return [`/api/skymorph/image?key=${encoded}`, `/api/skymorph/fast_image?key=${encoded}`];
  }
  return [
    `${ASTERANK_ORIGIN}/api/skymorph/image?key=${encoded}`,
    `${ASTERANK_ORIGIN}/api/skymorph/fast_image?key=${encoded}`,
  ];
}
