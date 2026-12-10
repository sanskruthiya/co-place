import * as maplibregl from './vendor/maplibre-gl.mjs';

const DEG = Math.PI / 180;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const WEEK = '日月火水木金土';

// ---- NOAA solar position ----
function sunAtJD(jd) {
  const t = (jd - 2451545.0) / 36525;
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const m = (357.52911 + t * (35999.05029 - 0.0001537 * t)) * DEG;
  const c = Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * m) * (0.019993 - 0.000101 * t) + Math.sin(3 * m) * 0.000289;
  const om = (125.04 - 1934.136 * t) * DEG;
  const lam = (l0 + c - 0.00569 - 0.00478 * Math.sin(om)) * DEG;
  const eps = (23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(om)) * DEG;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const gmst = ((280.46061837 + 360.98564736629 * (jd - 2451545.0)) % 360) * DEG;
  return { dec, gha: gmst - ra };
}
function altAz(lat, lon, sun) {
  const la = lat * DEG, h = sun.gha + lon * DEG;
  const alt = Math.asin(Math.sin(la) * Math.sin(sun.dec) + Math.cos(la) * Math.cos(sun.dec) * Math.cos(h)) / DEG;
  const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(la) - Math.tan(sun.dec) * Math.cos(la)) / DEG + 180;
  return { alt, az };
}

// ---- date state: T = seconds after 00:00 JST of the chosen date ----
const H0 = -0.833; // refraction + solar semi-diameter
const SIN_H0 = Math.sin(H0 * DEG);
let D = null;
const sunAt = (T) => sunAtJD(D.jd0 + T / 86400);
function jstToday(offsetDays = 0) {
  const d = new Date(Date.now() + 9 * 3600e3);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}
