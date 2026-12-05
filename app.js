// Immersive Theater — flat vs curved vs dome, WebXR (Meta Quest) + desktop preview.
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const params = new URLSearchParams(location.search);
const MODES = ['flat', 'curved', 'dome'];
const MODE_LABEL = { flat: 'Flat screen', curved: 'Curved screen', dome: 'Dome 180°' };
const RADIUS = 8;                              // metres from viewer to screen surface
const EYE = 1.6;                               // screen centre height in desktop preview
const FLAT_FOV = THREE.MathUtils.degToRad(60); // horizontal angle the flat screen covers
const CURVE_ARC = THREE.MathUtils.degToRad(100);
const DOME_ARC = Math.PI;                      // 180°
const LOG_HZ = 10;
const LOG_ENDPOINT = params.get('log') === '0' ? null : (params.get('endpoint') || '/api/log');

// All 6 orders of 3 conditions = a balanced Latin square (each condition appears
// in each position equally often and follows every other condition equally often).
const ORDERS = [
  ['flat', 'curved', 'dome'], ['curved', 'dome', 'flat'], ['dome', 'flat', 'curved'],
  ['flat', 'dome', 'curved'], ['curved', 'flat', 'dome'], ['dome', 'curved', 'flat'],
];
const QUESTIONS = [
  { key: 'presence', text: 'How much did you feel you were\ninside the scene?', lo: 'not at all', hi: 'completely' },
  { key: 'discomfort', text: 'How much discomfort did you feel?\n(dizziness, eye strain, nausea)', lo: 'none', hi: 'severe' },
];

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const ui = {
  setup: $('setup'), hud: $('hud'), hudInfo: $('hudInfo'),
  videoUrl: $('videoUrl'), loadUrl: $('loadUrl'), videoFile: $('videoFile'),
  letterbox: $('letterbox'), videoInfo: $('videoInfo'),
  pid: $('pid'), order: $('order'),
  startStudy: $('startStudy'), freeView: $('freeView'),
  xrStatus: $('xrStatus'), downloadCsv: $('downloadCsv'), logStatus: $('logStatus'),
};
ORDERS.forEach((o, i) => {
  const opt = document.createElement('option');
  opt.value = String(i);
  opt.textContent = `${i + 1}: ${o.map((m) => MODE_LABEL[m]).join(' → ')}`;
  ui.order.appendChild(opt);
});
if (params.get('pid')) ui.pid.value = params.get('pid');
if (params.get('letterbox')) ui.letterbox.value = params.get('letterbox');
if (params.get('src')) ui.videoUrl.value = params.get('src');

// ---------------------------------------------------------------------------
// Three.js scene
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(0.5);
$('stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050507);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 200);
camera.position.set(0, EYE, 0);
camera.rotation.order = 'YXZ';

// Floor: dark disc with faint rings so the space reads as a room, not a void.
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x0a0a0e }),
);
scene.add(floor);
for (let r = 2; r <= 28; r += 2) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(r - 0.01, r + 0.01, 96).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x15151c }),
  );
  ring.position.y = 0.001;
  scene.add(ring);
}

// `world` holds the screen and the panels; recentering moves this group.
const world = new THREE.Group();
scene.add(world);

// Video + texture
const video = document.createElement('video');
video.crossOrigin = 'anonymous';
video.playsInline = true;
video.preload = 'auto';
video.setAttribute('webkit-playsinline', '');
const texture = new THREE.VideoTexture(video);
texture.colorSpace = THREE.SRGBColorSpace;
texture.generateMipmaps = false;
texture.minFilter = THREE.LinearFilter;

const screenMat = new THREE.MeshBasicMaterial({ color: 0x222228, side: THREE.DoubleSide, toneMapped: false });
const screen = new THREE.Mesh(new THREE.BufferGeometry(), screenMat);
world.add(screen);

let mode = MODES.includes(params.get('mode')) ? params.get('mode') : 'flat';
let contentAspect = 2.39;

