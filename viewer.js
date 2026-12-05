// Gaze viewer: overlays logged head-gaze (u,v on the picture) on the video.
const MODES = ['flat', 'curved', 'dome'];
const LABEL = { flat: 'Flat screen', curved: 'Curved screen', dome: 'Dome 180°' };
const css = getComputedStyle(document.querySelector('.viz-root'));
const COLOR = { flat: css.getPropertyValue('--series-1').trim(), curved: css.getPropertyValue('--series-2').trim(), dome: css.getPropertyValue('--series-3').trim() };
// Sequential blue ramp (light → dark = low → high density), drawn over video.
const RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'].map(hexToRgb);

const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const video = document.createElement('video');
video.playsInline = true; video.muted = true; video.crossOrigin = 'anonymous';
let rows = [];
let poses = [];        // playing pose rows with u,v
let enabled = new Set(MODES);
let dots = [];         // screen-space dots for hover

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

// --- CSV parsing (RFC 4180-ish) ---
function parseCsv(text) {
  const out = []; let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = ''; out.push(row); row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); out.push(row); }
  const head = out.shift() || [];
  return out.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

function setRows(newRows) {
  rows = newRows;
  poses = rows.filter((r) => r.type === 'pose' && r.name === 'playing').map((r) => ({
    pid: r.pid, cond: r.condition, t: +r.video_t, u: r.u === '' ? null : +r.u, v: r.v === '' ? null : +r.v, yaw: +r.yaw,
  }));
  const pids = [...new Set(rows.map((r) => r.pid).filter(Boolean))].sort();
  $('pidSel').innerHTML = '<option value="">All participants</option>' + pids.map((p) => `<option>${escapeHtml(p)}</option>`).join('');
  $('status').textContent = `${rows.length} rows · ${pids.length} participant(s) · ${poses.length} head samples during playback`;
  updateStats(); draw();
}
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

$('csvFile').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) setRows(parseCsv(await f.text())); });
$('fetchLog').addEventListener('click', async () => {
  $('status').textContent = 'Fetching…';
  try {
    const res = await fetch(`/api/log?token=${encodeURIComponent($('token').value)}`);
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    setRows(parseCsv(await res.text()));
  } catch (err) { $('status').textContent = `Fetch failed: ${err.message}`; }
});

// --- Condition toggles + legend (identity never by colour alone: label + swatch) ---
$('condChecks').innerHTML = MODES.map((m) => `<label><input type="checkbox" data-m="${m}" checked><span class="swatch" style="background:${COLOR[m]}"></span>${LABEL[m]}</label>`).join('');
$('condChecks').addEventListener('change', (e) => { const m = e.target.dataset.m; if (e.target.checked) enabled.add(m); else enabled.delete(m); updateStats(); draw(); });
function drawLegend() {
  const v = $('view').value;
  $('legend').innerHTML = v === 'dots'
    ? MODES.filter((m) => enabled.has(m)).map((m) => `<span class="item"><span class="swatch" style="background:${COLOR[m]}"></span>${LABEL[m]}</span>`).join('') + '<span>One dot = one viewer\'s head direction at this moment</span>'
    : '<span class="item">Fewer looks</span><span class="ramp"></span><span class="item">More looks</span><span>· selected modes combined</span>';
}
['view', 'pidSel', 'letterbox'].forEach((id) => $(id).addEventListener('change', () => { resize(); updateStats(); draw(); }));

// --- Video ---
function loadVideo(src) { video.src = src; video.load(); }
$('vidFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadVideo(URL.createObjectURL(f)); });
video.addEventListener('loadedmetadata', () => { resize(); draw(); });
video.addEventListener('seeked', draw);
$('play').addEventListener('click', () => { if (video.paused) video.play(); else video.pause(); });
video.addEventListener('play', () => { $('play').textContent = 'Pause'; tick(); });
video.addEventListener('pause', () => { $('play').textContent = 'Play'; });
$('scrub').addEventListener('input', () => { if (video.duration) video.currentTime = ($('scrub').value / 1000) * video.duration; draw(); });
function tick() { draw(); if (!video.paused) requestAnimationFrame(tick); }
loadVideo('videos/immer.mp4');

function picture() {
  const vw = video.videoWidth || 1920, vh = video.videoHeight || 804;
  const target = parseFloat($('letterbox').value);
  const fa = vw / vh;
  if (target && target > fa) { const ph = vw / target; return { sx: 0, sy: (vh - ph) / 2, sw: vw, sh: ph, aspect: target }; }
  return { sx: 0, sy: 0, sw: vw, sh: vh, aspect: fa };
}
function resize() { const p = picture(); cv.width = 1600; cv.height = Math.round(1600 / p.aspect); }

function selected() {
  const pid = $('pidSel').value;
  return poses.filter((p) => enabled.has(p.cond) && (!pid || p.pid === pid));
}

function draw() {
  drawLegend();
  const W = cv.width, H = cv.height, p = picture();
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  if (video.readyState >= 2) ctx.drawImage(video, p.sx, p.sy, p.sw, p.sh, 0, 0, W, H);
  const t = video.currentTime || 0;
  $('time').textContent = `${t.toFixed(1)} / ${(video.duration || 0).toFixed(1)} s`;
  if (video.duration) $('scrub').value = Math.round((t / video.duration) * 1000);
  const sel = selected().filter((s) => s.u != null);
  const view = $('view').value;
  dots = [];
  if (view === 'dots') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 0, W, H);
    // one dot per participant×mode: the sample closest to now within ±0.25 s
    const best = new Map();
    for (const s of sel) {
      const d = Math.abs(s.t - t); if (d > 0.25) continue;
      const k = `${s.pid}|${s.cond}`; const b = best.get(k);
      if (!b || d < b.d) best.set(k, { ...s, d });
    }
    for (const s of best.values()) {
      const x = s.u * W, y = (1 - s.v) * H;
      ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fillStyle = COLOR[s.cond]; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = '#191919'; ctx.stroke();   // 2px-equivalent surface ring at display scale
      dots.push({ x, y, s });
    }
  } else {
    const win = view === 'heatwin' ? sel.filter((s) => Math.abs(s.t - t) <= 1) : sel;
    drawHeat(win, W, H);
  }
}

