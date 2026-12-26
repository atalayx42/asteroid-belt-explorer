import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  AU,
  estimateDeltaV,
  estimateDiameterKm,
  formatJd,
  julianDate,
  keplerPosition,
  orbitPoints,
} from "./orbits.js";

const PLANETS = [
  { name: "Merkür", a: 0.387098, e: 0.20563, i: 7.005, om: 48.331, w: 29.124, M: 174.796, n: 4.092334, color: 0xb1b1b1, size: 0.55 },
  { name: "Venüs", a: 0.723332, e: 0.006772, i: 3.3946, om: 76.68, w: 54.884, M: 50.416, n: 1.60213, color: 0xe6c27a, size: 0.78 },
  { name: "Dünya", a: 1.000001, e: 0.016708, i: 0.00005, om: -11.26, w: 114.208, M: 357.517, n: 0.9856, color: 0x4f8cff, size: 0.84 },
  { name: "Mars", a: 1.523679, e: 0.0934, i: 1.85, om: 49.558, w: 286.502, M: 19.373, n: 0.52402, color: 0xd36b4a, size: 0.68 },
  { name: "Jüpiter", a: 5.2044, e: 0.0489, i: 1.303, om: 100.464, w: 273.867, M: 20.02, n: 0.083085, color: 0xd9b48a, size: 1.7 },
];

const canvas = document.getElementById("scene");
const loadingEl = document.getElementById("loading");
const toastEl = document.getElementById("toast");
const playBtn = document.getElementById("play-btn");
const speedSlider = document.getElementById("speed-slider");
const speedLabel = document.getElementById("speed-label");
const resetBtn = document.getElementById("reset-btn");
const simDateEl = document.getElementById("sim-date");
const bodyCountEl = document.getElementById("body-count");
const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const searchResults = document.getElementById("search-results");

const state = {
  asteroids: [],
  selected: null,
  selectedIndex: -1,
  playing: true,
  simJd: julianDate(),
  daysPerSecond: 18,
  lastFrame: performance.now(),
  asterank: null,
  skyFrames: [],
  skyIndex: 0,
  hoverIndex: -1,
  selectionToken: 0,
};

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x03050a, 1);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x03050a, 0.0018);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 4000);
const DEFAULT_CAMERA = new THREE.Vector3(0, 78, 148);
camera.position.copy(DEFAULT_CAMERA);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 8;
controls.maxDistance = 420;
controls.target.set(0, 0, 0);

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

const sun = createSun();
scene.add(sun);
scene.add(createStarfield());
scene.add(new THREE.AmbientLight(0x6b7c99, 0.35));
const sunLight = new THREE.PointLight(0xfff1c2, 2.4, 0, 1.4);
scene.add(sunLight);

const planetGroup = new THREE.Group();
const planetMeshes = [];
for (const planet of PLANETS) {
  const orbit = makeOrbitLine(planet, 0x3b4d68, 0.55);
  planetGroup.add(orbit);
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(planet.size, 24, 24),
    new THREE.MeshStandardMaterial({ color: planet.color, roughness: 0.7, metalness: 0.05 })
  );
  mesh.userData.planet = planet;
  planetMeshes.push(mesh);
  planetGroup.add(mesh);
  planetGroup.add(makeLabel(planet.name));
}
scene.add(planetGroup);

let asteroidMesh = null;
let pickMesh = null;
let selectedMarker = null;
let selectedOrbit = null;
const dummy = new THREE.Object3D();
const color = new THREE.Color();

function createSun() {
  const group = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(2.4, 32, 32),
    new THREE.MeshBasicMaterial({ color: 0xffe08a })
  );
  const glowCanvas = document.createElement("canvas");
  glowCanvas.width = 256;
  glowCanvas.height = 256;
  const ctx = glowCanvas.getContext("2d");
  const gradient = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
  gradient.addColorStop(0, "rgba(255, 236, 170, 0.95)");
  gradient.addColorStop(0.25, "rgba(255, 176, 64, 0.45)");
  gradient.addColorStop(1, "rgba(255, 140, 20, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(glowCanvas), transparent: true, depthWrite: false })
  );
  glow.scale.set(18, 18, 1);
  group.add(core, glow);
  return group;
}