function surfacePoint(m, u, v, aspect, out) {
  if (m === 'flat') {
    const w = 2 * RADIUS * Math.tan(FLAT_FOV / 2);
    const h = w / aspect;
    return out.set((u - 0.5) * w, EYE + (v - 0.5) * h, -RADIUS);
  }
  if (m === 'curved') {
    const h = (RADIUS * CURVE_ARC) / aspect;   // keep the arc length : height ratio = video aspect
    const a = (u - 0.5) * CURVE_ARC;
    return out.set(RADIUS * Math.sin(a), EYE + (v - 0.5) * h, -RADIUS * Math.cos(a));
  }
  // dome: 180° wide; vertical span keeps the picture's proportions in angle terms
  const latSpan = Math.min(Math.PI * 0.95, DOME_ARC / aspect);
  const lon = (u - 0.5) * DOME_ARC;
  const lat = (v - 0.5) * latSpan;
  return out.set(
    RADIUS * Math.cos(lat) * Math.sin(lon),
    EYE + RADIUS * Math.sin(lat),
    -RADIUS * Math.cos(lat) * Math.cos(lon),
  );
}

function buildScreenGeometry(m, aspect) {
  const SU = 128, SV = 64;
  const pos = new Float32Array((SU + 1) * (SV + 1) * 3);
  const uv = new Float32Array((SU + 1) * (SV + 1) * 2);
  const idx = [];
  const p = new THREE.Vector3();
  let k = 0;
  for (let j = 0; j <= SV; j++) {
    for (let i = 0; i <= SU; i++) {
      const u = i / SU, v = j / SV;
      surfacePoint(m, u, v, aspect, p);
      pos.set([p.x, p.y, p.z], k * 3);
      uv.set([u, v], k * 2);
      k++;
    }
  }
  for (let j = 0; j < SV; j++) {
    for (let i = 0; i < SU; i++) {
      const a = j * (SU + 1) + i, b = a + 1, c = a + SU + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function applyLetterbox() {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return;
  const target = parseFloat(ui.letterbox.value);
  const frameAspect = vw / vh;
  if (target && target > frameAspect) {
    const r = frameAspect / target;            // fraction of frame height that is picture
    texture.repeat.set(1, r);
    texture.offset.set(0, (1 - r) / 2);
    contentAspect = target;
  } else {
    texture.repeat.set(1, 1);
    texture.offset.set(0, 0);
    contentAspect = frameAspect;
  }
}

function setMode(m, reason = 'user') {
  mode = m;
  screen.geometry.dispose();
  screen.geometry = buildScreenGeometry(mode, contentAspect);
  logEvent('mode', mode, { reason });
  updateHud();
}

function updateHud() {
  const free = state === 'free';
  document.querySelectorAll('#hud [data-mode]').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === mode);
    b.disabled = !free;
    b.title = free ? '' : 'Study mode: the order of the three modes is fixed. Use Free view to switch freely.';
  });
}

// ---------------------------------------------------------------------------
// In-world text panel (instructions, ratings, mode toast)
// ---------------------------------------------------------------------------
const panelCanvas = document.createElement('canvas');
panelCanvas.width = 1024; panelCanvas.height = 512;
const pctx = panelCanvas.getContext('2d');
const panelTex = new THREE.CanvasTexture(panelCanvas);
panelTex.colorSpace = THREE.SRGBColorSpace;
const panel = new THREE.Mesh(
  new THREE.PlaneGeometry(1.6, 0.8),
  new THREE.MeshBasicMaterial({ map: panelTex, transparent: true, depthTest: false, toneMapped: false }),
);
panel.renderOrder = 10;
panel.position.set(0, EYE, -2.5);
panel.visible = false;
world.add(panel);
let toastTimer = 0;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawPanel({ title = '', body = '', rating = null, footer = '' }) {
  const c = pctx, W = 1024, H = 512;
  c.clearRect(0, 0, W, H);
  c.fillStyle = 'rgba(18,18,24,0.92)'; roundRect(c, 4, 4, W - 8, H - 8, 36); c.fill();
  c.strokeStyle = '#3a3a48'; c.lineWidth = 4; c.stroke();
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = '#9a9aa8'; c.font = '600 34px system-ui, sans-serif';
  if (title) c.fillText(title, W / 2, 62);
  c.fillStyle = '#f2f2f6'; c.font = '500 46px system-ui, sans-serif';
  const lines = body.split('\n');
  const top = rating ? 140 : H / 2 - ((lines.length - 1) * 58) / 2;
  lines.forEach((ln, i) => c.fillText(ln, W / 2, top + i * 58));
  if (rating) {
    const n = 7, bw = 96, gap = 18, x0 = (W - (n * bw + (n - 1) * gap)) / 2, y = 300;
    for (let i = 1; i <= n; i++) {
      const x = x0 + (i - 1) * (bw + gap);
      const sel = i === rating.value;
      c.fillStyle = sel ? '#338ced' : '#262630';
      roundRect(c, x, y, bw, bw, 18); c.fill();
      c.fillStyle = sel ? '#ffffff' : '#c8c8d2'; c.font = '700 48px system-ui, sans-serif';
      c.fillText(String(i), x + bw / 2, y + bw / 2 + 2);
    }
    c.fillStyle = '#9a9aa8'; c.font = '400 30px system-ui, sans-serif';
    c.textAlign = 'left'; c.fillText(`1 = ${rating.lo}`, x0, y + bw + 40);
    c.textAlign = 'right'; c.fillText(`7 = ${rating.hi}`, x0 + n * bw + (n - 1) * gap, y + bw + 40);
    c.textAlign = 'center';
  }
  if (footer) { c.fillStyle = '#9a9aa8'; c.font = '400 30px system-ui, sans-serif'; c.fillText(footer, W / 2, H - 46); }
  panelTex.needsUpdate = true;
  panel.visible = true;
}
function hidePanel() { panel.visible = false; }
function toast(text, ms = 1500) {
  drawPanel({ body: text });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (state === 'free') hidePanel(); }, ms);
}