function setDateParams(str) {
  const [y, m, d] = str.split('-').map(Number);
  const jd0 = Date.UTC(y, m - 1, d) / 86400000 + 2440587.5 - 9 / 24;
  D = { str, y, m, d, jd0 };
  const s0 = sunAt(6 * 3600);
  const gha0 = ((s0.gha / DEG) % 360 + 360) % 360;
  D.sd = Math.sin(s0.dec); D.cd = Math.cos(s0.dec);
  D.C = 6 * 3600 - 240 * gha0;
  while (approxSunrise(35.68, 139.77) < 0) D.C += 86400;
  while (approxSunrise(35.68, 139.77) >= 86400) D.C -= 86400;
}
// closed form with the declination at 06:00 JST (error well under a minute in Japan)
function approxSunrise(lat, lon) {
  const x = (SIN_H0 - Math.sin(lat * DEG) * D.sd) / (Math.cos(lat * DEG) * D.cd);
  return D.C - 240 * lon - 240 * Math.acos(clamp(x, -1, 1)) / DEG;
}
function exactSunrise(lat, lon) {
  let lo = approxSunrise(lat, lon) - 900, hi = lo + 1800;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (altAz(lat, lon, sunAt(mid)).alt < H0) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
const fmt = (T) => { const s = Math.floor(T); return `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}`; };
const fmtRound = (T) => fmt(Math.round(T / 60) * 60);

const CITIES = [
  ['札幌', 43.062, 141.354, 0], ['釧路', 42.985, 144.381, 5.6], ['仙台', 38.268, 140.872, 0], ['東京', 35.681, 139.767, 0], ['犬吠埼', 35.708, 140.869, 5.6],
  ['新潟', 37.916, 139.036, 5.6], ['名古屋', 35.170, 136.882, 5.6], ['大阪', 34.702, 135.495, 0], ['広島', 34.396, 132.459, 5.6], ['高知', 33.559, 133.531, 5.6],
  ['福岡', 33.590, 130.401, 0], ['鹿児島', 31.560, 130.558, 5.6], ['那覇', 26.212, 127.679, 0], ['与那国島', 24.449, 122.934, 0], ['父島', 27.094, 142.192, 0],
].map(([name, lat, lon, minz]) => ({ name, lat, lon, minz }));
// candidates for the day's first / last sunrise; main = 北海道・本州・四国・九州
const PLACES = [
  ['納沙布岬', 43.385, 145.817, 1], ['知床岬', 44.348, 145.333, 1], ['襟裳岬', 41.926, 143.249, 1], ['魹ヶ埼', 39.546, 142.072, 1], ['犬吠埼', 35.708, 140.869, 1],
  ['宗谷岬', 45.522, 141.937, 1], ['御前崎', 34.595, 138.226, 1], ['潮岬', 33.437, 135.762, 1], ['室戸岬', 33.244, 134.177, 1], ['佐多岬', 30.994, 130.661, 1],
  ['神崎鼻', 33.214, 129.555, 1], ['野間岬', 31.401, 130.148, 1], ['父島', 27.094, 142.192, 0], ['母島', 26.637, 142.162, 0], ['硫黄島', 24.780, 141.320, 0], ['八丈島', 33.109, 139.791, 0],
  ['与那国島', 24.449, 122.934, 0], ['波照間島', 24.056, 123.787, 0], ['福江島', 32.696, 128.841, 0], ['対馬', 34.203, 129.287, 0], ['択捉島', 45.03, 147.73, 0],
].filter((p) => p[0] !== '択捉島').map(([name, lat, lon, main]) => ({ name, lat, lon, main }));

// ---- mesh data ----
let mesh = null;
async function loadMesh() {
  const buf = await (await fetch('./data/mesh.bin')).arrayBuffer();
  const n = new Uint32Array(buf, 0, 1)[0];
  const iy = new Uint16Array(buf, 4, n), ix = new Uint16Array(buf, 4 + 2 * n, n), pop = new Uint32Array(buf.slice(4 + 4 * n));
  const lat = new Float64Array(n), lon = new Float64Array(n);
  // interleaved vertex data: mercator x, y, lon, sin(lat), cos(lat), ln(pop)
  const verts = new Float32Array(n * 6);
  let total = 0;
  for (let k = 0; k < n; k++) {
    lat[k] = (iy[k] + 0.5) / 120; lon[k] = 100 + (ix[k] + 0.5) / 80; total += pop[k];
    const mc = maplibregl.MercatorCoordinate.fromLngLat([lon[k], lat[k]]), o = k * 6;
    verts[o] = mc.x; verts[o + 1] = mc.y; verts[o + 2] = lon[k];
    verts[o + 3] = Math.sin(lat[k] * DEG); verts[o + 4] = Math.cos(lat[k] * DEG); verts[o + 5] = Math.log(Math.max(pop[k], 1));
  }
  mesh = { n, lat, lon, pop, total, verts };
}
function computeDay() {
  const { n, lat, lon, pop } = mesh;
  const s = new Float64Array(n);
  for (let k = 0; k < n; k++) s[k] = approxSunrise(lat[k], lon[k]);
  const order = new Uint32Array(n).map((_, k) => k).sort((a, b) => s[a] - s[b]);
  D.sorted = new Float64Array(n); D.cum = new Float64Array(n);
  let acc = 0;
  for (let r = 0; r < n; r++) { const k = order[r]; D.sorted[r] = s[k]; acc += pop[k]; D.cum[r] = acc; }
  D.start = Math.floor((D.sorted[0] - 15 * 60) / 300) * 300;
  D.end = Math.ceil((D.sorted[n - 1] + 12 * 60) / 300) * 300;
  for (const c of CITIES) c.sr = exactSunrise(c.lat, c.lon);
  for (const p of PLACES) p.sr = exactSunrise(p.lat, p.lon);
}
function awake(T) {
  let lo = 0, hi = D.sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (D.sorted[mid] <= T) lo = mid + 1; else hi = mid; }
  return lo ? D.cum[lo - 1] : 0;
}