function createStarfield() {
  const count = 1800;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const r = 700 + Math.random() * 900;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xc9d7ee, size: 1.3, sizeAttenuation: true }));
}

function makeLabel(text) {
  const canvasLabel = document.createElement("canvas");
  canvasLabel.width = 256;
  canvasLabel.height = 64;
  const ctx = canvasLabel.getContext("2d");
  ctx.font = "30px Segoe UI";
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(3,5,10,0.9)";
  ctx.strokeText(text, 8, 42);
  ctx.fillStyle = "rgba(232,238,248,0.96)";
  ctx.fillText(text, 8, 42);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvasLabel), transparent: true, depthWrite: false }));
  sprite.scale.set(11, 2.8, 1);
  sprite.userData.isLabel = true;
  sprite.userData.planetName = text;
  return sprite;
}

function makeOrbitLine(elements, colorHex, opacity) {
  const pts = orbitPoints({ ...elements, epochJd: 2451545.0 }, 180).map((p) => new THREE.Vector3(p.x, p.y, p.z));
  const geometry = new THREE.BufferGeometry().setFromPoints(pts);
  return new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity }));
}

function asteroidColor(item) {
  if (item.orbitClass === "NEO") return 0x67e8f9;
  if (item.orbitClass === "Mars-kesen") return 0xfbbf24;
  return 0xc4b5a0;
}

function asteroidScale(item) {
  const H = item.H ?? 14;
  return THREE.MathUtils.clamp(0.42 - (H - 4) * 0.018, 0.16, 0.48);
}

function buildAsteroidMeshes(asteroids) {
  if (asteroidMesh) {
    scene.remove(asteroidMesh);
    scene.remove(pickMesh);
    asteroidMesh.geometry.dispose();
    pickMesh.geometry.dispose();
  }
  const geometry = new THREE.SphereGeometry(1, 8, 8);
  const material = new THREE.MeshBasicMaterial({ vertexColors: false });
  asteroidMesh = new THREE.InstancedMesh(geometry, material, asteroids.length);
  asteroidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pickMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 6, 6),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    asteroids.length
  );
  pickMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  asteroids.forEach((item, index) => {
    color.setHex(asteroidColor(item));
    asteroidMesh.setColorAt(index, color);
  });
  if (asteroidMesh.instanceColor) asteroidMesh.instanceColor.needsUpdate = true;
  scene.add(asteroidMesh, pickMesh);
  updateAsteroidPositions();
}

function updateAsteroidPositions() {
  if (!asteroidMesh) return;
  state.asteroids.forEach((item, index) => {
    const pos = keplerPosition(item, state.simJd);
    item._pos = pos;
    const scale = asteroidScale(item);
    dummy.position.set(pos.x, pos.y, pos.z);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    asteroidMesh.setMatrixAt(index, dummy.matrix);
    dummy.scale.setScalar(Math.max(1.15, scale * 3.4));
    dummy.updateMatrix();
    pickMesh.setMatrixAt(index, dummy.matrix);
  });
  asteroidMesh.instanceMatrix.needsUpdate = true;
  pickMesh.instanceMatrix.needsUpdate = true;
  updatePlanets();
  updateSelectionVisuals();
}

function updatePlanets() {
  PLANETS.forEach((planet, index) => {
    const pos = keplerPosition({ ...planet, epochJd: 2451545.0 }, state.simJd);
    planetMeshes[index].position.set(pos.x, pos.y, pos.z);
    const label = planetGroup.children.find((child) => child.userData.planetName === planet.name);
    if (label) label.position.set(pos.x, pos.y + planet.size + 1.4, pos.z);
  });
}

function updateSelectionVisuals() {
  if (state.selectedIndex < 0 || !state.asteroids[state.selectedIndex]) return;
  const item = state.asteroids[state.selectedIndex];
  const pos = item._pos || keplerPosition(item, state.simJd);
  if (!selectedMarker) {
    selectedMarker = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xf5c16c, transparent: true, opacity: 0.9 })
    );
    scene.add(selectedMarker);
  }
  selectedMarker.position.set(pos.x, pos.y, pos.z);
  selectedMarker.scale.setScalar(asteroidScale(item) * 1.8);
}