// ---------------------------------------------------------------------------
// Logging
// ---------------------------------------------------------------------------
const sessionId = (crypto.randomUUID && crypto.randomUUID()) || `s${Date.now()}${Math.random().toString(16).slice(2)}`;
const t0 = performance.now();
const allRows = [];
let pending = [];
let study = null;   // { pid, orderIndex, order, trial }
let videoName = '';

const r4 = (x) => (x == null || Number.isNaN(x) ? '' : Math.round(x * 1e4) / 1e4);
function baseRow(type) {
  return {
    type, session: sessionId, pid: study?.pid ?? (ui.pid.value.trim() || ''),
    study: study ? 1 : 0, order: study ? study.orderIndex + 1 : '',
    trial: study ? study.trial + 1 : '', condition: mode,
    wall_ms: Math.round(performance.now() - t0), iso_time: new Date().toISOString(),
    video: videoName, video_t: r4(video.currentTime), xr: renderer.xr.isPresenting ? 1 : 0,
  };
}
function push(row) { allRows.push(row); pending.push(row); }
function logEvent(name, value = '', extra = {}) { push({ ...baseRow('event'), name, value, ...extra }); }

let flushing = false;
async function flush() {
  if (!LOG_ENDPOINT || flushing || pending.length === 0) return;
  flushing = true;
  const batch = pending; pending = [];
  try {
    const res = await fetch(LOG_ENDPOINT, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: sessionId, rows: batch }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    ui.logStatus.textContent = `Log: ${allRows.length} rows recorded, last upload ${new Date().toLocaleTimeString()}.`;
  } catch (e) {
    pending = batch.concat(pending);   // keep for retry
    ui.logStatus.textContent = `Log: ${allRows.length} rows recorded locally (upload failed: ${e.message}). Use “Download CSV”.`;
  } finally { flushing = false; }
}
setInterval(flush, 5000);
window.addEventListener('pagehide', () => {
  if (LOG_ENDPOINT && pending.length && navigator.sendBeacon) {
    navigator.sendBeacon(LOG_ENDPOINT, new Blob([JSON.stringify({ session: sessionId, rows: pending })], { type: 'application/json' }));
    pending = [];
  }
});

export const CSV_COLUMNS = ['type', 'session', 'pid', 'study', 'order', 'trial', 'condition', 'wall_ms', 'iso_time',
  'video', 'video_t', 'xr', 'yaw', 'pitch', 'u', 'v', 'hx', 'hy', 'hz', 'name', 'value', 'reason', 'presence', 'discomfort'];
function toCsv(rows) {
  const esc = (x) => { const s = x == null ? '' : String(x); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [CSV_COLUMNS.join(','), ...rows.map((r) => CSV_COLUMNS.map((c) => esc(r[c])).join(','))].join('\n');
}
ui.downloadCsv.addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toCsv(allRows)], { type: 'text/csv' }));
  a.download = `theater-${(study?.pid || ui.pid.value || 'session').replace(/[^\w-]/g, '_')}-${sessionId.slice(0, 8)}.csv`;
  a.click();
});

