"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 8787;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const CACHE_DIR = path.join(ROOT, "cache");
const IMAGE_DIR = path.join(CACHE_DIR, "images");
const BELT_CACHE = path.join(CACHE_DIR, "belt.json");
const ASTERANK_ORIGIN = "https://www.asterank.com";
const BELT_TTL_MS = 12 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 90000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

const FAMOUS = [
  { des: "00001", name: "Ceres" },
  { des: "00002", name: "Pallas" },
  { des: "00003", name: "Juno" },
  { des: "00004", name: "Vesta" },
  { des: "00010", name: "Hygiea" },
  { des: "00016", name: "Psyche" },
  { des: "00433", name: "Eros" },
  { des: "04179", name: "Toutatis" },
  { des: "025143", name: "Itokawa" },
  { des: "101955", name: "Bennu" },
  { des: "162173", name: "Ryugu" },
  { des: "99942", name: "Apophis" },
];

fs.mkdirSync(IMAGE_DIR, { recursive: true });

let beltMemory = null;
let beltPromise = null;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fetchRemote(url, { binary = false, timeout = REQUEST_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const lib = parsed.protocol === "http:" ? http : https;
    const req = lib.get(
      url,
      {
        headers: {
          "User-Agent": "AsteroidBelt/1.0 (educational local proxy)",
          Accept: binary ? "*/*" : "application/json,text/plain,*/*",
        },
      },
      (incoming) => {
        const chunks = [];
        incoming.on("data", (chunk) => chunks.push(chunk));
        incoming.on("end", () => {
          const buffer = Buffer.concat(chunks);
          resolve({
            status: incoming.statusCode || 0,
            headers: incoming.headers,
            buffer,
            text: binary ? "" : buffer.toString("utf8"),
          });
        });
      }
    );
    req.setTimeout(timeout, () => {
      req.destroy(new Error("Remote request timed out"));
    });
    req.on("error", reject);
  });
}

async function fetchRemoteRetry(url, options = {}, attempts = 3) {
  let lastError = null;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const result = await fetchRemote(url, options);
      if (result.status >= 500 && i < attempts - 1) {
        await sleep(700 * (i + 1));
        continue;
      }
      return result;
    } catch (error) {
      lastError = error;
      if (i < attempts - 1) await sleep(700 * (i + 1));
    }
  }
  throw lastError || new Error("Remote request failed");
}