function drawSelectedOrbit(item) {
  if (selectedOrbit) {
    scene.remove(selectedOrbit);
    selectedOrbit.geometry.dispose();
    selectedOrbit.material.dispose();
  }
  const pts = orbitPoints(item, 280).map((p) => new THREE.Vector3(p.x, p.y, p.z));
  selectedOrbit = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.95 })
  );
  scene.add(selectedOrbit);
}

function resize() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / Math.max(height, 1);
  camera.updateProjectionMatrix();
}

function speedFromSlider(value) {
  const t = Number(value) / 100;
  return Math.pow(10, t * 2.4) * 0.6;
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove("hidden");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toastEl.classList.add("hidden"), 2800);
}

function formatMoney(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "veri yok";
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} trilyon $`;
  if (abs >= 1e9) return `${(value / 1e9).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} milyar $`;
  if (abs >= 1e6) return `${(value / 1e6).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} milyon $`;
  if (abs >= 1e3) return `${(value / 1e3).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} bin $`;
  if (abs > 0 && abs < 1) return "≈ 0 $";
  return `${value.toLocaleString("tr-TR", { maximumFractionDigits: 0 })} $`;
}

function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) return "veri yok";
  const n = Number(value);
  if (n !== 0 && Math.abs(n) < 0.001) return n.toExponential(2);
  return n.toLocaleString("tr-TR", { maximumFractionDigits: digits });
}

function parseLooseNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(/[^\d.eE+-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function orbitClassLabel(item, asterank) {
  if (asterank?.pha === "Y") return "PHA";
  if (asterank?.neo === "Y") return "NEO";
  if (asterank?.class === "MBA") return "Ana Kuşak";
  return item.orbitClass || "Bilinmiyor";
}

function diameterLabel(item, asterank) {
  const measured = parseLooseNumber(asterank?.diameter);
  const estimated = parseLooseNumber(asterank?.est_diameter);
  if (measured) return `${formatNumber(measured, 2)} km`;
  if (estimated) return `~${formatNumber(estimated, 2)} km`;
  const fromH = estimateDiameterKm(item.H, parseLooseNumber(asterank?.albedo) || 0.15);
  return fromH ? `~${formatNumber(fromH, 2)} km (H)` : "çap yok";
}

function setPanelVisible(hasSelection) {
  document.getElementById("panel-empty").classList.toggle("hidden", hasSelection);
  document.getElementById("panel-body").classList.toggle("hidden", !hasSelection);
}

function renderAsterank(item, asterank) {
  const stats = document.getElementById("asterank-stats");
  const status = document.getElementById("asterank-status");
  document.getElementById("orbit-class").textContent = orbitClassLabel(item, asterank);
  document.getElementById("asteroid-name").textContent = asterank?.full_name || item.readable_des || item.name;
  document.getElementById("asteroid-number").textContent = `No: ${item.number || "—"}`;
  document.getElementById("asteroid-diameter").textContent = `Çap: ${diameterLabel(item, asterank)}`;
  document.getElementById("asteroid-spec").textContent = `Spektral tip: ${asterank?.spec || asterank?.spec_B || "bilinmiyor"}`;

  if (!asterank) {
    status.textContent = "Bu cisim için Asterank kaydı bulunamadı. Yörünge verisi MPC kaynağından gösteriliyor.";
    stats.innerHTML = "";
    updateMiningCalc();
    return;
  }

  status.textContent = "Asterank / JPL birleşik kayıtları";
  const rows = [
    ["Fiyat (price)", formatMoney(parseLooseNumber(asterank.price))],
    ["Kâr (profit)", formatMoney(parseLooseNumber(asterank.profit))],
    ["Delta-v (dv)", asterank.dv != null && asterank.dv !== "" ? `${formatNumber(asterank.dv, 3)} km/s` : "kayıt yok"],
    ["Yakınlık", formatNumber(asterank.closeness, 3)],
    ["Skor", formatNumber(asterank.score, 4)],
    ["Spektral tip", asterank.spec || "veri yok"],
    ["Çap", diameterLabel(item, asterank)],
    ["Sınıf", asterank.class || item.orbitClass],
  ];
  stats.innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  updateMiningCalc();
}

function updateMiningCalc() {
  const launch = Number(document.getElementById("launch-cost").value);
  const scale = Number(document.getElementById("mission-scale").value);
  document.getElementById("launch-cost-label").textContent = `${launch} milyon $`;
  document.getElementById("mission-scale-label").textContent = String(scale);

  const item = state.selected;
  if (!item) return;
  const asterank = state.asterank;
  const realDv = parseLooseNumber(asterank?.dv);
  const dv = realDv ?? estimateDeltaV(item);
  const price = parseLooseNumber(asterank?.price) || 0;
  const dvFactor = Math.pow(Math.max(dv, 3.2) / 5.8, 2.15);
  const missionCost = launch * 1e6 * (0.72 + scale / 90) * dvFactor;
  const extractableFraction = 0.000004 * scale;
  const potential = price * extractableFraction;
  const maxBar = Math.max(missionCost, potential, 1);

  document.getElementById("mission-cost").textContent = formatMoney(missionCost);
  document.getElementById("mission-return").textContent = price ? formatMoney(potential) : "Asterank fiyatı yok";
  document.getElementById("cost-bar").style.width = `${(missionCost / maxBar) * 100}%`;
  document.getElementById("return-bar").style.width = `${(potential / maxBar) * 100}%`;

  const feasibility = document.getElementById("feasibility");
  const dvNote = realDv ? `Asterank delta-v ${formatNumber(realDv, 3)} km/s` : `tahmini delta-v ${formatNumber(dv, 2)} km/s`;
  if (!price) {
    feasibility.className = "feasibility";
    feasibility.textContent = `${dvNote}. Karşılaştırma için Asterank fiyatı gerekli.`;
    return;
  }
  const ratio = potential / missionCost;
  if (ratio >= 1.15) {
    feasibility.className = "feasibility ok";
    feasibility.textContent = `${dvNote}. Model getirisi maliyeti ${formatNumber(ratio, 2)} kat aşıyor.`;
  } else {
    feasibility.className = "feasibility bad";
    feasibility.textContent = `${dvNote}. Bu ölçekte model maliyeti potansiyel getirinin üzerinde.`;
  }
}

async function loadSkymorph(item, token) {
  const status = document.getElementById("sky-status");
  const viewer = document.getElementById("sky-viewer");
  viewer.classList.add("hidden");
  status.textContent = "Skymorph / NEAT arşivi sorgulanıyor…";
  state.skyFrames = [];
  state.skyIndex = 0;
  const params = new URLSearchParams({
    name: item.name || "",
    number: item.number || "",
    readable_des: item.readable_des || "",
  });
  try {
    const response = await fetch(`/api/skymorph/search?${params}`);
    const payload = await response.json();
    if (token !== state.selectionToken) return;
    if (payload.unreachable) {
      status.textContent = "Skymorph arşivine şu anda ulaşılamadı. Görüntü uydurulmadı; biraz sonra yeniden deneyin.";
      return;
    }
    const frames = Array.isArray(payload.results) ? payload.results.filter((frame) => frame.key) : [];
    if (!frames.length) {
      status.textContent = "Bu asteroidin Skymorph / NEAT arşivinde teleskop karesi yok.";
      return;
    }
    state.skyFrames = frames;
    status.textContent = `${frames.length} gerçek NEAT karesi bulundu.`;
    viewer.classList.remove("hidden");
    showSkyFrame(0);
  } catch (error) {
    if (token !== state.selectionToken) return;
    status.textContent = "Skymorph sorgusu başarısız oldu. Sahte görsel gösterilmiyor.";
  }
}

function showSkyFrame(index) {
  if (!state.skyFrames.length) return;
  const token = state.selectionToken;
  state.skyIndex = (index + state.skyFrames.length) % state.skyFrames.length;
  const frame = state.skyFrames[state.skyIndex];
  const img = document.getElementById("sky-image");
  const status = document.getElementById("sky-status");
  status.textContent = `Kare ${state.skyIndex + 1}/${state.skyFrames.length} yükleniyor…`;
  img.onload = () => {
    if (token !== state.selectionToken) return;
    status.textContent = `${state.skyFrames.length} gerçek NEAT karesi bulundu.`;
  };
  img.onerror = () => {
    if (token !== state.selectionToken) return;
    status.textContent = "Bu karenin gerçek teleskop görüntüsü şu anda alınamadı. Sonraki kareyi deneyin; sahte görsel gösterilmez.";
  };
  img.src = `/api/skymorph/fast_image?key=${encodeURIComponent(frame.key)}`;
  const [date, time] = String(frame.time || "").split(" ");
  document.getElementById("sky-time").textContent = `${date || "tarih yok"} ${time || ""}`.trim();
  document.getElementById("sky-mag").textContent = `Parlaklık: ${frame.mag ?? "yok"} kadir · kare ${state.skyIndex + 1}/${state.skyFrames.length}`;
}

async function selectAsteroid(item) {
  let index = state.asteroids.findIndex((row) => row.des === item.des || row.readable_des === item.readable_des);
  if (index < 0) {
    state.asteroids.push(item);
    index = state.asteroids.length - 1;
    buildAsteroidMeshes(state.asteroids);
    bodyCountEl.textContent = `${state.asteroids.length.toLocaleString("tr-TR")} asteroit`;
  }
  state.selected = state.asteroids[index];
  state.selectedIndex = index;
  state.asterank = null;
  state.selectionToken += 1;
  const token = state.selectionToken;
  setPanelVisible(true);
  drawSelectedOrbit(state.selected);
  updateSelectionVisuals();
  renderAsterank(state.selected, null);
  document.getElementById("asterank-status").textContent = "Asterank verisi çekiliyor…";

  const params = new URLSearchParams({
    number: state.selected.number || "",
    name: state.selected.name || "",
    readable_des: state.selected.readable_des || "",
  });
  try {
    const response = await fetch(`/api/asterank?${params}`);
    const payload = await response.json();
    if (token !== state.selectionToken) return;
    state.asterank = payload.result || null;
    renderAsterank(state.selected, state.asterank);
  } catch {
    if (token !== state.selectionToken) return;
    renderAsterank(state.selected, null);
  }
  loadSkymorph(state.selected, token);
}

function nearestOnScreen(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  let best = -1;
  let bestDist = 16;
  const projected = new THREE.Vector3();
  state.asteroids.forEach((item, index) => {
    if (!item._pos) return;
    projected.set(item._pos.x, item._pos.y, item._pos.z).project(camera);
    if (projected.z < -1 || projected.z > 1) return;
    const x = rect.left + (projected.x * 0.5 + 0.5) * rect.width;
    const y = rect.top + (-projected.y * 0.5 + 0.5) * rect.height;
    const dist = Math.hypot(clientX - x, clientY - y);
    if (dist < bestDist) {
      bestDist = dist;
      best = index;
    }
  });
  return best;
}

function pickAsteroid(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  if (pickMesh) {
    const hits = raycaster.intersectObject(pickMesh);
    if (hits.length) return hits[0].instanceId;
  }
  return nearestOnScreen(event.clientX, event.clientY);
}

function rankSearchResults(results, query) {
  const q = query.trim().toLowerCase();
  return [...results].sort((a, b) => scoreSearch(a, q) - scoreSearch(b, q));
}

function scoreSearch(item, q) {
  const name = String(item.name || "").toLowerCase();
  const number = String(item.number || "").toLowerCase();
  const readable = String(item.readable_des || "").toLowerCase();
  if (name === q || number === q || readable === q) return 0;
  if (name.startsWith(q) || readable.includes(`) ${q}`)) return 1;
  return 2;
}

async function runSearch(query) {
  const q = query.trim();
  if (!q) return;
  const local = state.asteroids.filter((item) => {
    const hay = `${item.readable_des} ${item.name} ${item.number}`.toLowerCase();
    return hay.includes(q.toLowerCase());
  });
  let results = local;
  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
    const payload = await response.json();
    if (Array.isArray(payload.results) && payload.results.length) results = payload.results;
  } catch {
    // yerel sonuçlarla devam
  }
  results = rankSearchResults(results, q).slice(0, 8);
  const exact = results.filter((item) => scoreSearch(item, q.toLowerCase()) === 0);
  if (!results.length) {
    searchResults.classList.add("hidden");
    showToast("Eşleşen asteroit bulunamadı.");
    return;
  }
  if (exact.length === 1 || results.length === 1) {
    searchResults.classList.add("hidden");
    selectAsteroid(exact[0] || results[0]);
    return;
  }
  searchResults.innerHTML = results
    .map((item, index) => `<button type="button" data-index="${index}">${item.readable_des || item.name}</button>`)
    .join("");
  searchResults.classList.remove("hidden");
  searchResults.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      searchResults.classList.add("hidden");
      selectAsteroid(results[Number(button.dataset.index)]);
    });
  });
}

function animate(now) {
  const dt = Math.min(0.05, (now - state.lastFrame) / 1000);
  state.lastFrame = now;
  if (state.playing) {
    state.simJd += state.daysPerSecond * dt;
    updateAsteroidPositions();
  } else {
    updatePlanets();
    updateSelectionVisuals();
  }
  simDateEl.textContent = formatJd(state.simJd);
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

async function boot() {
  resize();
  window.addEventListener("resize", resize);
  state.daysPerSecond = speedFromSlider(speedSlider.value);
  speedLabel.textContent = `${state.daysPerSecond.toFixed(1)} gün/sn`;

  try {
    const response = await fetch("/api/belt");
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Kuşak verisi alınamadı");
    state.asteroids = payload.asteroids || [];
    buildAsteroidMeshes(state.asteroids);
    bodyCountEl.textContent = `${payload.count.toLocaleString("tr-TR")} asteroit · ${payload.neoCount} NEO`;
    loadingEl.classList.add("hidden");
  } catch (error) {
    loadingEl.querySelector("p").textContent = error.message;
    bodyCountEl.textContent = "Veri alınamadı";
  }

  requestAnimationFrame(animate);
}

playBtn.addEventListener("click", () => {
  state.playing = !state.playing;
  playBtn.textContent = state.playing ? "Duraklat" : "Oynat";
});
speedSlider.addEventListener("input", () => {
  state.daysPerSecond = speedFromSlider(speedSlider.value);
  speedLabel.textContent = `${state.daysPerSecond.toFixed(1)} gün/sn`;
});
resetBtn.addEventListener("click", () => {
  camera.position.copy(DEFAULT_CAMERA);
  controls.target.set(0, 0, 0);
  controls.update();
});
canvas.addEventListener("pointerdown", (event) => {
  canvas.dataset.px = String(event.clientX);
  canvas.dataset.py = String(event.clientY);
});
canvas.addEventListener("pointerup", (event) => {
  const dx = event.clientX - Number(canvas.dataset.px || event.clientX);
  const dy = event.clientY - Number(canvas.dataset.py || event.clientY);
  if (Math.hypot(dx, dy) > 5) return;
  const index = pickAsteroid(event);
  if (index >= 0) selectAsteroid(state.asteroids[index]);
});
searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  runSearch(searchInput.value);
});
document.getElementById("quick-picks").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) runSearch(button.dataset.query);
});
document.getElementById("launch-cost").addEventListener("input", updateMiningCalc);
document.getElementById("mission-scale").addEventListener("input", updateMiningCalc);
document.getElementById("sky-prev").addEventListener("click", () => showSkyFrame(state.skyIndex - 1));
document.getElementById("sky-next").addEventListener("click", () => showSkyFrame(state.skyIndex + 1));
document.addEventListener("click", (event) => {
  if (!searchForm.contains(event.target)) searchResults.classList.add("hidden");
});

boot();