// Head pose sampling: yaw/pitch relative to the screen's centre, plus where the
// head's forward ray hits the picture (u,v in 0..1, origin bottom-left of picture).
const raycaster = new THREE.Raycaster();
const _pos = new THREE.Vector3(), _dir = new THREE.Vector3(), _local = new THREE.Vector3();
const _invQ = new THREE.Quaternion();
let lastSample = 0;
function samplePose(now) {
  if (now - lastSample < 1000 / LOG_HZ) return;
  lastSample = now;
  if (state === 'setup') return;
  const cam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
  cam.getWorldPosition(_pos);
  cam.getWorldDirection(_dir);
  world.getWorldQuaternion(_invQ).invert();
  _local.copy(_dir).applyQuaternion(_invQ);
  const yaw = THREE.MathUtils.radToDeg(Math.atan2(_local.x, -_local.z));
  const pitch = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(_local.y, -1, 1)));
  raycaster.set(_pos, _dir);
  const hit = raycaster.intersectObject(screen, false)[0];
  push({
    ...baseRow('pose'), yaw: r4(yaw), pitch: r4(pitch),
    u: hit?.uv ? r4(hit.uv.x) : '', v: hit?.uv ? r4(hit.uv.y) : '',
    hx: r4(_pos.x), hy: r4(_pos.y), hz: r4(_pos.z),
    name: video.paused ? 'paused' : 'playing',
  });
}

// ---------------------------------------------------------------------------
// Video loading
// ---------------------------------------------------------------------------
let objectUrl = null;
function loadVideo(src, name) {
  if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
  if (src instanceof File) { objectUrl = URL.createObjectURL(src); videoName = src.name; video.src = objectUrl; }
  else { videoName = name || src.split('/').pop(); video.src = src; }
  ui.videoInfo.textContent = `Loading ${videoName}…`;
  video.load();
}
video.addEventListener('loadedmetadata', () => {
  applyLetterbox();
  screenMat.map = texture; screenMat.color.set(0xffffff); screenMat.needsUpdate = true;
  setMode(mode, 'video_loaded');
  ui.videoInfo.textContent = `${videoName}: ${video.videoWidth}×${video.videoHeight}, ${video.duration.toFixed(1)} s, picture ${contentAspect.toFixed(2)} : 1`;
  logEvent('video_loaded', videoName, { reason: `${video.videoWidth}x${video.videoHeight}` });
});
video.addEventListener('error', () => {
  ui.videoInfo.textContent = `Could not load ${videoName}. Check the URL (cross-origin videos need CORS) or the file format (H.264 MP4 is safest).`;
});
video.addEventListener('play', () => logEvent('play'));
video.addEventListener('pause', () => { if (!video.ended) logEvent('pause'); });
video.addEventListener('ended', onEnded);
ui.loadUrl.addEventListener('click', () => loadVideo(ui.videoUrl.value.trim()));
ui.videoFile.addEventListener('change', () => { if (ui.videoFile.files[0]) loadVideo(ui.videoFile.files[0]); });
ui.letterbox.addEventListener('change', () => { applyLetterbox(); setMode(mode, 'letterbox'); });
loadVideo(ui.videoUrl.value.trim());

// ---------------------------------------------------------------------------
// State machine: setup → (study: ready → playing → rating → … → done) | free
// ---------------------------------------------------------------------------
let state = 'setup';
let rating = null;  // { q, value, answers }

function orderIndexFor(pid) {
  if (ui.order.value !== 'auto') return Number(ui.order.value);
  const m = pid.match(/(\d+)\s*$/);
  if (m) return (Math.max(1, parseInt(m[1], 10)) - 1) % ORDERS.length;
  let h = 0; for (const ch of pid) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % ORDERS.length;
}

function showReady() {
  state = 'ready';
  updateHud();
  video.pause(); video.currentTime = 0;
  drawPanel({
    title: `Clip ${study.trial + 1} of ${study.order.length}`,
    body: `${MODE_LABEL[mode]}\n\nLook straight ahead and\npress the trigger to start.`,
    footer: renderer.xr.isPresenting ? 'B / Y recenters the screen' : 'Space to start · R to recenter',
  });
}

function startStudy() {
  const pid = ui.pid.value.trim();
  if (!pid) { ui.pid.focus(); ui.pid.placeholder = 'Enter a participant ID first'; return false; }
  const orderIndex = orderIndexFor(pid);
  study = { pid, orderIndex, order: ORDERS[orderIndex], trial: 0 };
  logEvent('study_start', ORDERS[orderIndex].join('>'));
  setMode(study.order[0], 'study');
  showReady();
  return true;
}

function startFree() {
  study = null;
  state = 'free';
  logEvent('free_start');
  updateHud();
  toast(`${MODE_LABEL[mode]}\n\nTrigger: play / pause\nA / X: next mode`, 3000);
}