function parseJsonSafe(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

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

function englishOrbitClass(value) {
  if (value === "Ana Kuşak") return "Main Belt";
  if (value === "Mars-kesen") return "Mars-crosser";
  if (value === "Diğer") return "Other";
  return value;
}

function englishBeltDataset(dataset) {
  if (!dataset || !Array.isArray(dataset.asteroids)) return dataset;
  for (const item of dataset.asteroids) {
    item.orbitClass = englishOrbitClass(item.orbitClass);
  }
  return dataset;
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

async function mpcQuery(query, limit) {
  const url = `${ASTERANK_ORIGIN}/api/mpc?query=${encodeURIComponent(JSON.stringify(query))}&limit=${limit}`;
  const result = await fetchRemoteRetry(url);
  if (result.status !== 200) {
    throw new Error(`MPC API ${result.status}`);
  }
  const data = parseJsonSafe(result.text);
  if (!Array.isArray(data)) throw new Error("MPC API returned an unexpected response");
  return data;
}

async function asterankQuery(query, limit) {
  const url = `${ASTERANK_ORIGIN}/api/asterank?query=${encodeURIComponent(JSON.stringify(query))}&limit=${limit}`;
  const result = await fetchRemoteRetry(url);
  if (result.status !== 200) {
    throw new Error(`Asterank API ${result.status}`);
  }
  const data = parseJsonSafe(result.text);
  if (!Array.isArray(data)) throw new Error("Asterank API returned an unexpected response");
  return data;
}

function mergeAsteroids(lists) {
  const map = new Map();
  for (const list of lists) {
    for (const row of list) {
      const item = normalizeMpc(row);
      if (!item) continue;
      const key = item.des || item.readable_des;
      if (!map.has(key)) map.set(key, item);
    }
  }
  return [...map.values()];
}

async function buildBeltDataset() {
  const [mainBelt, inner, mid, ...famousRows] = await Promise.all([
    mpcQuery({ a: { $gte: 2.0, $lte: 3.5 }, H: { $lt: 13.4 } }, 3400),
    mpcQuery({ a: { $lt: 1.3 } }, 900),
    mpcQuery({ a: { $gte: 1.3, $lt: 2.05 } }, 1400),
    ...FAMOUS.map((item) =>
      mpcQuery({ des: item.des }, 1)
        .then((rows) => (rows.length ? rows : mpcQuery({ readable_des: { $regex: item.name } }, 1)))
        .catch(() => mpcQuery({ readable_des: { $regex: item.name } }, 1).catch(() => []))
    ),
  ]);

  const neoMid = mid.filter((row) => {
    const a = toNumber(row.a);
    const e = toNumber(row.e);
    return a !== null && e !== null && a * (1 - e) < 1.3;
  });

  let asteroids = mergeAsteroids([famousRows.flat(), inner, neoMid, mainBelt]);
  const neo = asteroids.filter((item) => item.orbitClass === "NEO");
  const mba = asteroids.filter((item) => item.orbitClass !== "NEO");
  mba.sort((a, b) => (a.H ?? 99) - (b.H ?? 99));
  neo.sort((a, b) => (a.H ?? 99) - (b.H ?? 99));

  const selected = [];
  const seen = new Set();
  const push = (item) => {
    const key = item.des || item.readable_des;
    if (seen.has(key)) return;
    seen.add(key);
    selected.push(item);
  };

  for (const item of asteroids) {
    if (FAMOUS.some((f) => f.des === item.des || f.name === item.name)) push(item);
  }
  for (const item of neo.slice(0, 1100)) push(item);
  for (const item of mba) {
    if (selected.length >= 4600) break;
    push(item);
  }

  selected.sort((a, b) => (a.H ?? 99) - (b.H ?? 99));
  return {
    generatedAt: new Date().toISOString(),
    source: "MPC / Asterank",
    count: selected.length,
    neoCount: selected.filter((item) => item.orbitClass === "NEO").length,
    mbaCount: selected.filter((item) => item.orbitClass === "Main Belt").length,
    asteroids: selected,
  };
}

function readBeltCache() {
  if (!fs.existsSync(BELT_CACHE)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(BELT_CACHE, "utf8"));
    if (!parsed || !Array.isArray(parsed.asteroids) || parsed.asteroids.length < 1000) return null;
    return englishBeltDataset(parsed);
  } catch {
    return null;
  }
}

async function getBeltDataset({ force = false } = {}) {
  if (!force && beltMemory) return beltMemory;
  const cached = !force ? readBeltCache() : null;
  if (cached) {
    const age = Date.now() - Date.parse(cached.generatedAt || 0);
    beltMemory = cached;
    if (Number.isFinite(age) && age < BELT_TTL_MS) return cached;
  }
  if (!beltPromise) {
    beltPromise = buildBeltDataset()
      .then((dataset) => {
        fs.writeFileSync(BELT_CACHE, JSON.stringify(dataset));
        beltMemory = dataset;
        return dataset;
      })
      .finally(() => {
        beltPromise = null;
      });
  }
  if (cached) {
    beltPromise.catch((error) => {
      console.error("Belt cache could not be refreshed:", error.message);
    });
    return cached;
  }
  return beltPromise;
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendText(res, 403, "Forbidden");
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      sendText(res, 404, "Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(data);
  });
}

async function proxyJson(res, remoteUrl) {
  try {
    const result = await fetchRemoteRetry(remoteUrl);
    const payload = parseJsonSafe(result.text);
    if (payload === null) {
      sendJson(res, 502, { error: "Remote API did not return JSON", status: result.status });
      return;
    }
    sendJson(res, result.status >= 400 ? result.status : 200, payload);
  } catch (error) {
    sendJson(res, 502, { error: error.message });
  }
}

function searchTokens(raw) {
  return String(raw || "")
    .trim()
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ");
}