// ---- twilight overlay (canvas source) ----
const BBOX = [60, -10, 220, 80];
const OW = 896, OH = 832;
const overlay = document.createElement('canvas');
overlay.width = OW; overlay.height = OH;
const octx = overlay.getContext('2d');
const oimg = octx.createImageData(OW, OH);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * DEG / 2));
const rowLat = new Float64Array(OH), colLon = new Float64Array(OW);
for (let y = 0; y < OH; y++) { const my = mercY(BBOX[3]) + (mercY(BBOX[1]) - mercY(BBOX[3])) * (y + 0.5) / OH; rowLat[y] = (2 * Math.atan(Math.exp(my)) - Math.PI / 2) / DEG; }
for (let x = 0; x < OW; x++) colLon[x] = BBOX[0] + (BBOX[2] - BBOX[0]) * (x + 0.5) / OW;
const RAMP = [
  [-18, [3, 6, 22, 0.92]], [-12, [8, 14, 44, 0.88]], [-7, [30, 32, 90, 0.74]], [-4, [118, 64, 128, 0.56]],
  [-1.6, [236, 112, 88, 0.42]], [0, [255, 150, 80, 0.34]], [2.5, [255, 196, 120, 0.2]], [6, [255, 226, 180, 0.07]], [10, [255, 255, 255, 0]],
];
const LUT_MIN = -20, LUT_STEP = 0.05, LUT_N = Math.round(32 / LUT_STEP) + 1;
const LUT = new Uint8ClampedArray(LUT_N * 4);
for (let i = 0; i < LUT_N; i++) {
  const a = LUT_MIN + i * LUT_STEP;
  let c = a >= RAMP[RAMP.length - 1][0] ? RAMP[RAMP.length - 1][1] : RAMP[0][1];
  for (let k = 0; k < RAMP.length - 1; k++) if (a >= RAMP[k][0] && a < RAMP[k + 1][0]) {
    const u = (a - RAMP[k][0]) / (RAMP[k + 1][0] - RAMP[k][0]), A = RAMP[k][1], B = RAMP[k + 1][1];
    c = A.map((x, j) => x + (B[j] - x) * u); break;
  }
  LUT[i * 4] = c[0]; LUT[i * 4 + 1] = c[1]; LUT[i * 4 + 2] = c[2]; LUT[i * 4 + 3] = c[3] * 255;
}
const cosH = new Float64Array(OW);
function drawOverlay(sun) {
  const sd = Math.sin(sun.dec), cd = Math.cos(sun.dec), d = oimg.data;
  for (let x = 0; x < OW; x++) cosH[x] = Math.cos(sun.gha + colLon[x] * DEG);
  for (let y = 0; y < OH; y++) {
    const la = rowLat[y] * DEG, a1 = Math.sin(la) * sd, a2 = Math.cos(la) * cd;
    for (let x = 0; x < OW; x++) {
      const li = Math.min(LUT_N - 1, Math.max(0, Math.round((Math.asin(a1 + a2 * cosH[x]) / DEG - LUT_MIN) / LUT_STEP))) * 4;
      const o = (y * OW + x) * 4;
      d[o] = LUT[li]; d[o + 1] = LUT[li + 1]; d[o + 2] = LUT[li + 2]; d[o + 3] = LUT[li + 3];
    }
  }
  octx.putImageData(oimg, 0, 0);
}