function onEnded() {
  logEvent('ended');
  if (state === 'playing' && study) {
    logEvent('trial_end', mode);
    state = 'rating';
    rating = { q: 0, value: 4, answers: {} };
    drawRating();
  } else if (state === 'free') {
    toast('End of clip — trigger to replay');
  }
}

function drawRating() {
  const q = QUESTIONS[rating.q];
  drawPanel({
    title: `Question ${rating.q + 1} of ${QUESTIONS.length}`,
    body: q.text, rating: { value: rating.value, lo: q.lo, hi: q.hi },
    footer: renderer.xr.isPresenting ? 'Thumbstick to choose · trigger to confirm' : '← → to choose · Enter to confirm',
  });
}

function confirmRating() {
  rating.answers[QUESTIONS[rating.q].key] = rating.value;
  rating.q++;
  if (rating.q < QUESTIONS.length) { rating.value = 4; drawRating(); return; }
  push({ ...baseRow('rating'), ...rating.answers });
  study.trial++;
  flush();
  if (study.trial < study.order.length) {
    setMode(study.order[study.trial], 'study');
    showReady();
  } else {
    state = 'done';
    logEvent('study_end');
    flush();
    drawPanel({ title: 'Finished', body: 'All done — thank you!\n\nYou can take off the headset.' });
  }
}

// Unified actions (controllers + keyboard + HUD)
function actionPrimary() {
  if (state === 'ready') {
    hidePanel(); state = 'playing';
    logEvent('trial_start', mode);
    video.currentTime = 0; video.play().catch(() => {});
  } else if (state === 'rating') confirmRating();
  else if (state === 'free') { hidePanel(); if (video.paused || video.ended) video.play().catch(() => {}); else video.pause(); }
}
function actionNextMode() {
  if (state !== 'free') return;
  setMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]);
  toast(MODE_LABEL[mode]);
}
function actionStick(dir) {
  if (state === 'rating') { rating.value = THREE.MathUtils.clamp(rating.value + dir, 1, 7); drawRating(); }
  else if (state === 'free' && video.duration) { video.currentTime = THREE.MathUtils.clamp(video.currentTime + dir * 5, 0, video.duration - 0.05); logEvent('seek', r4(video.currentTime)); }
}
function recenter() {
  if (!renderer.xr.isPresenting) {
    lookYaw = 0; lookPitch = 0; camera.rotation.set(0, 0, 0);
    world.position.set(0, 0, 0); world.rotation.set(0, 0, 0);
    logEvent('recenter', 0);
    return;
  }
  const cam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
  cam.getWorldPosition(_pos); cam.getWorldDirection(_dir);
  const yaw = Math.atan2(-_dir.x, -_dir.z);
  world.rotation.set(0, yaw, 0);
  // Put the screen centre at eye height and the viewer at the centre of the curve/dome.
  world.position.set(_pos.x, _pos.y - EYE, _pos.z);
  logEvent('recenter', r4(THREE.MathUtils.radToDeg(yaw)));
}