function drawHeat(samples, W, H) {
  if (!samples.length) return;
  const gw = 160, gh = Math.max(8, Math.round(160 * H / W)), grid = new Float32Array(gw * gh);
  const R = 4, sig2 = 2 * (R / 2) ** 2;
  for (const s of samples) {
    const cx = s.u * gw, cy = (1 - s.v) * gh;
    for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(gh - 1, Math.ceil(cy + R)); y++) {
      for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(gw - 1, Math.ceil(cx + R)); x++) {
        grid[y * gw + x] += Math.exp(-((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / sig2);
      }
    }
  }
  let max = 0; for (const g of grid) if (g > max) max = g;
  const off = document.createElement('canvas'); off.width = gw; off.height = gh;
  const octx = off.getContext('2d'); const img = octx.createImageData(gw, gh);
  for (let i = 0; i < grid.length; i++) {
    const n = grid[i] / max; if (n < 0.04) continue;
    const f = n * (RAMP.length - 1), a = Math.floor(f), b = Math.min(RAMP.length - 1, a + 1), w = f - a;
    for (let c = 0; c < 3; c++) img.data[i * 4 + c] = RAMP[a][c] * (1 - w) + RAMP[b][c] * w;
    img.data[i * 4 + 3] = Math.round(60 + 160 * n);
  }
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.drawImage(off, 0, 0, W, H);
}

// --- Hover tooltip on dots ---
const tip = $('tip');
cv.addEventListener('mousemove', (e) => {
  const r = cv.getBoundingClientRect(), sx = cv.width / r.width;
  const x = (e.clientX - r.left) * sx, y = (e.clientY - r.top) * sx;
  const hit = dots.find((d) => (d.x - x) ** 2 + (d.y - y) ** 2 < (24 * sx) ** 2);
  if (!hit) { tip.style.display = 'none'; return; }
  tip.style.display = 'block'; tip.style.left = `${e.clientX + 12}px`; tip.style.top = `${e.clientY + 12}px`;
  tip.textContent = `${hit.s.pid || 'no ID'} · ${LABEL[hit.s.cond]} · yaw ${hit.s.yaw.toFixed(0)}° · t ${hit.s.t.toFixed(1)} s`;
});
cv.addEventListener('mouseleave', () => { tip.style.display = 'none'; });

// --- Summary table ---
function updateStats() {
  const pid = $('pidSel').value;
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  const sd = (a) => { if (a.length < 2) return NaN; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
  const fmt = (x, d = 1, suf = '') => (Number.isFinite(x) ? x.toFixed(d) + suf : '–');
  const ratings = rows.filter((r) => r.type === 'rating' && (!pid || r.pid === pid));
  $('stats').querySelector('tbody').innerHTML = MODES.filter((m) => enabled.has(m)).map((m) => {
    const ps = poses.filter((p) => p.cond === m && (!pid || p.pid === pid));
    const rs = ratings.filter((r) => r.condition === m);
    const yaws = ps.map((p) => p.yaw).filter(Number.isFinite);
    const n = new Set(ps.map((p) => p.pid)).size;
    return `<tr><td><span class="swatch" style="background:${COLOR[m]}"></span> ${LABEL[m]}</td><td>${n}</td><td>${ps.length}</td>
      <td>${fmt(ps.length ? 100 * ps.filter((p) => p.u != null).length / ps.length : NaN, 0, '%')}</td>
      <td>${fmt(mean(yaws.map(Math.abs)), 1, '°')}</td><td>${fmt(sd(yaws), 1, '°')}</td>
      <td>${fmt(mean(rs.map((r) => +r.presence).filter(Number.isFinite)), 2)}</td>
      <td>${fmt(mean(rs.map((r) => +r.discomfort).filter(Number.isFinite)), 2)}</td></tr>`;
  }).join('');
}
updateStats(); draw();

window.__viewer = { setRows, parseCsv, get poses() { return poses; } };