// ---- map ----
// ---- population lights: custom WebGL layer, sunrise evaluated on the GPU per frame ----
const VS = `#version 300 es
in vec2 a_merc; in vec4 a_prop;
uniform mat4 u_matrix; uniform float u_T, u_C, u_sd, u_cd, u_zoom, u_px;
out float v_op; out vec3 v_col;
float lin(float x, float x0, float x1, float y0, float y1) { return mix(y0, y1, clamp((x - x0) / (x1 - x0), 0.0, 1.0)); }
void main() {
  float lon = a_prop.x, sl = a_prop.y, cl = a_prop.z, l = a_prop.w;
  float sr = u_C - 240.0 * lon - 240.0 * degrees(acos(clamp((${SIN_H0.toFixed(8)} - sl * u_sd) / (cl * u_cd), -1.0, 1.0)));
  float d = u_T - sr;
  float flash = d < 0.0 ? lin(d, -1.0, 0.0, 1.0, 1.6) : lin(d, 0.0, 150.0, 1.6, 1.0);
  float r4 = 0.15 + 0.07 * l, r7 = 0.25 + 0.16 * l, r10 = 1.2 + 0.6 * l;
  float r = (u_zoom < 7.0 ? lin(u_zoom, 4.0, 7.0, r4, r7) : lin(u_zoom, 7.0, 10.0, r7, r10)) * flash;
  float pre = l < 4.0 ? lin(l, 0.0, 4.0, 0.03, 0.12) : l < 7.0 ? lin(l, 4.0, 7.0, 0.12, 0.45) : lin(l, 7.0, 9.5, 0.45, 0.85);
  pre *= lin(d, -2400.0, -300.0, 1.0, 0.35); // city lights pale as the sky brightens
  v_op = d < -1.0 ? pre : d < 0.0 ? lin(d, -1.0, 0.0, pre, 0.75) : d < 90.0 ? lin(d, 0.0, 90.0, 0.75, 0.3) : lin(d, 90.0, 240.0, 0.3, 0.0);
  v_col = d < 0.0 ? mix(vec3(1.0, 0.761, 0.447), vec3(1.0, 0.941, 0.8), clamp(d + 1.0, 0.0, 1.0)) : mix(vec3(1.0, 0.941, 0.8), vec3(1.0, 0.847, 0.565), clamp(d / 200.0, 0.0, 1.0));
  gl_Position = v_op <= 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : u_matrix * vec4(a_merc, 0.0, 1.0);
  float size = 2.0 * r * u_px;
  v_op *= clamp(size * size, 0.0, 1.0) * clamp(exp2((u_zoom - 4.6) * 1.2), 0.3, 1.0) * lin(u_zoom, 5.0, 8.0, 1.0, 0.3); // dense sub-pixel lights would saturate
  gl_PointSize = max(size, 1.0);
}`;
const FS = `#version 300 es
precision mediump float;
in float v_op; in vec3 v_col; out vec4 o;
void main() {
  float q = length(gl_PointCoord - 0.5) * 2.0;
  float a = v_op * (1.0 - smoothstep(0.25, 1.0, q));
  o = vec4(v_col * a, a);
}`;
const lightsLayer = {
  id: 'lights', type: 'custom', renderingMode: '2d',
  onAdd(m, gl) {
    const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
    const pg = gl.createProgram();
    gl.attachShader(pg, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pg, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pg);
    this.pg = pg;
    this.u = Object.fromEntries(['u_matrix', 'u_T', 'u_C', 'u_sd', 'u_cd', 'u_zoom', 'u_px'].map((k) => [k, gl.getUniformLocation(pg, k)]));
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, mesh.verts, gl.STATIC_DRAW);
    const am = gl.getAttribLocation(pg, 'a_merc'), ap = gl.getAttribLocation(pg, 'a_prop');
    gl.enableVertexAttribArray(am); gl.vertexAttribPointer(am, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 4, gl.FLOAT, false, 24, 8);
    gl.bindVertexArray(null);
  },
  render(gl, args) {
    if (!D) return;
    gl.useProgram(this.pg);
    gl.uniformMatrix4fv(this.u.u_matrix, false, args.defaultProjectionData.mainMatrix);
    gl.uniform1f(this.u.u_T, T); gl.uniform1f(this.u.u_C, D.C); gl.uniform1f(this.u.u_sd, D.sd); gl.uniform1f(this.u.u_cd, D.cd);
    gl.uniform1f(this.u.u_zoom, map.getZoom()); gl.uniform1f(this.u.u_px, map.getPixelRatio());
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.POINTS, 0, mesh.n); gl.bindVertexArray(null);
  },
};