// ---------------------------------------------------------------------------
// Entering VR / desktop preview
// ---------------------------------------------------------------------------
let xrSupported = false;
(async () => {
  try { xrSupported = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-vr')); } catch { xrSupported = false; }
  if (params.get('desktop') === '1') xrSupported = false;
  ui.xrStatus.textContent = xrSupported
    ? 'VR headset detected: the buttons above will open the theater in VR.'
    : (window.isSecureContext
      ? 'No VR headset here, so the buttons open a desktop preview (drag to look around). Open this page in the Meta Quest Browser for VR.'
      : 'This page is not on HTTPS, so VR is unavailable. Use the Netlify URL (HTTPS) on the Quest. Desktop preview still works.');
})();

async function unlockVideo() {
  // A user gesture is needed once for playback with sound; the button click counts.
  try { video.muted = false; await video.play(); video.pause(); video.currentTime = 0; } catch { /* will retry on trigger */ }
}

async function begin(kind) {
  if (!video.videoWidth) { ui.videoInfo.textContent = 'Load a video first (the default calibration clip should load automatically).'; return; }
  if (kind === 'study' && !ui.pid.value.trim()) { ui.pid.focus(); ui.pid.placeholder = 'Enter a participant ID first'; return; }
  await unlockVideo();
  if (xrSupported) {
    try {
      const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
      session.addEventListener('end', onExit);
      await renderer.xr.setSession(session);
      ui.setup.classList.add('hidden');
      // Recenter once the headset pose is valid, so the screen is straight ahead.
      setTimeout(recenter, 400);
    } catch (e) {
      ui.xrStatus.textContent = `Could not start VR: ${e.message}`;
      return;
    }
  } else {
    ui.setup.classList.add('hidden');
    ui.hud.classList.remove('hidden');
    world.position.set(0, 0, 0); world.rotation.set(0, 0, 0);
    lookYaw = 0; lookPitch = 0; camera.rotation.set(0, 0, 0);
  }
  logEvent('session_start', kind, { reason: xrSupported ? 'xr' : 'desktop' });
  if (kind === 'study') startStudy(); else startFree();
}

function onExit() {
  logEvent('session_end', state);
  flush();
  video.pause();
  hidePanel();
  state = 'setup';
  ui.setup.classList.remove('hidden');
  ui.hud.classList.add('hidden');
  if (study && study.trial < study.order.length) {
    ui.logStatus.textContent = `Study stopped at clip ${study.trial + 1}. Start again to restart from clip 1 (the log keeps everything).`;
  }
}

ui.startStudy.addEventListener('click', () => begin('study'));
ui.freeView.addEventListener('click', () => begin('free'));

// HUD (desktop)
document.querySelectorAll('#hud [data-mode]').forEach((b) => b.addEventListener('click', () => {
  if (state === 'free') { setMode(b.dataset.mode); toast(MODE_LABEL[mode]); }
}));
$('hudPlay').addEventListener('click', actionPrimary);
$('hudRecenter').addEventListener('click', recenter);
$('hudExit').addEventListener('click', onExit);

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
for (let i = 0; i < 2; i++) {
  const ctrl = renderer.xr.getController(i);
  ctrl.addEventListener('select', actionPrimary);
  scene.add(ctrl);
}
const padState = new Map();
function pollGamepads() {
  const session = renderer.xr.getSession();
  if (!session) return;
  for (const src of session.inputSources) {
    const gp = src.gamepad; if (!gp) continue;
    const key = src.handedness;
    const prev = padState.get(key) || { a: false, b: false, stick: 0 };
    const a = !!gp.buttons[4]?.pressed, b = !!gp.buttons[5]?.pressed;
    const x = gp.axes[2] ?? gp.axes[0] ?? 0;
    const stick = x > 0.6 ? 1 : x < -0.6 ? -1 : 0;
    if (a && !prev.a) actionNextMode();
    if (b && !prev.b) recenter();
    if (stick !== 0 && stick !== prev.stick) actionStick(stick);
    padState.set(key, { a, b, stick });
  }
}

window.addEventListener('keydown', (e) => {
  if (state === 'setup' || e.target instanceof HTMLInputElement) return;
  if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); actionPrimary(); }
  else if (e.code === 'KeyM') actionNextMode();
  else if (e.code === 'KeyR') recenter();
  else if (e.code === 'ArrowRight') actionStick(1);
  else if (e.code === 'ArrowLeft') actionStick(-1);
  else if (e.code === 'Escape') onExit();
});

// Mouse drag to look (desktop preview)
let drag = null, lookYaw = 0, lookPitch = 0;
renderer.domElement.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!drag || renderer.xr.isPresenting) return;
  lookYaw += (e.clientX - drag.x) * 0.004;
  lookPitch = THREE.MathUtils.clamp(lookPitch + (e.clientY - drag.y) * 0.004, -1.4, 1.4);
  drag = { x: e.clientX, y: e.clientY };
  camera.rotation.set(lookPitch, lookYaw, 0);
});
renderer.domElement.addEventListener('pointerup', () => { drag = null; });
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
renderer.setAnimationLoop((now) => {
  pollGamepads();
  samplePose(now);
  if (!ui.hud.classList.contains('hidden')) {
    const where = study && state !== 'free'
      ? `Study · clip ${Math.min(study.trial + 1, study.order.length)} of ${study.order.length} (order fixed) · `
      : 'Free view · ';
    ui.hudInfo.textContent = `${where}${MODE_LABEL[mode]} · ${video.currentTime.toFixed(1)} / ${(video.duration || 0).toFixed(1)} s`;
  }
  renderer.render(scene, camera);
});

// Expose a tiny hook for automated tests.
window.__theater = { get state() { return state; }, get mode() { return mode; }, rows: allRows, video, setMode, begin, actionPrimary, actionStick, toCsv };