async function searchAsteroids(query) {
  const q = searchTokens(query);
  if (!q) return [];
  const belt = beltMemory || readBeltCache();
  const local = [];
  if (belt) {
    const needle = q.toLowerCase();
    for (const item of belt.asteroids) {
      const hay = `${item.readable_des} ${item.name} ${item.number} ${item.des}`.toLowerCase();
      if (hay.includes(needle)) local.push(item);
      if (local.length >= 12) break;
    }
  }

  const remote = [];
  if (/^\d+$/.test(q)) {
    remote.push(...(await mpcQuery({ des: padDes(q) }, 3)));
    remote.push(...(await asterankQuery({ pdes: Number(q) }, 1).catch(() => [])));
  } else {
    const titled = q.replace(/\b\w/g, (ch) => ch.toUpperCase());
    remote.push(...(await mpcQuery({ readable_des: { $regex: q, $options: "i" } }, 8).catch(() => [])));
    remote.push(...(await asterankQuery({ name: titled }, 3).catch(() => [])));
  }

  const merged = mergeAsteroids([remote.filter((row) => row && row.a !== undefined)]);
  const byKey = new Map();
  for (const item of [...local, ...merged]) {
    byKey.set(item.des || item.readable_des, item);
  }
  const needle = q.toLowerCase();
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

async function lookupAsterank(params) {
  const stub = {
    number: params.get("number") || "",
    name: params.get("name") || "",
    readable_des: params.get("readable_des") || "",
  };
  for (const query of asterankLookupQueries(stub)) {
    const rows = await asterankQuery(query, 1);
    if (rows.length) return rows[0];
  }
  return null;
}

function skymorphTargets(params) {
  const names = [];
  const push = (value) => {
    const text = String(value || "").trim();
    if (text && !names.includes(text)) names.push(text);
  };
  push(params.get("number"));
  push(params.get("name"));
  push(params.get("target"));
  const readable = params.get("readable_des");
  if (readable) {
    push(readable.replace(/[()]/g, "").trim());
    push(readable);
  }
  if (params.get("number") && params.get("name")) {
    push(`${params.get("number")} ${params.get("name")}`);
  }
  return names.slice(0, 4);
}

async function searchOneSkymorphTarget(target) {
  const url = `${ASTERANK_ORIGIN}/api/skymorph/search?target=${encodeURIComponent(target)}`;
  const result = await fetchRemote(url, { timeout: 8000 });
  const payload = result.status === 200 ? parseJsonSafe(result.text) : null;
  const results = payload && Array.isArray(payload.results) ? payload.results : [];
  return { target, status: result.status, results };
}

async function searchSkymorph(params) {
  const targets = skymorphTargets(params);
  const attempts = [];
  for (const target of targets) {
    try {
      const attempt = await searchOneSkymorphTarget(target);
      attempts.push(attempt);
      if (attempt.results.length) {
        return { ok: true, target, results: attempt.results, attempts };
      }
    } catch (error) {
      attempts.push({ target, error: error.message, results: [] });
    }
  }
  const anyOk = attempts.some((item) => item.status === 200);
  const hardFail = attempts.length > 0 && !anyOk;
  return { ok: anyOk, target: targets[0] || "", results: [], attempts, unreachable: hardFail };
}

function imageCachePath(key) {
  const hash = Buffer.from(key).toString("base64url").slice(0, 80);
  return path.join(IMAGE_DIR, `${hash}.img`);
}

function isImageBuffer(buffer, contentType) {
  if (!buffer || buffer.length < 100) return false;
  return (
    /image\//i.test(contentType || "") ||
    buffer[0] === 0x47 ||
    buffer[0] === 0xff ||
    buffer[0] === 0x89
  );
}

async function fetchSkymorphImage(key) {
  const cached = imageCachePath(key);
  if (fs.existsSync(cached)) {
    return { buffer: fs.readFileSync(cached), contentType: "image/gif", source: "cache" };
  }
  const encoded = encodeURIComponent(key);
  const attempts = [
    { url: `${ASTERANK_ORIGIN}/api/skymorph/fast_image?key=${encoded}`, timeout: 12000, tries: 1, source: "fast_image" },
    { url: `${ASTERANK_ORIGIN}/api/skymorph/image?key=${encoded}`, timeout: 28000, tries: 2, source: "image" },
  ];
  let lastStatus = 0;
  for (const attempt of attempts) {
    for (let i = 0; i < attempt.tries; i += 1) {
      try {
        const result = await fetchRemote(attempt.url, { binary: true, timeout: attempt.timeout });
        lastStatus = result.status;
        const type = String(result.headers["content-type"] || "");
        if (result.status === 200 && isImageBuffer(result.buffer, type)) {
          fs.writeFileSync(cached, result.buffer);
          return {
            buffer: result.buffer,
            contentType: /image\//i.test(type) ? type : "image/gif",
            source: attempt.source,
          };
        }
      } catch (error) {
        lastStatus = 502;
      }
      if (i < attempt.tries - 1) await sleep(800 * (i + 1));
    }
  }
  const error = new Error("Skymorph image could not be retrieved");
  error.status = lastStatus || 502;
  throw error;
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;

  if (pathname === "/api/health") {
    sendJson(res, 200, { ok: true, beltCached: Boolean(beltMemory || readBeltCache()) });
    return;
  }

  if (pathname === "/api/belt") {
    try {
      const dataset = await getBeltDataset();
      sendJson(res, 200, dataset);
    } catch (error) {
      sendJson(res, 502, { error: `Belt data could not be loaded: ${error.message}` });
    }
    return;
  }

  if (pathname === "/api/search") {
    try {
      const results = await searchAsteroids(searchParams.get("q") || "");
      sendJson(res, 200, { results });
    } catch (error) {
      sendJson(res, 502, { error: error.message });
    }
    return;
  }

  if (pathname === "/api/mpc") {
    const query = searchParams.get("query") || "{}";
    const limit = Math.min(Number(searchParams.get("limit") || 20), 50);
    await proxyJson(res, `${ASTERANK_ORIGIN}/api/mpc?query=${encodeURIComponent(query)}&limit=${limit}`);
    return;
  }

  if (pathname === "/api/asterank") {
    if (searchParams.get("query")) {
      const query = searchParams.get("query");
      const limit = Math.min(Number(searchParams.get("limit") || 5), 20);
      await proxyJson(res, `${ASTERANK_ORIGIN}/api/asterank?query=${encodeURIComponent(query)}&limit=${limit}`);
      return;
    }
    try {
      const row = await lookupAsterank(searchParams);
      sendJson(res, 200, { result: row });
    } catch (error) {
      sendJson(res, 502, { error: error.message });
    }
    return;
  }

  if (pathname === "/api/skymorph/search") {
    try {
      const payload = await searchSkymorph(searchParams);
      sendJson(res, 200, payload);
    } catch (error) {
      sendJson(res, 502, { error: error.message, results: [] });
    }
    return;
  }

  if (pathname === "/api/skymorph/fast_image" || pathname === "/api/skymorph/image") {
    const key = searchParams.get("key");
    if (!key) {
      sendJson(res, 400, { error: "key is required" });
      return;
    }
    try {
      const image = await fetchSkymorphImage(key);
      res.writeHead(200, {
        "Content-Type": image.contentType,
        "Cache-Control": "public, max-age=86400",
        "X-Skymorph-Source": image.source,
      });
      res.end(image.buffer);
    } catch (error) {
      sendJson(res, error.status || 502, { error: error.message });
    }
    return;
  }

  sendJson(res, 404, { error: "Unknown API path" });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    serveStatic(req, res, decodeURIComponent(url.pathname));
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
});

server.listen(PORT, () => {
  console.log(`Asteroid Belt: http://localhost:${PORT}`);
  getBeltDataset()
    .then((dataset) => {
      console.log(`Belt ready: ${dataset.count} asteroids (${dataset.neoCount} NEO, ${dataset.mbaCount} main belt)`);
    })
    .catch((error) => {
      console.error("Initial belt cache could not be created:", error.message);
    });
});