const dem = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp';
const style = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    ofm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    dem: { type: 'raster-dem', tiles: [dem], tileSize: 512, maxzoom: 12, encoding: 'terrarium', attribution: '<a href="https://mapterhorn.com/attribution" target="_blank">© Mapterhorn</a>（国土地理院 数値標高モデルを含む）' },
    demTerrain: { type: 'raster-dem', tiles: [dem], tileSize: 512, maxzoom: 11, encoding: 'terrarium' },
    twilight: { type: 'canvas', canvas: overlay, animate: false, coordinates: [[BBOX[0], BBOX[3]], [BBOX[2], BBOX[3]], [BBOX[2], BBOX[1]], [BBOX[0], BBOX[1]]] },
  },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#d4cdbd' } },
    { id: 'hillshade', type: 'hillshade', source: 'dem', paint: {
      'hillshade-method': 'basic', 'hillshade-exaggeration': 0.4, 'hillshade-illumination-anchor': 'map',
      'hillshade-illumination-direction': 120, 'hillshade-illumination-altitude': 10,
      'hillshade-shadow-color': '#3a4060', 'hillshade-highlight-color': '#fff1d6', 'hillshade-accent-color': '#2a2d48' } },
    { id: 'water', type: 'fill', source: 'ofm', 'source-layer': 'water', paint: { 'fill-color': '#4d7c9a' } },
    { id: 'twilight', type: 'raster', source: 'twilight', paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
    { id: 'place', type: 'symbol', source: 'ofm', 'source-layer': 'place', minzoom: 7.5,
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
      layout: { 'text-field': ['coalesce', ['get', 'name:ja'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 7.5, 12, 11, 15], 'text-letter-spacing': 0.05 },
      paint: { 'text-color': '#fff', 'text-halo-color': 'rgba(8,10,28,.9)', 'text-halo-width': 1.8, 'text-halo-blur': 0.4 } },
  ],
};
const map = new maplibregl.Map({
  container: 'map', style, bounds: [[123, 24.5], [146.2, 45.6]],
  fitBoundsOptions: { padding: { top: 190, bottom: 170, left: 12, right: 12 } },
  pitch: 48, maxBounds: [[88, -2], [192, 63]], maxPitch: 75, attributionControl: false, hash: false,
});
map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '人口: 総務省統計局 令和2年国勢調査' }), 'bottom-right');
map.once('load', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
map.touchZoomRotate.disableRotation();
if (innerWidth > innerHeight) {
  const c = map.getCenter(), z = map.getZoom();
  const fits = () => map.project([123.0, 24.45]).x >= 16 && map.project([145.8, 43.38]).x <= innerWidth - 16;
  for (let dz = 0.5; dz > 0; dz -= 0.1) {
    map.jumpTo({ zoom: z + dz, center: [c.lng + 1.2 * dz, c.lat - 1.6 * dz] });
    if (fits()) break;
    map.jumpTo({ zoom: z, center: c });
  }
}

const markers = CITIES.map((c) => {
  const el = document.createElement('div');
  el.className = 'city';
  el.innerHTML = '<div class="lbl"><span class="n"></span><span class="t"></span></div>';
  el.querySelector('.n').textContent = c.name;
  c.lbl = el.firstChild; c.t = el.querySelector('.t');
  new maplibregl.Marker({ element: el, anchor: 'left', offset: [-2, 0] }).setLngLat([c.lon, c.lat]).addTo(map);
  return c;
});

// ---- cranes ----
const birds = $('birds'), bctx = birds.getContext('2d');
let dpr = 1;
function resizeBirds() { dpr = Math.min(devicePixelRatio || 1, 2); birds.width = innerWidth * dpr; birds.height = innerHeight * dpr; }
addEventListener('resize', resizeBirds); resizeBirds();
const FORMATION = [[0, 0, 1.0, 0.0], [-120, 70, 0.9, 0.31], [-110, -80, 0.85, 0.57]];
function crane(ctx, x, y, s, ang, phase, rim, day) {
  const f = Math.cos(phase * 2 * Math.PI);
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(s, s);
  // pale cranes against the night sky, backlit silhouettes once the sky is bright
  const mixc = (a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * day)).join(',');
  const body = `rgba(${mixc([232, 226, 238], [16, 18, 34])},0.7)`, edge = `rgba(255,205,150,${0.55 * rim})`;
  ctx.fillStyle = body; ctx.strokeStyle = edge; ctx.lineWidth = 1.2 / s;
  const wing = (dy, shade) => {
    const k = f * dy;
    ctx.beginPath(); ctx.moveTo(12, -2);
    ctx.bezierCurveTo(16, -22 * k, 8, -48 * k, -2 + 4 * f, -74 * k);
    ctx.lineTo(-7, -70 * k); ctx.lineTo(-6, -64 * k); ctx.lineTo(-12, -63 * k); ctx.lineTo(-10, -57 * k); ctx.lineTo(-16, -54 * k);
    ctx.bezierCurveTo(-20, -38 * k, -22, -16 * k, -15, -1);
    ctx.closePath(); ctx.globalAlpha *= shade; ctx.fill(); ctx.stroke(); ctx.globalAlpha /= shade;
  };
  wing(-0.55, 0.7);
  ctx.beginPath(); ctx.ellipse(0, 0, 22, 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.lineCap = 'round'; ctx.strokeStyle = body;
  ctx.beginPath(); ctx.moveTo(18, -1); ctx.quadraticCurveTo(40, -5, 58, -6); ctx.lineWidth = 3.2; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(58, -6); ctx.lineTo(72, -5); ctx.lineWidth = 1.6; ctx.stroke();
  ctx.beginPath(); ctx.arc(59, -6.5, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-20, 1); ctx.lineTo(-62, 4); ctx.lineWidth = 1.8; ctx.stroke();
  ctx.lineWidth = 1.2 / s; ctx.strokeStyle = edge;
  wing(1, 1);
  ctx.restore();
}
let cranesOn = !reduceMotion, flocks = [], nextFlock = 0, flockSeq = 0, birdsDirty = false;
function spawnFlock(now) {
  const c = map.getCenter();
  const p0 = map.project(c), p1 = map.project([c.lng + 0.5, c.lat]);
  let ang = Math.atan2(p1.y - p0.y, p1.x - p0.x) - 0.45; // toward the rising sun, climbing
  const w = innerWidth, h = innerHeight, R = Math.hypot(w, h) / 2 + 160;
  const side = ((flockSeq++ * 0.618) % 1 - 0.5) * 0.5 * Math.min(w, h);
  const cx = w / 2 - Math.sin(ang) * side, cy = h / 2 + Math.cos(ang) * side;
  flocks.push({ t0: now, dur: 10000, x0: cx - Math.cos(ang) * R, y0: cy - Math.sin(ang) * R, x1: cx + Math.cos(ang) * R, y1: cy + Math.sin(ang) * R, ang });
}
function drawBirds(now, rim, day) {
  if (!flocks.length && !birdsDirty) return;
  bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, birds.width, birds.height);
  bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  birdsDirty = flocks.length > 0;
  const scale = clamp(Math.min(innerWidth, innerHeight) / 1000, 0.42, 0.8);
  flocks = flocks.filter((fl) => now - fl.t0 < fl.dur);
  for (const fl of flocks) {
    const u = (now - fl.t0) / fl.dur, x = fl.x0 + (fl.x1 - fl.x0) * u, y = fl.y0 + (fl.y1 - fl.y0) * u;
    const grow = scale * (0.8 + 0.4 * u), c = Math.cos(fl.ang), sn = Math.sin(fl.ang), sec = now / 1000;
    bctx.globalAlpha = smooth(0, 0.06, u) * (1 - smooth(0.92, 1, u));
    for (const [dx, dy, ss, ph] of FORMATION) {
      const bx = x + (dx * c - dy * sn) * grow, by = y + (dx * sn + dy * c) * grow + 6 * grow * Math.sin(sec * 2 + ph * 6);
      crane(bctx, bx, by, 0.7 * ss * grow, fl.ang, sec / 1.3 + ph, rim, day);
    }
  }
  bctx.globalAlpha = 1;
}

// ---- view update ----
let T = 0, playing = false, speed = 1, dirty = true, terrainOn = true;
function skyFor(alt) {
  const k = smooth(-10, 4, alt), warm = smooth(-8, -1, alt) * (1 - smooth(1, 8, alt));
  const mix = (a, b, u) => a.map((x, i) => Math.round(x + (b[i] - x) * u));
  const rgb = (c) => `rgb(${c.join(',')})`;
  const hor = mix(mix([18, 26, 70], [235, 220, 200], k), [255, 150, 105], warm * 0.85);
  return { 'sky-color': rgb(mix([5, 9, 28], [120, 160, 205], k)), 'horizon-color': rgb(hor), 'fog-color': rgb(hor), 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.6, 'atmosphere-blend': 0 };
}
let centerAlt = -10;
function render() {
  const sun = sunAt(T);
  drawOverlay(sun);
  const src = map.getSource('twilight'); src.play(); src.pause();
  const c = map.getCenter(), a = altAz(c.lat, c.lng, sun);
  centerAlt = a.alt;
  map.setPaintProperty('hillshade', 'hillshade-illumination-direction', a.az);
  map.setPaintProperty('hillshade', 'hillshade-illumination-altitude', clamp(a.alt + 22, 22, 45));
  if (terrainOn) map.setSky(skyFor(a.alt));
  $('clock').textContent = fmt(T);
  const n = awake(T);
  $('count').textContent = Math.round(n).toLocaleString('ja-JP');
  $('pct').textContent = `全人口の ${(100 * n / mesh.total).toFixed(n > 0 && n < mesh.total ? 1 : 0)}%`;
  const z = map.getZoom();
  for (const m of markers) m.lbl.style.opacity = z < m.minz ? 0 : T >= m.sr ? 1 : 0.78;
  $('slider').value = T;
  map.triggerRepaint();
}

function renderExtremes() {
  const by = (list, f) => list.reduce((a, b) => (f(b.sr, a.sr) ? b : a));
  const first = by(PLACES, (x, y) => x < y), last = by(PLACES, (x, y) => x > y), mainFirst = by(PLACES.filter((p) => p.main), (x, y) => x < y);
  const item = (k, p) => `<div class="x"><div class="k">${k}</div><div class="v">${p.name}<b class="num">${fmtRound(p.sr)}</b></div></div>`;
  $('extremes').innerHTML = item('最初', first) + item('本土で最初', mainFirst) + item('最後', last);
}

function applyDate(str, keepT = false) {
  popup?.remove();
  setDateParams(str);
  computeDay();
  const slider = $('slider');
  slider.min = D.start; slider.max = D.end; slider.step = 10;
  $('tStart').textContent = fmt(D.start); $('tEnd').textContent = fmt(D.end);
  for (const m of markers) m.t.textContent = fmtRound(m.sr);
  const wd = WEEK[new Date(Date.UTC(D.y, D.m - 1, D.d)).getUTCDay()];
  $('dateLabel').textContent = `${D.y}.${D.m}.${D.d}（${wd}）`;
  $('date').value = str;
  renderExtremes();
  T = keepT ? clamp(T, D.start, D.end) : D.start;
  dirty = true;
  syncUrl();
}

let urlTimer = 0;
function syncUrl() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    const u = new URL(location.href);
    u.searchParams.set('date', D.str);
    const sec = Math.round(T) % 60;
    if (!playing) u.searchParams.set('t', fmt(T).padStart(5, '0') + (sec ? ':' + String(sec).padStart(2, '0') : '')); else u.searchParams.delete('t');
    history.replaceState(null, '', u);
  }, 400);
}

function setPlaying(on) {
  playing = on;
  document.body.classList.toggle('playing', on);
  $('play').setAttribute('aria-label', on ? '一時停止' : '再生');
  if (on) {
    if (T >= D.end - 1) T = D.start;
    if (cranesOn) nextFlock = performance.now() + 1200;
  }
  syncUrl();
}

let last = performance.now(), lastRender = 0;
function frame(now) {
  const dt = Math.min(now - last, 100) / 1000;
  last = now;
  if (playing) {
    T += dt * speed * (D.end - D.start) / 40;
    if (T >= D.end) { T = D.end; setPlaying(false); }
    dirty = true;
    if (cranesOn && now >= nextFlock) { spawnFlock(now); nextFlock = now + 24000; }
  }
  if (dirty && now - lastRender > 33) { render(); dirty = false; lastRender = now; }
  if (cranesOn || birdsDirty) drawBirds(now, smooth(-6, 0, centerAlt), smooth(-5, 3, centerAlt));
  requestAnimationFrame(frame);
}

// ---- controls ----
$('play').addEventListener('click', () => setPlaying(!playing));
$('slider').addEventListener('input', (e) => { T = Number(e.target.value); dirty = true; if (playing) setPlaying(false); syncUrl(); });
const SPEEDS = [1, 2, 0.5];
$('speed').addEventListener('click', (e) => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; e.target.textContent = `×${speed}`; });
$('date').addEventListener('change', (e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) applyDate(e.target.value); });
$('b3d').addEventListener('click', (e) => {
  terrainOn = !terrainOn;
  e.target.setAttribute('aria-pressed', terrainOn);
  if (terrainOn) { map.setTerrain({ source: 'demTerrain', exaggeration: 1.6 }); map.setSky(skyFor(centerAlt)); if (map.getPitch() < 30) map.easeTo({ pitch: 55, duration: 1200 }); }
  else { map.setTerrain(null); map.easeTo({ pitch: 0, duration: 800 }); }
});
$('bcrane').setAttribute('aria-pressed', cranesOn);
$('bcrane').addEventListener('click', (e) => {
  cranesOn = !cranesOn;
  e.target.setAttribute('aria-pressed', cranesOn);
  if (!cranesOn) { flocks = []; birdsDirty = true; } else if (playing) nextFlock = performance.now() + 300;
});
$('binfo').addEventListener('click', () => $('info').showModal());
map.on('move', () => { dirty = true; });
let popup = null;
map.on('click', (e) => {
  const { lat, lng } = e.lngLat;
  const sr = exactSunrise(lat, lng);
  popup?.remove();
  popup = new maplibregl.Popup({ offset: 8 }).setLngLat(e.lngLat)
    .setHTML(`この地点の日の出 <b class="num">${fmt(sr)}</b><small>${D.y}年${D.m}月${D.d}日・海抜0mでの計算値</small>`).addTo(map);
});

// ---- start ----
const ready = Promise.all([loadMesh(), new Promise((r) => map.on('load', r))]);
ready.then(() => {
  map.addLayer(lightsLayer, 'place');
  if (terrainOn) map.setTerrain({ source: 'demTerrain', exaggeration: 1.6 });
  const q = params.get('date');
  const str = q && /^\d{4}-\d{2}-\d{2}$/.test(q) && q >= '1901-01-01' && q <= '2099-12-31' ? q : jstToday(1);
  applyDate(str);
  const qt = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(params.get('t') || '');
  if (qt) T = clamp(qt[1] * 3600 + qt[2] * 60 + Number(qt[3] || 0), D.start, D.end);
  render();
  $('loading').classList.add('done');
  window.app = { map, flocks: () => flocks.map((f) => ({ ...f, age: performance.now() - f.t0 })), get T() { return T; }, set T(v) { T = v; dirty = true; }, D: () => D, cities: () => CITIES.map((c) => [c.name, fmt(c.sr)]), places: () => PLACES.map((p) => [p.name, fmt(p.sr)]) };
  requestAnimationFrame(frame);
  if (!qt && !reduceMotion) setTimeout(() => setPlaying(true), 900);
  window.ready = true;
});
