{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------------- Tabs ---------------- */
const TABS = [
  {id:'proyek', t:'Proyek'}, {id:'geo', t:'Geodetik ⇄ Geosentrik'}, {id:'topo', t:'Toposentrik'},
  {id:'datum', t:'Transformasi Datum'}, {id:'zona', t:'Proyeksi & Zona'}, {id:'batch', t:'Banyak Titik'},
  {id:'valid', t:'Validasi'}, {id:'bantuan', t:'Bantuan'}
];
const tabsEl = $('tabs');
tabsEl.innerHTML = TABS.map(t => `<button role="tab" id="t-${t.id}" data-id="${t.id}" aria-selected="false">${esc(t.t)}</button>`).join('');

/* ---------------- State ---------------- */
const DEF = {pNama:'', pOp:'', ell:'WGS84', a:6378137, invF:298.257223563, fA:'dms', fN:'id', dS:5, dM:4,
  pts:[], tab:'proyek', f:{}, g:{dir:'fwd', m:'both', tol:'0.00001', name:'', lat:null, lon:null, h:'', X:'', Y:'', Z:''}, log:[]};
let S;
try { S = JSON.parse(localStorage.getItem('geotrans.v2')) || null; } catch(e) { S = null; }
S = Object.assign(structuredClone(DEF), S || {}); S.g = Object.assign(structuredClone(DEF.g), S.g || {});
const hot = window.claude?.hot;
function persist() {
  try { localStorage.setItem('geotrans.v2', JSON.stringify(S)); } catch(e) {}
}
hot?.snapshot?.(() => S);

/* ---------------- Formatting ---------------- */
function nf(x, dec, group) {
  if (!isFinite(x)) return '—';
  const loc = S.fN === 'id' ? 'id-ID' : 'en-US';
  return x.toLocaleString(loc, {minimumFractionDigits:dec, maximumFractionDigits:dec, useGrouping: group !== false && S.fN === 'id'});
}
const fm = x => nf(x, +S.dM);
function fAng(deg, kind, mode) {
  mode = mode || S.fA;
  if (!isFinite(deg)) return '—';
  if (mode === 'dec') return nf(deg, Math.max(+S.dS + 3, 8), false) + '°';
  const r = GT.decToDMS(deg, +S.dS);
  const body = `${r.d}° ${String(r.m).padStart(2,'0')}′ ${nf(r.s, +S.dS, false).padStart(+S.dS + 3,'0')}″`;
  if (kind === 'az') return body;
  if (kind === 'm') return (r.sign < 0 ? '−' : '+') + body;
  const hemi = kind === 'lat' ? (r.sign < 0 ? 'LS' : 'LU') : (r.sign < 0 ? 'BB' : 'BT');
  return `${body} ${hemi}`;
}
function parseNum(s) {
  if (s == null) return NaN;
  s = String(s).trim().replace(/\s| /g, '').replace(/^\+/, '').replace(/−/g,'-');
  if (!s) return NaN;
  const dots = (s.match(/\./g)||[]).length, commas = (s.match(/,/g)||[]).length;
  if (commas && dots) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g,'').replace(',', '.') : s.replace(/,/g,'');
  else if (commas === 1) s = s.replace(',', '.');
  else if (commas > 1) s = s.replace(/,/g, '');
  else if (dots > 1) s = s.replace(/\./g, '');
  return Number(s);
}

/* ---------------- Ellipsoid ---------------- */
const ellSel = $('pEll');
ellSel.innerHTML = Object.entries(GT.ELLIPSOIDS).map(([k,v]) => `<option value="${k}">${esc(v.nama)}</option>`).join('') + '<option value="CUSTOM">Custom (isi a dan 1/f)</option>';
function EL() { return GT.ellipsoid(+S.a, +S.invF); }
function ellName() { return S.ell === 'CUSTOM' ? 'Custom' : GT.ELLIPSOIDS[S.ell].nama; }
function renderEll() {
  ellSel.value = S.ell;
  $('pA').value = S.a; $('pF').value = S.invF;
  $('pA').readOnly = $('pF').readOnly = S.ell !== 'CUSTOM';
  const e = EL();
  $('pEllInfo').innerHTML = `b = ${nf(e.b,4)} m · f = 1/${nf(e.invF,9,false)}<br>e² = ${e.e2.toFixed(12)} · e′² = ${e.ep2.toFixed(12)}`;
  $('gEllHint').textContent = `Ellipsoid aktif: ${ellName()} (ubah di tab Proyek).`;
}

/* ---------------- Angle inputs ---------------- */
function angHTML(id, kind) {
  const hs = {lat:['LU','LS'], lon:['BT','BB'], m:['+','−'], az:['']}[kind];
  const ph = {lat:'-6.8315886', lon:'106.8411189', az:'139.738347', m:'0.703233'}[kind];
  return `<span class="dms"><input id="${id}D" inputmode="numeric" aria-label="derajat">°<input id="${id}M" inputmode="numeric" aria-label="menit">′<input id="${id}S" inputmode="decimal" aria-label="detik">″<select id="${id}Hm" aria-label="arah"${kind==='az'?' hidden':''}>${hs.map(h=>`<option>${h}</option>`).join('')}</select></span>
  <span class="dec"><input id="${id}X" inputmode="decimal" aria-label="derajat desimal" placeholder="${ph}">°</span>`;
}
$('gLat').innerHTML = angHTML('gLat','lat'); $('gLon').innerHTML = angHTML('gLon','lon');
$('gLat').dataset.ang = 'lat'; $('gLon').dataset.ang = 'lon';
document.querySelectorAll('.ang[data-ang]').forEach(el => { if (!el.innerHTML.trim()) el.innerHTML = angHTML(el.id, el.dataset.ang); });
const ANGS = [...document.querySelectorAll('.ang[data-ang]')].map(el => el.id);
function getAng(id) {
  if (S.fA === 'dec') return parseNum($(id+'X').value);
  const d = parseNum($(id+'D').value), m = parseNum($(id+'M').value || '0'), s = parseNum($(id+'S').value || '0');
  if (!isFinite(d)) return NaN;
  const neg = ['LS','BB','−'].includes($(id+'Hm').value) || /^\s*[-−]/.test($(id+'D').value);
  return GT.dmsToDec(Math.abs(d), m, s, neg ? -1 : 1);
}
function setAng(id, deg) {
  if (deg == null || !isFinite(deg)) { [id+'D',id+'M',id+'S',id+'X'].forEach(k => $(k).value=''); return; }
  const r = GT.decToDMS(deg, 6);
  $(id+'D').value = r.d; $(id+'M').value = r.m; $(id+'S').value = String(+r.s.toFixed(6)).replace('.', S.fN==='id'?',':'.');
  if ($(id+'Hm').options.length > 1) $(id+'Hm').selectedIndex = r.sign < 0 ? 1 : 0;
  $(id+'X').value = String(+deg.toFixed(10)).replace('.', S.fN==='id'?',':'.');
}

/* ---------------- Status & log ---------------- */
function status(msg, cls) {
  $('status').innerHTML = `<b class="${cls||''}">${esc(msg)}</b>`;
  const t = new Date(); const ts = t.toTimeString().slice(0,8);
  S.log.push(`${ts}  ${msg}`); if (S.log.length > 200) S.log.shift();
  $('logBox').textContent = S.log.slice().reverse().join('\n');
  persist();
}

/* ---------------- Map (SVG, garis pantai offline) ---------------- */
const POLYS = (window.COAST || []).map(p => {
  let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9; for (const [x,y] of p) { if(x<x1)x1=x; if(x>x2)x2=x; if(y<y1)y1=y; if(y>y2)y2=y; }
  return {p, b:[x1,y1,x2,y2]};
});
function makeMap(host) {
  host.innerHTML = `<svg aria-label="Peta"></svg><div class="ctl"><button aria-label="Perbesar">+</button><button aria-label="Perkecil">−</button><button aria-label="Paskan ke titik" title="Paskan ke titik">⤢</button></div><div class="att">Garis pantai: Natural Earth</div><div class="pos"></div>`;
  const svg = host.querySelector('svg'), pos = host.querySelector('.pos');
  const v = {cx:118, cy:-2.5, s:0, pts:[], hi:null, ex:{}};
  const W = () => host.clientWidth || 600, H = () => host.clientHeight || 300;
  const k = () => Math.cos(v.cy * Math.PI/180);
  const P = (lon,lat) => [W()/2 + (lon - v.cx)*v.s*k(), H()/2 - (lat - v.cy)*v.s];
  const U = (x,y) => [v.cx + (x - W()/2)/(v.s*k()), v.cy - (y - H()/2)/v.s];
  function fit(b) {
    const w = Math.max(b[2]-b[0], 0.6), h = Math.max(b[3]-b[1], 0.6);
    v.cx = (b[0]+b[2])/2; v.cy = (b[1]+b[3])/2;
    v.s = Math.min(W()/(w*k()*1.35), H()/(h*1.35));
  }
  function fitPts() {
    const p = v.pts.filter(q => isFinite(q.lat) && isFinite(q.lon));
    if (!p.length) return fit([94,-11.5,141.5,6.5]);
    fit([Math.min(...p.map(q=>q.lon)), Math.min(...p.map(q=>q.lat)), Math.max(...p.map(q=>q.lon)), Math.max(...p.map(q=>q.lat))]);
    if (p.length === 1) v.s = Math.min(v.s, Math.min(W(),H())/3.5);
  }
  function step(px) { const c=[0.01,0.02,0.05,0.1,0.2,0.25,0.5,1,2,5,10,15,30]; return c.find(x => x*px >= 80) || 30; }
  function draw() {
    if (!v.s) fitPts();
    const w = W(), h = H(); svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const [l0,t0] = U(0,0), [l1,b1] = U(w,h);
    let d = '';
    for (const q of POLYS) {
      if (q.b[2] < l0 || q.b[0] > l1 || q.b[3] < b1 || q.b[1] > t0) continue;
      let s = ''; for (let i=0;i<q.p.length;i++){ const [x,y]=P(q.p[i][0],q.p[i][1]); s += (i?'L':'M') + x.toFixed(1)+' '+y.toFixed(1); }
      d += s + 'Z';
    }
    let g = '', lab = '';
    const sx = step(v.s*k()), sy = step(v.s);
    const dg = s => s < 1 ? (s < 0.1 ? 2 : (s === 0.25 ? 2 : 1)) : 0;
    for (let i = Math.ceil(l0/sx); i*sx <= l1; i++) { const x = i*sx, [px] = P(x,0); g += `M${px.toFixed(1)} 0V${h}`; lab += `<text x="${px+3}" y="14">${Math.abs(x).toFixed(dg(sx))}°${x<0?'B':'T'}</text>`; }
    for (let i = Math.ceil(b1/sy); i*sy <= t0; i++) { const y = i*sy, [,py] = P(0,y); g += `M0 ${py.toFixed(1)}H${w}`; lab += `<text x="4" y="${py-3}">${Math.abs(y).toFixed(dg(sy))}°${y<0?'S':(y>0?'U':'')}</text>`; }
    const pts = v.pts.filter(q => isFinite(q.lat) && isFinite(q.lon)).map(q => {
      const [x,y] = P(q.lon,q.lat), on = q.name === v.hi;
      return `<g><circle cx="${x}" cy="${y}" r="${on?7:5}" fill="${on?'#e4572e':'#1f63c6'}" stroke="#fff" stroke-width="2"/><text x="${x+9}" y="${y+4}" class="pl">${esc(q.name||'')}</text></g>`;
    }).join('');
    const segs = (v.ex.segs || []).map(([a,b,c,d2]) => { const [x1,y1] = P(a,b), [x2,y2] = P(c,d2); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="sg"/>`; }).join('');
    const mers = (v.ex.mers || []).map(m => { const [x] = P(m.lon, 0); return `<line x1="${x}" y1="0" x2="${x}" y2="${h}" class="${m.cls||'mr'}"/><text x="${x+4}" y="${h-22}" class="ml">${esc(m.label||'')}</text>`; }).join('');
    svg.innerHTML = `<style>.sg{stroke:#e4572e;stroke-width:2;stroke-dasharray:5 4}.mr{stroke:#1f63c6;stroke-width:1.6}.mb{stroke:#e4572e;stroke-width:1.6;stroke-dasharray:6 4}.ml{font-weight:600;fill:var(--navy)}.gr{stroke:var(--grid);stroke-width:1;fill:none}.ld{fill:var(--land);stroke:var(--coast);stroke-width:.8}text{font:11px 'Instrument Sans',sans-serif;fill:var(--mute)}.pl{font-weight:700;fill:var(--ink);paint-order:stroke;stroke:var(--panel);stroke-width:3px}</style><path class="gr" d="${g}"/><path class="ld" d="${d}"/>${lab}${mers}${segs}${pts}`;
  }
  const [bp,bm,bf] = host.querySelectorAll('.ctl button');
  bp.onclick = () => { v.s *= 1.6; draw(); }; bm.onclick = () => { v.s /= 1.6; draw(); }; bf.onclick = () => { fitPts(); draw(); };
  host.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(); const [lo,la] = U(e.clientX-r.left, e.clientY-r.top); const f = e.deltaY < 0 ? 1.25 : 0.8; v.s *= f; const [lo2,la2] = U(e.clientX-r.left, e.clientY-r.top); v.cx += lo-lo2; v.cy += la-la2; draw(); }, {passive:false});
  let drag = null;
  svg.addEventListener('pointerdown', e => { drag = {x:e.clientX, y:e.clientY, cx:v.cx, cy:v.cy}; svg.setPointerCapture(e.pointerId); host.style.cursor='grabbing'; });
  svg.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect(); const [lo,la] = U(e.clientX-r.left, e.clientY-r.top);
    pos.textContent = `${la.toFixed(4)}°, ${lo.toFixed(4)}°`;
    if (!drag) return; v.cx = drag.cx - (e.clientX-drag.x)/(v.s*k()); v.cy = drag.cy + (e.clientY-drag.y)/v.s; draw();
  });
  svg.addEventListener('pointerup', () => { drag = null; host.style.cursor=''; });
  const mapRO = new ResizeObserver(() => draw()); mapRO.observe(host);
  return { set(pts, hi, refit, ex) { v.pts = pts; v.hi = hi; v.ex = ex || {}; if (refit) fitPts(); draw(); }, draw };
}
const mapP = makeMap($('mapP')), mapG = makeMap($('mapG')), mapT = makeMap($('mapT')), mapZ = makeMap($('mapZ')), mapB = makeMap($('mapB'));
const MAPS = [mapP, mapG, mapT, mapZ, mapB];

/* ---------------- Points list ---------------- */
function ptGeo(p) {   // hitung ulang turunan titik terhadap ellipsoid aktif
  const e = EL();
  if (p.kind === 'xyz') { const g = GT.bowring(e, p.X, p.Y, p.Z); return {...p, lat:GT.toDeg(g.phi), lon:GT.toDeg(g.lam), h:g.h}; }
  const c = GT.geodeticToGeocentric(e, GT.toRad(p.lat), GT.toRad(p.lon), p.h); return {...p, X:c.X, Y:c.Y, Z:c.Z};
}
function allPts() { return S.pts.map(ptGeo); }
function addPoint(p, quiet) {
  const i = S.pts.findIndex(q => q.name === p.name && p.name);
  if (i >= 0) S.pts[i] = p; else S.pts.push(p);
  if (!quiet) status(`Titik ${p.name || '(tanpa nama)'} disimpan ke daftar titik.`, 'ok');
  renderPts();
}
function renderPts() {
  const P = allPts();
  $('ptsTitle').textContent = `Daftar titik (${P.length}) — ellipsoid ${ellName()}`;
  $('ptsTbl').innerHTML = P.length ? `<table class="stack"><thead><tr><th>Nama</th><th>Lintang L</th><th>Bujur B</th><th>H (m)</th><th>X (m)</th><th>Y (m)</th><th>Z (m)</th><th>Masukan</th><th></th></tr></thead><tbody>${
    P.map((p,i) => `<tr><td class="t"><b>${esc(p.name||'—')}</b></td><td>${fAng(p.lat,'lat')}</td><td>${fAng(p.lon,'lon')}</td><td>${fm(p.h)}</td><td>${fm(p.X)}</td><td>${fm(p.Y)}</td><td>${fm(p.Z)}</td><td class="t">${p.kind==='xyz'?'XYZ':'Geodetik'}</td><td><button class="x" data-del="${i}" aria-label="Hapus ${esc(p.name||'')}">✕</button></td></tr>`).join('')
  }</tbody></table>` : `<p class="hint" style="padding:12px">Belum ada titik. Tempel CSV atau simpan hasil dari tab lain.</p>`;
  mapP.set(P, null, true);
  renderSummary(P); refreshPick();
  persist();
}
$('ptsTbl').addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (!b) return; const p = S.pts.splice(+b.dataset.del,1)[0]; status(`Titik ${p.name} dihapus.`); renderPts(); });
function renderSummary(P) {
  P = P || allPts(); const e = EL();
  const L = [
    `Operator    : Nurrokhman Eka Rengganandha (NRP 5016231004)`,
    `Tanggal     : ${new Date().toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'})}`,
    ``,
    `[Ellipsoid] ${ellName()}`,
    `  a        = ${e.a.toFixed(4)} m`,
    `  b        = ${e.b.toFixed(4)} m`,
    `  1/f      = ${e.invF}`,
    `  e²       = ${e.e2.toFixed(15)}`,
    `  e′²      = ${e.ep2.toFixed(15)}`,
    ``,
    `[Tampilan]  sudut ${S.fA==='dms'?'D° M′ S″':'desimal'}, angka ${S.fN==='id'?'Indonesia':'internasional'}`,
    `            ${S.dS} desimal detik, ${S.dM} desimal meter`,
    ``,
    `[Titik]     ${P.length} titik`,
    ...P.map((p,i) => `  ${String(i+1).padStart(2)}. ${(p.name||'—').padEnd(10)} ${p.kind==='xyz'?'XYZ ':'Geod'}  ${p.lat.toFixed(6).padStart(11)}  ${p.lon.toFixed(6).padStart(11)}`)
  ];
  $('summary').textContent = L.join('\n');
}
function csvPts() {
  const P = allPts();
  return ['nama,lintang_deg,bujur_deg,h_m,X_m,Y_m,Z_m,masukan,ellipsoid', ...P.map(p => [p.name, p.lat.toFixed(10), p.lon.toFixed(10), p.h.toFixed(4), p.X.toFixed(4), p.Y.toFixed(4), p.Z.toFixed(4), p.kind, ellName()].map(v => /[,"]/.test(v) ? `"${String(v).replace(/"/g,'""')}"` : v).join(','))].join('\n');
}
async function copyText(t, what) {
  try { await navigator.clipboard.writeText(t); status(`${what} disalin ke clipboard.`, 'ok'); }
  catch(e) { showText(what, t); }
}
const dlP = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function download(name, text) {
  const dl = await dlP;
  if (dl) { try { await dl.save({filename:name, data:text}); status(`${name} disimpan.`, 'ok'); } catch(e) { status('Unduhan dibatalkan. Gunakan tombol Salin.', 'warn'); } return; }
  try {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type:'text/csv'})); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); status(`Mengunduh ${name}. Jika tidak muncul, pakai tombol Salin.`);
  } catch(e) { showText(name, text); }
}
function dialog(title, html, onOk, okLabel) {
  $('dlgT').textContent = title;
  $('dlgB').innerHTML = html + `<div class="acts" style="justify-content:flex-end">${onOk?`<button class="btn pri" id="dlgOk">${esc(okLabel||'OK')}</button>`:''}<button class="btn" id="dlgX">Tutup</button></div>`;
  $('dlgX').onclick = () => $('dlg').close();
  if (onOk) $('dlgOk').onclick = () => { if (onOk() !== false) $('dlg').close(); };
  $('dlg').showModal();
}
function showText(title, t) { dialog(title, `<p class="hint">Salin teks di bawah ini (Ctrl+A, Ctrl+C).</p><textarea readonly>${esc(t)}</textarea>`); }

$('bClrPts').onclick = () => dialog('Hapus semua titik?', `<p class="hint">${S.pts.length} titik di daftar akan dihapus dari proyek ini.</p>`, () => { S.pts = []; status('Daftar titik dikosongkan.'); renderPts(); }, 'Hapus');
$('bCopyPts').onclick = () => copyText(csvPts(), 'CSV daftar titik');
$('bDlPts').onclick = () => download('daftar_titik.csv', csvPts());
$('bPaste').onclick = () => dialog('Tempel CSV titik', `<p class="hint">Satu titik per baris, dipisah koma, titik koma atau tab:<br><code>nama, lintang, bujur, h</code> (derajat desimal) atau <code>nama, X, Y, Z</code> (meter). Jenisnya dikenali otomatis dari besar angkanya. Baris berawalan # diabaikan.</p><textarea id="pasteT" placeholder="TDT-25, -6.831588614, 106.841118889, 815.563&#10;N.3001, -2678478.1137, 5706097.7083, -971323.2515"></textarea>`, () => {
  let n = 0, bad = 0;
  for (const ln of $('pasteT').value.split(/\r?\n/)) {
    if (!ln.trim() || ln.trim().startsWith('#')) continue;
    const c = splitRow(ln);
    if (c.length < 4) { bad++; continue; }
    const v = c.slice(1,4).map(parseNum);
    if (v.some(x => !isFinite(x))) { bad++; continue; }
    const xyz = Math.abs(v[0]) > 400 || Math.abs(v[1]) > 400;
    addPoint(xyz ? {name:c[0], kind:'xyz', X:v[0], Y:v[1], Z:v[2]} : {name:c[0], kind:'geod', lat:v[0], lon:v[1], h:v[2]}, true); n++;
  }
  status(`${n} titik diimpor${bad?`, ${bad} baris dilewati`:''}.`, bad?'warn':'ok'); renderPts();
}, 'Impor');

/* ---------------- Tab Geodetik <-> Geosentrik ---------------- */
let lastG = null;
function gReadUI() {
  S.g.dir = $('gFwd').checked ? 'fwd' : 'inv';
  S.g.m = $('gMb').checked ? 'bowring' : $('gMi').checked ? 'iteratif' : 'both';
  S.g.tol = $('gTol').value; S.g.name = $('gName').value;
  S.g.lat = getAng('gLat'); S.g.lon = getAng('gLon'); S.g.h = $('gH').value;
  S.g.X = $('gX').value; S.g.Y = $('gY').value; S.g.Z = $('gZ').value;
}
function gWriteUI() {
  $(S.g.dir === 'fwd' ? 'gFwd' : 'gInv').checked = true;
  $({bowring:'gMb', iteratif:'gMi', both:'gMk'}[S.g.m]).checked = true;
  $('gTol').value = S.g.tol; $('gName').value = S.g.name;
  setAng('gLat', S.g.lat); setAng('gLon', S.g.lon); $('gH').value = S.g.h;
  $('gX').value = S.g.X; $('gY').value = S.g.Y; $('gZ').value = S.g.Z;
  gMode();
}
function gMode() {
  const fwd = $('gFwd').checked;
  $('gInGeod').hidden = !fwd; $('gInXYZ').hidden = fwd; $('gMethPn').hidden = fwd;
}
const card = (lbl, val, sub) => `<div class="v"><span>${lbl}</span><b>${val}</b>${sub?`<i>${sub}</i>`:''}</div>`;
const sec = r => (r * GT.RHO_SEC);
function gRun() {
  gReadUI();
  const e = EL(), name = S.g.name.trim();
  $('gCmpPn').hidden = true;
  if (S.g.dir === 'fwd') {
    const lat = S.g.lat, lon = S.g.lon, h = parseNum(S.g.h || '0');
    if (!isFinite(lat) || !isFinite(lon) || !isFinite(h)) return status('Lintang, bujur atau tinggi belum lengkap / tidak valid.', 'warn');
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return status('Lintang harus di antara ±90° dan bujur di antara ±180°.', 'warn');
    const r = GT.geodeticToGeocentric(e, GT.toRad(lat), GT.toRad(lon), h);
    $('gResTitle').textContent = `Hasil — koordinat geosentrik ${name ? '· ' + name : ''}`;
    $('gRes').innerHTML = card('X', fm(r.X) + ' m') + card('Y', fm(r.Y) + ' m') + card('Z', fm(r.Z) + ' m');
    const back = GT.bowring(e, r.X, r.Y, r.Z);
    const L = [
      `METODE  : Hirvonen & Moritz (geodetik → geosentrik)`,
      `ELLIPSOID ${ellName()} : a = ${e.a} m, 1/f = ${e.invF}`,
      `          e² = ${e.e2.toFixed(15)}`,
      ``,
      `MASUKAN`,
      `  L = ${fAng(lat,'lat','dms')}  = ${lat.toFixed(10)}°  = ${GT.toRad(lat).toFixed(12)} rad`,
      `  B = ${fAng(lon,'lon','dms')}  = ${lon.toFixed(10)}°  = ${GT.toRad(lon).toFixed(12)} rad`,
      `  H = ${h.toFixed(4)} m`,
      ``,
      `1) N = a / √(1 − e² sin² L)`,
      `     sin L = ${r.langkah.sinL.toFixed(12)}`,
      `     N     = ${r.langkah.N.toFixed(4)} m`,
      `2) X = (N + H) cos L cos B = ${r.X.toFixed(4)} m`,
      `3) Y = (N + H) cos L sin B = ${r.Y.toFixed(4)} m`,
      `4) Z = [N(1 − e²) + H] sin L = ${r.Z.toFixed(4)} m`,
      ``,
      `KONTROL (hitung balik dengan Bowring)`,
      `  ΔL = ${sec(back.phi - GT.toRad(lat)).toExponential(2)}″   ΔB = ${sec(back.lam - GT.toRad(lon)).toExponential(2)}″   ΔH = ${((back.h - h)*1000).toExponential(2)} mm`,
      `  ${Math.abs(back.h - h) < 1e-6 ? 'OK — hasil konsisten.' : 'Periksa: selisih kontrol besar.'}`
    ];
    $('gSteps').textContent = L.join('\n');
    lastG = {name, kind:'geod', lat, lon, h, X:r.X, Y:r.Y, Z:r.Z};
    mapG.set([{name: name || 'Titik', lat, lon}], name || 'Titik', true);
    status(`Geodetik → geosentrik selesai${name?' untuk '+name:''}.`, 'ok');
  } else {
    const X = parseNum(S.g.X), Y = parseNum(S.g.Y), Z = parseNum(S.g.Z);
    if (![X,Y,Z].every(isFinite)) return status('X, Y atau Z belum lengkap / tidak valid.', 'warn');
    if (Math.hypot(X,Y,Z) < 1e5) return status('Titik terlalu dekat dengan pusat bumi; periksa satuan (meter).', 'warn');
    const tolS = parseNum(S.g.tol); const tol = (isFinite(tolS) && tolS > 0 ? tolS : 1e-5) / GT.RHO_SEC;
    const t0 = performance.now(); const b = GT.bowring(e, X, Y, Z); const tb = performance.now() - t0;
    const t1 = performance.now(); const it = GT.iterative(e, X, Y, Z, tol, 100); const ti = performance.now() - t1;
    const main = S.g.m === 'iteratif' ? it : b;
    const lat = GT.toDeg(main.phi), lon = GT.toDeg(main.lam), h = main.h;
    $('gResTitle').textContent = `Hasil — koordinat geodetik ${name ? '· ' + name : ''} (${S.g.m === 'iteratif' ? 'iteratif' : 'Bowring'})`;
    $('gRes').innerHTML = card('Lintang L (φ)', fAng(lat,'lat'), lat.toFixed(10) + '°') + card('Bujur B (λ)', fAng(lon,'lon'), lon.toFixed(10) + '°') + card('Tinggi H (h)', fm(h) + ' m');
    if (S.g.m === 'both') {
      $('gCmpPn').hidden = false;
      const dL = sec(it.phi - b.phi), dB = sec(it.lam - b.lam), dH = (it.h - b.h) * 1000;
      const dLmm = (it.phi - b.phi) * GT.radiusM(e, b.phi) * 1000;
      $('gCmp').innerHTML = `<table class="stack"><thead><tr><th>Metode</th><th>Lintang L</th><th>Bujur B</th><th>H (m)</th><th>Iterasi</th></tr></thead><tbody>
        <tr><td class="t">Bowring (langsung)</td><td>${fAng(GT.toDeg(b.phi),'lat')}</td><td>${fAng(GT.toDeg(b.lam),'lon')}</td><td>${fm(b.h)}</td><td>0</td></tr>
        <tr><td class="t">Iteratif (SKPP)</td><td>${fAng(GT.toDeg(it.phi),'lat')}</td><td>${fAng(GT.toDeg(it.lam),'lon')}</td><td>${fm(it.h)}</td><td>${it.iter.length}</td></tr>
        <tr><td class="t"><b>Selisih</b> (iteratif − Bowring)</td><td>${dL.toExponential(2)}″ <span class="hint">(${dLmm.toExponential(2)} mm)</span></td><td>${dB.toExponential(2)}″</td><td>${dH.toExponential(2)} mm</td><td></td></tr>
      </tbody></table>`;
    }
    const rt = GT.geodeticToGeocentric(e, main.phi, main.lam, main.h);
    const L = [
      `ELLIPSOID ${ellName()} : a = ${e.a} m, b = ${e.b.toFixed(4)} m`,
      `          e² = ${e.e2.toFixed(15)}   e′² = ${e.ep2.toFixed(15)}`,
      `MASUKAN  X = ${X.toFixed(4)} m   Y = ${Y.toFixed(4)} m   Z = ${Z.toFixed(4)} m`,
      ``
    ];
    if (S.g.m !== 'iteratif') L.push(
      `── BOWRING (langsung) ─────────────────────────────`,
      `1) p = √(X² + Y²)            = ${b.langkah.p.toFixed(4)} m`,
      `2) θ = tan⁻¹(aZ / bp)        = ${GT.toDeg(b.langkah.theta).toFixed(10)}°`,
      `3) L = tan⁻¹[(Z + e′² b sin³θ) / (p − e² a cos³θ)]`,
      `     = ${GT.toDeg(b.phi).toFixed(10)}°  = ${fAng(GT.toDeg(b.phi),'lat','dms')}`,
      `4) B = tan⁻¹(Y / X)          = ${GT.toDeg(b.lam).toFixed(10)}°  = ${fAng(GT.toDeg(b.lam),'lon','dms')}`,
      `5) N = a / √(1 − e² sin² L)  = ${b.langkah.N.toFixed(4)} m`,
      `6) H = p / cos L − N         = ${b.h.toFixed(4)} m`,
      `   waktu hitung ${tb.toFixed(3)} ms`, ``);
    if (S.g.m !== 'bowring') L.push(
      `── ITERATIF (langkah 1–7 SKPP) ────────────────────`,
      `1) B  = tan⁻¹(Y/X)            = ${GT.toDeg(it.lam).toFixed(10)}°`,
      `2) p  = √(X² + Y²)            = ${it.langkah.p.toFixed(4)} m`,
      `3) L̂₀ = tan⁻¹[Z/p · (1 − e²)⁻¹] = ${GT.toDeg(it.iter[0].phiHat).toFixed(10)}°`,
      `4–7) ulangi: N̂ = a/√(1 − e² sin² L̂), Ĥ = p/cos L̂ − N̂,`,
      `     L = tan⁻¹[Z/p · (1 − e² N̂/(N̂ + Ĥ))⁻¹] sampai |L − L̂| < ${(tol*GT.RHO_SEC).toExponential(1)}″`,
      ``,
      `  it          L̂ (°)            N̂ (m)           Ĥ (m)        ΔL (″)`,
      ...it.iter.map(q => `  ${String(q.i).padStart(2)}  ${GT.toDeg(q.phiHat).toFixed(10).padStart(15)}  ${q.N.toFixed(4).padStart(14)}  ${q.h.toFixed(4).padStart(12)}  ${sec(q.d).toExponential(3).padStart(11)}`),
      ``,
      `  Konvergen setelah ${it.iter.length} iterasi → L = ${fAng(GT.toDeg(it.phi),'lat','dms')}, H = ${it.h.toFixed(4)} m`,
      `  waktu hitung ${ti.toFixed(3)} ms`, ``);
    L.push(
      `KONTROL (hitung maju dari hasil, Hirvonen & Moritz)`,
      `  ΔX = ${((rt.X - X)*1000).toExponential(2)} mm   ΔY = ${((rt.Y - Y)*1000).toExponential(2)} mm   ΔZ = ${((rt.Z - Z)*1000).toExponential(2)} mm`,
      `  ${Math.max(Math.abs(rt.X-X),Math.abs(rt.Y-Y),Math.abs(rt.Z-Z)) < 1e-6 ? 'OK — hasil konsisten.' : 'Periksa: selisih kontrol besar.'}`);
    $('gSteps').textContent = L.join('\n');
    lastG = {name, kind:'xyz', X, Y, Z, lat, lon, h};
    mapG.set([{name: name || 'Titik', lat, lon}], name || 'Titik', true);
    status(`Geosentrik → geodetik selesai${name?' untuk '+name:''} (${S.g.m === 'both' ? 'Bowring & iteratif' : S.g.m}).`, 'ok');
  }
  persist();
}
$('gRun').onclick = gRun;
$('gFwd').onchange = $('gInv').onchange = () => { gMode(); gReadUI(); persist(); };
$('gSwap').onclick = () => {
  if (!lastG) return status('Belum ada hasil untuk dibalik.', 'warn');
  const dot = v => String(+v.toFixed(4)).replace('.', S.fN==='id'?',':'.');
  if (lastG.kind === 'geod') { $('gInv').checked = true; $('gX').value = dot(lastG.X); $('gY').value = dot(lastG.Y); $('gZ').value = dot(lastG.Z); }
  else { $('gFwd').checked = true; setAng('gLat', lastG.lat); setAng('gLon', lastG.lon); $('gH').value = dot(lastG.h); }
  gMode(); gRun();
};
$('gCopy').onclick = () => {
  if (!lastG) return status('Belum ada hasil untuk disalin.', 'warn');
  const g = lastG;
  copyText(`nama,lintang_deg,bujur_deg,h_m,X_m,Y_m,Z_m\n${g.name},${g.lat.toFixed(10)},${g.lon.toFixed(10)},${g.h.toFixed(4)},${g.X.toFixed(4)},${g.Y.toFixed(4)},${g.Z.toFixed(4)}\n\n${$('gSteps').textContent}`, 'Hasil dan langkah perhitungan');
};
$('gSave').onclick = () => {
  if (!lastG) return status('Belum ada hasil untuk disimpan.', 'warn');
  const g = lastG, nm = g.name || `Titik ${S.pts.length + 1}`;
  addPoint(g.kind === 'xyz' ? {name:nm, kind:'xyz', X:g.X, Y:g.Y, Z:g.Z} : {name:nm, kind:'geod', lat:g.lat, lon:g.lon, h:g.h});
};

/* =====================================================================
   PEMBANTU UMUM UNTUK TAB LANJUTAN
   ===================================================================== */
const num = id => parseNum($(id).value);
const chk = id => $(id).checked;
const f4 = (x, d) => isFinite(x) ? x.toFixed(d == null ? 4 : d) : '—';
const mm = x => isFinite(x) ? (x * 1000).toFixed(3) : '—';
const sgn = x => (x < 0 ? '−' : '+') + Math.abs(x);
const dotted = v => String(v).replace('.', S.fN === 'id' ? ',' : '.');
function splitRow(ln) {                // koma (desimal titik) atau titik koma/tab (desimal koma boleh)
  return (/[;\t]/.test(ln) ? ln.split(/[;\t]/) : ln.split(',')).map(c => c.trim());
}
function mtx(M, dec, pad) {
  return M.map(r => '  [ ' + r.map(v => (v >= 0 ? ' ' : '') + v.toFixed(dec)).map(t => t.padStart(pad || dec + 4)).join('  ') + ' ]').join('\n');
}
function setNum(id, v, d) { $(id).value = v == null || v === '' ? '' : dotted(+(+v).toFixed(d == null ? 6 : d)); }
function ellOpts() { return Object.entries(GT.ELLIPSOIDS).map(([k, v]) => `<option value="${k}">${esc(v.nama)}</option>`).join(''); }
document.querySelectorAll('.ellsel').forEach(s => s.innerHTML = ellOpts());
const ELx = k => GT.ellipsoid(GT.ELLIPSOIDS[k].a, GT.ELLIPSOIDS[k].invF);
const tbl = (head, rows, cls) => `<table class="${cls || 'stack'}"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${i === 0 ? ' class="t"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

/* ----- penyimpanan isian tab lanjutan (berdasarkan id) ----- */
const FIELD_TABS = ['v-topo', 'v-datum', 'v-zona', 'v-batch', 'v-valid'];
function fieldEls() { return FIELD_TABS.flatMap(t => [...$(t).querySelectorAll('input[id],select[id],textarea[id]')]).filter(e => !e.classList.contains('np')); }
function saveField(e) { if (!e.id || e.classList.contains('np')) return; S.f[e.id] = (e.type === 'radio' || e.type === 'checkbox') ? e.checked : e.value; persist(); }
FIELD_TABS.forEach(t => { $(t).addEventListener('input', ev => saveField(ev.target)); $(t).addEventListener('change', ev => { if (ev.target.type === 'radio') document.querySelectorAll(`input[name="${ev.target.name}"]`).forEach(saveField); else saveField(ev.target); }); });
function restoreFields() {
  for (const e of fieldEls()) if (e.id in S.f) { if (e.type === 'radio' || e.type === 'checkbox') e.checked = !!S.f[e.id]; else e.value = S.f[e.id]; }
}
function saveAll() { fieldEls().forEach(e => S.f[e.id] = (e.type === 'radio' || e.type === 'checkbox') ? e.checked : e.value); persist(); }

/* ----- pilih titik dari daftar ----- */
function refreshPick() {
  const P = allPts();
  document.querySelectorAll('.ptpick').forEach(sel => {
    const keep = sel.value;
    sel.innerHTML = `<option value="">${P.length ? '— pilih titik —' : '(daftar titik kosong)'}</option>` + P.map((p, i) => `<option value="${i}">${esc(p.name || 'Titik ' + (i + 1))}</option>`).join('');
    if (keep && +keep < P.length) sel.value = keep;
  });
  const n = P.length;
  $('bSrc').innerHTML = `Daftar titik proyek berisi <b>${n}</b> titik (ellipsoid ${esc(ellName())}).` + (n ? '' : ' Tempel CSV di tab Proyek atau simpan hasil dari tab lain.');
}

/* ----- kunjungan pertama: hitung ulang isian yang tersimpan ----- */
const visited = {};
function firstVisit(id) {
  if (visited[id]) return; visited[id] = 1;
  const has = (...ks) => ks.some(k => typeof S.f[k] === 'string' && S.f[k].trim() !== '');
  try {
    if (id === 'topo' && has('tALatD', 'tALatX')) tRun(true);
    if (id === 'datum') { if (has('dtx', 'dX', 'dLatD', 'dLatX')) dRun(true); if (has('dData')) dEstRun(true); }
    if (id === 'zona' && has('zLatD', 'zLatX', 'zX', 'zE')) zRun(true);
    if (id === 'batch') { bMode(); }
    if (id === 'valid') { if ($('vA').value.trim() && $('vB').value.trim()) vRun(true); }
  } catch (e) { status('Gagal memuat ulang: ' + e.message, 'warn'); }
}
function rerunAll() { try { if (visited.topo) tRun(true); if (visited.datum) dRun(true); if (visited.zona) zRun(true); } catch (e) {} }

/* =====================================================================
   TAB TOPOSENTRIK
   ===================================================================== */
let lastT = null;
function tMode() {
  const fwd = chk('tFwd');
  $('tBpn').hidden = !fwd; $('tMpn').hidden = fwd;
  $('tBgeodF').hidden = !chk('tBgeod'); $('tBxyzF').hidden = chk('tBgeod');
  $('tMpolF').hidden = !chk('tMpol'); $('tMenuF').hidden = chk('tMpol');
  document.querySelectorAll('.tEll').forEach(p => p.textContent = `Ellipsoid aktif: ${ellName()} (ubah di tab Proyek).`);
}
['tFwd', 'tInv', 'tBgeod', 'tBxyz', 'tMpol', 'tMenu'].forEach(id => $(id).addEventListener('change', tMode));
function tRun(quiet) {
  const e = EL();
  const lat = getAng('tALat'), lon = getAng('tALon'), h = parseNum($('tAh').value || '0');
  if (![lat, lon, h].every(isFinite)) return quiet || status('Koordinat titik acuan A belum lengkap.', 'warn');
  const A = {phi: GT.toRad(lat), lam: GT.toRad(lon), h}, nA = $('tAname').value.trim() || 'A';
  const XA = GT.geodeticToGeocentric(e, A.phi, A.lam, h);
  const L = [`ELLIPSOID ${ellName()} : a = ${e.a} m, 1/f = ${e.invF}`, ``,
    `TITIK ACUAN ${nA}`, `  L = ${fAng(lat, 'lat', 'dms')}   B = ${fAng(lon, 'lon', 'dms')}   H = ${f4(h)} m`,
    `  X_A = ${f4(XA.X)}   Y_A = ${f4(XA.Y)}   Z_A = ${f4(XA.Z)} m   (N_A = ${f4(XA.langkah.N)} m)`, ``];
  const R = GT.rotENU(A.phi, A.lam);
  if (chk('tFwd')) {
    let XB, nB = $('tBname').value.trim() || 'B', gB;
    if (chk('tBgeod')) {
      const la = getAng('tBLat'), lo = getAng('tBLon'), hb = parseNum($('tBh').value || '0');
      if (![la, lo, hb].every(isFinite)) return quiet || status('Koordinat titik target B belum lengkap.', 'warn');
      const c = GT.geodeticToGeocentric(e, GT.toRad(la), GT.toRad(lo), hb); XB = [c.X, c.Y, c.Z]; gB = {lat: la, lon: lo, h: hb};
      L.push(`TITIK TARGET ${nB}`, `  L = ${fAng(la, 'lat', 'dms')}   B = ${fAng(lo, 'lon', 'dms')}   H = ${f4(hb)} m`);
    } else {
      XB = ['tBX', 'tBY', 'tBZ'].map(num);
      if (!XB.every(isFinite)) return quiet || status('X, Y, Z titik target B belum lengkap.', 'warn');
      const g = GT.bowring(e, ...XB); gB = {lat: GT.toDeg(g.phi), lon: GT.toDeg(g.lam), h: g.h};
      L.push(`TITIK TARGET ${nB}`);
    }
    const r = GT.geocentricToTopocentric(e, A, XB);
    L.push(`  X_B = ${f4(XB[0])}   Y_B = ${f4(XB[1])}   Z_B = ${f4(XB[2])} m`, ``,
      `1) Vektor A→B (geosentrik)`, `   ΔX = ${f4(r.d[0])}   ΔY = ${f4(r.d[1])}   ΔZ = ${f4(r.d[2])} m`, ``,
      `2) Matriks rotasi R(L_A, B_A)`, mtx(R, 10, 14), ``,
      `3) [E N U]ᵀ = R · [ΔX ΔY ΔZ]ᵀ`, `   E = ${f4(r.E)} m`, `   N = ${f4(r.N)} m`, `   U = ${f4(r.U)} m`, ``,
      `4) Besaran polar`, `   S  = √(E² + N² + U²)  = ${f4(r.S)} m`, `   Sh = √(E² + N²)       = ${f4(r.Sh)} m`,
      `   Az = tan⁻¹(E / N)     = ${fAng(GT.toDeg(r.Az), 'az', 'dms')}  (${GT.toDeg(r.Az).toFixed(8)}°)`,
      `   m  = tan⁻¹(U / Sh)    = ${fAng(GT.toDeg(r.m), 'm', 'dms')}  (${GT.toDeg(r.m).toFixed(8)}°)`,
      `   z  = 90° − m          = ${fAng(GT.toDeg(r.z), 'az', 'dms')}`);
    const back = GT.topocentricToGeocentric(e, A, r.E, r.N, r.U);
    L.push(``, `KONTROL (ENU → geosentrik):  ΔX = ${mm(back.X - XB[0])} mm  ΔY = ${mm(back.Y - XB[1])} mm  ΔZ = ${mm(back.Z - XB[2])} mm`);
    $('tResTitle').textContent = `Hasil — koordinat toposentrik ${nB} terhadap ${nA}`;
    $('tRes').innerHTML = card('E (timur)', fm(r.E) + ' m') + card('N (utara)', fm(r.N) + ' m') + card('U (atas)', fm(r.U) + ' m') +
      card('Azimut Az', fAng(GT.toDeg(r.Az), 'az'), GT.toDeg(r.Az).toFixed(8) + '°') + card('Sudut miring m', fAng(GT.toDeg(r.m), 'm'), 'zenit z = ' + fAng(GT.toDeg(r.z), 'az')) +
      card('Jarak miring S', fm(r.S) + ' m', 'jarak datar ' + fm(r.Sh) + ' m');
    lastT = {kind: 'fwd', nA, nB, ...r, B: gB, XB};
    mapT.set([{name: nA, lat, lon}, {name: nB, lat: gB.lat, lon: gB.lon}], nB, true, {segs: [[lon, lat, gB.lon, gB.lat]]});
    quiet || status(`Toposentrik ${nB} terhadap ${nA} selesai.`, 'ok');
  } else {
    let E, N, U; const k = parseNum($('tK').value || '1'), nB = $('tMname').value.trim() || 'B';
    if (chk('tMpol')) {
      const Az = getAng('tAz'), m = getAng('tM'), Sd = num('tS');
      if (![Az, m, Sd].every(isFinite)) return quiet || status('Azimut, sudut miring atau jarak belum lengkap.', 'warn');
      ({E, N, U} = GT.polarToENU(GT.toRad(Az), GT.toRad(m), Sd));
      L.push(`UKURAN A→B: Az = ${fAng(Az, 'az', 'dms')}   m = ${fAng(m, 'm', 'dms')}   S = ${f4(Sd)} m`, ``,
        `1) Koordinat toposentrik B`, `   E_B = S cos m sin Az = ${f4(E)} m`, `   N_B = S cos m cos Az = ${f4(N)} m`, `   U_B = S sin m        = ${f4(U)} m`, ``);
    } else {
      [E, N, U] = ['tE', 'tN', 'tU'].map(num);
      if (![E, N, U].every(isFinite)) return quiet || status('E, N, U belum lengkap.', 'warn');
      L.push(`TOPOSENTRIK B: E = ${f4(E)}   N = ${f4(N)}   U = ${f4(U)} m`, ``);
    }
    const r = GT.topocentricToGeocentric(e, A, E, N, U, isFinite(k) ? k : 1), g = GT.bowring(e, r.X, r.Y, r.Z);
    L.push(`2) Matriks Rᵀ(L_A, B_A)`, mtx(r.RT, 10, 14), ``,
      `3) [X Y Z]ᵀ_B = k · Rᵀ · [E N U]ᵀ + [X Y Z]ᵀ_A      (k = ${k})`,
      `   Rᵀ·ENU = [ ${f4(r.r[0])}  ${f4(r.r[1])}  ${f4(r.r[2])} ]`,
      `   X_B = ${f4(r.X)} m`, `   Y_B = ${f4(r.Y)} m`, `   Z_B = ${f4(r.Z)} m`, ``,
      `4) Geodetik B (Bowring)`, `   L_B = ${fAng(GT.toDeg(g.phi), 'lat', 'dms')}`, `   B_B = ${fAng(GT.toDeg(g.lam), 'lon', 'dms')}`, `   H_B = ${f4(g.h)} m`);
    const back = GT.geocentricToTopocentric(e, A, [r.X, r.Y, r.Z]);
    L.push(``, `KONTROL (geosentrik → ENU): ΔE = ${mm(back.E - E * k)} mm  ΔN = ${mm(back.N - N * k)} mm  ΔU = ${mm(back.U - U * k)} mm`);
    $('tResTitle').textContent = `Hasil — koordinat ${nB} dari titik acuan ${nA}`;
    $('tRes').innerHTML = card('X', fm(r.X) + ' m') + card('Y', fm(r.Y) + ' m') + card('Z', fm(r.Z) + ' m') +
      card('Lintang L', fAng(GT.toDeg(g.phi), 'lat'), GT.toDeg(g.phi).toFixed(10) + '°') + card('Bujur B', fAng(GT.toDeg(g.lam), 'lon'), GT.toDeg(g.lam).toFixed(10) + '°') + card('Tinggi H', fm(g.h) + ' m', `E ${fm(E)} · N ${fm(N)} · U ${fm(U)} m`);
    lastT = {kind: 'inv', nA, nB, X: r.X, Y: r.Y, Z: r.Z, lat: GT.toDeg(g.phi), lon: GT.toDeg(g.lam), h: g.h, E, N, U};
    mapT.set([{name: nA, lat, lon}, {name: nB, lat: lastT.lat, lon: lastT.lon}], nB, true, {segs: [[lon, lat, lastT.lon, lastT.lat]]});
    quiet || status(`Koordinat ${nB} dari ${nA} selesai.`, 'ok');
  }
  $('tSteps').textContent = L.join('\n');
}
$('tRun').onclick = () => tRun();
$('tSave').onclick = () => {
  if (!lastT) return status('Belum ada hasil.', 'warn');
  if (lastT.kind === 'inv') addPoint({name: lastT.nB, kind: 'xyz', X: lastT.X, Y: lastT.Y, Z: lastT.Z});
  else addPoint({name: lastT.nB, kind: 'xyz', X: lastT.XB[0], Y: lastT.XB[1], Z: lastT.XB[2]});
};
$('tCopy').onclick = () => lastT ? copyText($('tSteps').textContent, 'Hasil toposentrik') : status('Belum ada hasil.', 'warn');

/* =====================================================================
   TAB TRANSFORMASI DATUM
   ===================================================================== */
const PRESETS = [
  {id:'', label:'— Custom / isi sendiri —'},
  {id:'agd', label:'AGD84 → GDA94 (Geoscience Australia, materi)', model:'bw', conv:'CF', eA:'ANS', eB:'GRS80', p:{tx:-117.763, ty:-51.510, tz:139.061, rx:-0.292, ry:-0.443, rz:-0.277, ds:-0.191}},
  {id:'id74a', label:'ID74 → WGS 84 (EPSG, 3 parameter)', model:'3p', conv:'CF', eA:'ID74', eB:'WGS84', p:{tx:-24, ty:-15, tz:5, rx:0, ry:0, rz:0, ds:0}},
  {id:'id74c', label:'ID74 → WGS 84 (EPSG, 7 parameter, Coordinate Frame)', model:'bw', conv:'CF', eA:'ID74', eB:'WGS84', p:{tx:-1.977, ty:-13.06, tz:-9.993, rx:-0.364, ry:-0.254, rz:-0.689, ds:-1.037}},
  {id:'id74b', label:'ID74 → WGS 84 (EPSG, 7 parameter, Position Vector)', model:'bw', conv:'PV', eA:'ID74', eB:'WGS84', p:{tx:2.691, ty:-14.757, tz:4.724, rx:0, ry:0, rz:0.774, ds:-0.6}},
  {id:'dgn', label:'DGN95 → WGS 84 (identik, 0 parameter)', model:'3p', conv:'CF', eA:'GRS80', eB:'WGS84', p:{tx:0, ty:0, tz:0, rx:0, ry:0, rz:0, ds:0}}
];
$('dPreset').innerHTML = PRESETS.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join('');
const PK = ['tx', 'ty', 'tz', 'rx', 'ry', 'rz', 'ds'];
function applyPreset(id) {
  const p = PRESETS.find(x => x.id === id); if (!p || !p.p) return;
  PK.forEach(k => setNum('d' + k, p.p[k], 6)); $('dModel').value = p.model; $(p.conv === 'PV' ? 'dPV' : 'dCF').checked = true;
  $('dRfull').checked = true; $('dDir').value = 'fwd'; $('dEA').value = p.eA; $('dEB').value = p.eB; dMode(); saveAll();
}
$('dPreset').onchange = () => { applyPreset($('dPreset').value); status('Preset parameter dimuat: ' + $('dPreset').selectedOptions[0].textContent); dRun(true); };
function dMode() {
  document.body.classList.toggle('d-est', chk('dEst'));
  $('dMBf').hidden = $('dModel').value !== 'mb';
  ['drx', 'dry', 'drz', 'dds'].forEach(id => $(id).disabled = $('dModel').value === '3p');
  $('dIxyzF').hidden = !chk('dIxyz'); $('dIgeodF').hidden = chk('dIxyz');
}
['dApply', 'dEst', 'dIxyz', 'dIgeod'].forEach(id => $(id).addEventListener('change', dMode));
$('dModel').addEventListener('change', dMode);
function readParams() {
  const p = {}; PK.forEach(k => p[k] = parseNum($('d' + k).value || '0'));
  p.x0 = parseNum($('dx0').value || '0'); p.y0 = parseNum($('dy0').value || '0'); p.z0 = parseNum($('dz0').value || '0');
  return p;
}
function readOpts() { return {model: $('dModel').value, conv: chk('dPV') ? 'PV' : 'CF', small: chk('dRsmall'), dir: $('dDir').value}; }
let lastD = null;
function dRun(quiet) {
  const p = readParams(), o = readOpts();
  if (PK.some(k => !isFinite(p[k]))) return quiet || status('Ada parameter yang tidak valid.', 'warn');
  const rev = o.dir !== 'fwd';
  const kIn = rev ? $('dEB').value : $('dEA').value, kOut = rev ? $('dEA').value : $('dEB').value;
  const eIn = ELx(kIn), eOut = ELx(kOut), name = $('dName').value.trim() || 'Titik';
  let Xin, gIn = null;
  if (chk('dIxyz')) { Xin = ['dX', 'dY', 'dZ'].map(num); if (!Xin.every(isFinite)) return quiet || status('X, Y, Z titik belum lengkap.', 'warn'); }
  else {
    const la = getAng('dLat'), lo = getAng('dLon'), h = parseNum($('dH').value || '0');
    if (![la, lo, h].every(isFinite)) return quiet || status('Koordinat geodetik titik belum lengkap.', 'warn');
    const c = GT.geodeticToGeocentric(eIn, GT.toRad(la), GT.toRad(lo), h); Xin = [c.X, c.Y, c.Z]; gIn = {lat: la, lon: lo, h};
  }
  if (!gIn) { const g = GT.bowring(eIn, ...Xin); gIn = {lat: GT.toDeg(g.phi), lon: GT.toDeg(g.lam), h: g.h}; }
  const r = GT.helmert(Xin, p, o), Xo = r.X, go = GT.bowring(eOut, ...Xo);
  const lat2 = GT.toDeg(go.phi), lon2 = GT.toDeg(go.lam);
  const dX = Xo.map((v, i) => v - Xin[i]), dmag = Math.hypot(...dX);
  const dLs = (lat2 - gIn.lat) * 3600, dBs = (lon2 - gIn.lon) * 3600;
  $('dResTitle').textContent = `Hasil — ${name} pada datum ${rev ? 'A (asal)' : 'B (tujuan)'} · ${GT.ELLIPSOIDS[kOut].nama}`;
  $('dRes').innerHTML = card('X′', fm(Xo[0]) + ' m', 'ΔX = ' + fm(dX[0]) + ' m') + card('Y′', fm(Xo[1]) + ' m', 'ΔY = ' + fm(dX[1]) + ' m') + card('Z′', fm(Xo[2]) + ' m', 'ΔZ = ' + fm(dX[2]) + ' m') +
    card('Lintang L′', fAng(lat2, 'lat'), `ΔL = ${nf(dLs, 4, false)}″`) + card('Bujur B′', fAng(lon2, 'lon'), `ΔB = ${nf(dBs, 4, false)}″`) + card('Tinggi H′', fm(go.h) + ' m', `|ΔXYZ| = ${fm(dmag)} m`);
  /* tabel varian */
  const variants = o.model === '3p' ? [['3 parameter', {...o}]] : [
    ['Coordinate Frame, matriks penuh', {...o, conv: 'CF', small: false}], ['Coordinate Frame, sudut kecil', {...o, conv: 'CF', small: true}],
    ['Position Vector, matriks penuh', {...o, conv: 'PV', small: false}], ['Position Vector, sudut kecil', {...o, conv: 'PV', small: true}]];
  if (rev) variants.push(['Arah balik: ubah tanda', {...o, dir: 'flip'}], ['Arah balik: invers tepat', {...o, dir: 'exact'}]);
  variants.push(['3 parameter (tanpa rotasi & skala)', {...o, model: '3p'}]);
  $('dVar').innerHTML = tbl(['Varian', 'X′ (m)', 'Y′ (m)', 'Z′ (m)', 'Beda dari pilihan (mm)'], variants.map(([lbl, oo]) => {
    const x = GT.helmert(Xin, p, oo).X; const dd = Math.hypot(x[0] - Xo[0], x[1] - Xo[1], x[2] - Xo[2]) * 1000;
    return [`<span>${esc(lbl)}</span>`, fm(x[0]), fm(x[1]), fm(x[2]), dd < 0.0005 ? '<b>0 (dipakai)</b>' : nf(dd, 3, true)];
  }));
  const L = [
    `MODEL   : ${{bw: 'Bursa-Wolf 7 parameter', mb: 'Molodensky-Badekas', '3p': '3 parameter'}[o.model]} · ${o.conv === 'CF' ? 'Coordinate Frame (konvensi materi)' : 'Position Vector'} · ${o.small ? 'sudut kecil' : 'matriks penuh'}`,
    `ARAH    : ${{fwd: 'maju A → B', flip: 'balik B → A, semua tanda parameter diubah (materi)', exact: 'balik B → A, invers matriks tepat'}[o.dir]}`,
    `DATUM   : masukan ${GT.ELLIPSOIDS[kIn].nama} → keluaran ${GT.ELLIPSOIDS[kOut].nama}`, ``,
    `PARAMETER (seperti diisi)`, `  tX = ${p.tx} m   tY = ${p.ty} m   tZ = ${p.tz} m`, `  rX = ω = ${p.rx}″   rY = θ = ${p.ry}″   rZ = κ = ${p.rz}″   ds = ${p.ds} ppm`,
    o.conv === 'PV' ? `  Position Vector → tanda rotasi dibalik agar sesuai rumus materi (Coordinate Frame)` : ``,
    `  dipakai (rad): ω = ${r.ang.w.toExponential(6)}  θ = ${r.ang.t.toExponential(6)}  κ = ${r.ang.k.toExponential(6)}`,
    `  λ = 1 + ds·10⁻⁶ = ${o.dir === 'exact' ? (1 / r.lam).toFixed(12) : r.lam.toFixed(12)}`, ``,
    `MASUKAN ${name}`, `  X = ${f4(Xin[0])}   Y = ${f4(Xin[1])}   Z = ${f4(Xin[2])} m`,
    `  L = ${fAng(gIn.lat, 'lat', 'dms')}   B = ${fAng(gIn.lon, 'lon', 'dms')}   H = ${f4(gIn.h)} m`, ``,
    o.model === 'mb' ? `RUMUS   : X′ = X₀ + t + λ·R·(X − X₀)      X₀ = [${p.x0}, ${p.y0}, ${p.z0}]` : `RUMUS   : X′ = λ·R·X + t` + (o.dir === 'exact' ? `   (dibalik: X′ = R⁻¹(X − t)/λ)` : ''),
    o.small ? `R (sudut kecil) = [1 κ −θ; −κ 1 ω; θ −ω 1]` : `R = R3(κ)·R2(θ)·R1(ω)`, mtx(r.R, 12, 16), ``,
    `HASIL   X′ = ${f4(Xo[0])}   Y′ = ${f4(Xo[1])}   Z′ = ${f4(Xo[2])} m`,
    `        ΔX = ${f4(dX[0])}   ΔY = ${f4(dX[1])}   ΔZ = ${f4(dX[2])} m   |Δ| = ${f4(dmag)} m`,
    `GEODETIK (${GT.ELLIPSOIDS[kOut].nama}, Bowring)`, `        L′ = ${fAng(lat2, 'lat', 'dms')}   B′ = ${fAng(lon2, 'lon', 'dms')}   H′ = ${f4(go.h)} m`,
    `        pergeseran ΔL = ${dLs.toFixed(5)}″   ΔB = ${dBs.toFixed(5)}″   ΔH = ${(go.h - gIn.h).toFixed(4)} m`
  ].filter((x, i, a) => x !== `` || a[i - 1] !== ``);
  $('dSteps').textContent = L.join('\n');
  lastD = {name, X: Xo, lat: lat2, lon: lon2, h: go.h, eOut: kOut};
  quiet || status(`Transformasi datum ${name} selesai (|Δ| = ${dmag.toFixed(3)} m).`, 'ok');
}
$('dRun').onclick = () => dRun();
$('dCopy').onclick = () => lastD ? copyText($('dSteps').textContent, 'Hasil transformasi datum') : status('Belum ada hasil.', 'warn');
$('dSave').onclick = () => {
  if (!lastD) return status('Belum ada hasil.', 'warn');
  if (lastD.eOut !== S.ell) status(`Catatan: hasil berada pada ${GT.ELLIPSOIDS[lastD.eOut].nama}, disimpan sebagai XYZ.`, 'warn');
  addPoint({name: lastD.name + ' (datum baru)', kind: 'xyz', X: lastD.X[0], Y: lastD.X[1], Z: lastD.X[2]});
};
let lastE = null;
function dEstRun(quiet) {
  const pairs = [], targets = [];
  for (const ln of $('dData').value.split(/\r?\n/)) {
    if (!ln.trim() || ln.trim().startsWith('#')) continue;
    const c = splitRow(ln), v = c.slice(1).map(parseNum).filter(isFinite);
    if (v.length >= 6) pairs.push({name: c[0], a: v.slice(0, 3), b: v.slice(3, 6)});
    else if (v.length >= 3) targets.push({name: c[0], a: v.slice(0, 3)});
  }
  if (pairs.length < 3) return quiet || status('Minimal 3 titik sekutu lengkap (7 angka per baris) diperlukan.', 'warn');
  const m = $('dEm').value; let r;
  try { r = m === 'full' ? GT.estimateFull(pairs) : GT.estimateLinear(pairs, m === 'mb'); }
  catch (e) { return status(e.message, 'warn'); }
  const p = r.p, sd = m === 'full' ? r.sdp : {tx: r.sd[0], ty: r.sd[1], tz: r.sd[2], ds: r.sd[3] * 1e6, rz: r.sd[4] * GT.RHO_SEC, ry: r.sd[5] * GT.RHO_SEC, rx: r.sd[6] * GT.RHO_SEC};
  const big = Math.max(Math.abs(p.rx), Math.abs(p.ry), Math.abs(p.rz)) > 200;
  const opt = m === 'full' ? {model: 'bw', conv: 'CF', small: false, dir: 'fwd'} : {model: m === 'mb' ? 'mb' : 'bw', conv: 'CF', small: true, dir: 'fwd'};
  const V = []; for (let i = 0; i < pairs.length; i++) V.push(r.V.slice(3 * i, 3 * i + 3));
  const vmax = Math.max(...r.V.map(Math.abs));
  $('dEstTitle').textContent = `Parameter hasil hitungan — ${{lin: 'Bursa-Wolf sudut kecil', mb: 'Molodensky-Badekas', full: 'Bursa-Wolf rotasi penuh'}[m]}`;
  $('dEstStat').innerHTML = card('Titik sekutu', pairs.length + ' titik', `${3 * pairs.length} persamaan, 7 parameter`) + card('Derajat kebebasan', String(r.dof), r.dof ? '' : 'tanpa kelebihan ukuran') +
    card('σ₀ (simpangan baku)', isFinite(r.s0) ? nf(r.s0 * 1000, 3) + ' mm' : '—', 'σ₀ = √(VᵀV / dof)') + card('Residu maksimum', nf(vmax * 1000, 3) + ' mm', m === 'full' ? `${r.iter} iterasi Gauss-Newton` : 'solusi langsung');
  const rows = [['t<sub>X</sub>', p.tx, sd.tx, 'm', 4], ['t<sub>Y</sub>', p.ty, sd.ty, 'm', 4], ['t<sub>Z</sub>', p.tz, sd.tz, 'm', 4],
    ['r<sub>X</sub> = ω', p.rx, sd.rx, '″', 5], ['r<sub>Y</sub> = θ', p.ry, sd.ry, '″', 5], ['r<sub>Z</sub> = κ', p.rz, sd.rz, '″', 5], ['ds (skala)', p.ds, sd.ds, 'ppm', 5]];
  $('dEstPar').innerHTML = (big && m !== 'full' ? `<p class="hint warn" style="padding:8px 12px">Rotasi hasil > 200″: pendekatan sudut kecil tidak berlaku. Gunakan model <b>rotasi penuh</b>.</p>` : '') +
    tbl(['Parameter', 'Nilai', 'σ', 'Satuan'], rows.map(([a, v, s, u, d]) => [a, nf(v, d) + (u === '″' && Math.abs(v) > 3600 ? ` <span class="hint">(${(v / 3600).toFixed(4)}°)</span>` : ''), isFinite(s) && r.dof ? '± ' + nf(s, d) : '—', u])) +
    (m === 'mb' ? `<p class="hint" style="padding:6px 12px">Pivot (titik berat) X₀ = ${fm(p.x0)}, Y₀ = ${fm(p.y0)}, Z₀ = ${fm(p.z0)} m</p>` : '');
  $('dEstRes').innerHTML = tbl(['Titik', 'v<sub>X</sub> (mm)', 'v<sub>Y</sub> (mm)', 'v<sub>Z</sub> (mm)'], pairs.map((q, i) => [`<span>${esc(q.name)}</span>`, nf(V[i][0] * 1000, 3), nf(V[i][1] * 1000, 3), nf(V[i][2] * 1000, 3)]));
  const outs = targets.map(t => ({name: t.name, X: GT.helmert(t.a, p, opt).X}));
  $('dEstOut').innerHTML = outs.length ? tbl(['Titik', 'X (m)', 'Y (m)', 'Z (m)'], outs.map(o => [`<span>${esc(o.name)}</span>`, fm(o.X[0]), fm(o.X[1]), fm(o.X[2])])) : '<p class="hint" style="padding:12px">Tidak ada titik yang dicari (baris dengan 3 angka).</p>';
  const L = [`MODEL ESTIMASI: ${$('dEm').selectedOptions[0].textContent}`, `Titik sekutu: ${pairs.map(q => q.name).join(', ')}`, ``];
  if (m !== 'full') {
    L.push(`Persamaan per titik (slide "Penentuan Parameter"):`,
      `  x_B − x_A = Δx + Δλ·x_A + κ·y_A − θ·z_A`, `  y_B − y_A = Δy + Δλ·y_A − κ·x_A + ω·z_A`, `  z_B − z_A = Δz + Δλ·z_A + θ·x_A − ω·y_A`,
      m === 'mb' ? `  (Molodensky-Badekas: x_A, y_A, z_A pada kolom skala & rotasi diganti x_A − x̄_A, dst.)` : ``,
      `Bentuk AX + BV + F = 0 dengan P = I, B = [I −I]  →  X = (AᵀA)⁻¹ Aᵀ (−F)`, ``,
      `Matriks A dan −F untuk 2 titik pertama:`,
      ...r.A.map((row, i) => '  [' + row.map((v, j) => (j < 3 ? String(v) : v.toFixed(3)).padStart(j < 3 ? 3 : 15)).join(' ') + ' ]   ' + r.L[i].toFixed(4).padStart(10)),
      `  ... (${3 * pairs.length} baris × 7 kolom)`, ``,
      `X = [Δx Δy Δz Δλ κ θ ω]ᵀ`, ...['Δx', 'Δy', 'Δz', 'Δλ', 'κ', 'θ', 'ω'].map((n, i) => `  ${n.padEnd(3)} = ${r.X[i].toExponential(9)}${i < 3 ? ' m' : i === 3 ? '' : ' rad'}`), ``);
  } else {
    L.push(`Model: X_B = λ · R3(κ)R2(θ)R1(ω) · X_A + t   (non-linear)`,
      `1) Nilai awal dengan metode kuaternion Horn: q = [${r.horn.q.map(v => v.toFixed(8)).join(', ')}]`,
      `   λ₀ = ${r.horn.lam0.toFixed(10)}`, `2) Perataan Gauss-Newton: ${r.iter} iterasi sampai koreksi < 1e-10 rad / 1e-5 m`, ``);
  }
  L.push(`VᵀV = ${(r.vtv * 1e6).toFixed(4)} mm²   dof = 3n − 7 = ${r.dof}   σ₀ = ${isFinite(r.s0) ? (r.s0 * 1000).toFixed(4) + ' mm' : '— (dof = 0)'}`, ``,
    `PARAMETER: tX=${p.tx.toFixed(4)} tY=${p.ty.toFixed(4)} tZ=${p.tz.toFixed(4)} m  rX=${p.rx.toFixed(5)}″ rY=${p.ry.toFixed(5)}″ rZ=${p.rz.toFixed(5)}″  ds=${p.ds.toFixed(5)} ppm`,
    ...outs.map(o => `${o.name}: X = ${f4(o.X[0])}  Y = ${f4(o.X[1])}  Z = ${f4(o.X[2])} m`));
  $('dSteps').textContent = L.filter(x => x !== null).join('\n');
  lastE = {p, m};
  quiet || status(`Parameter dihitung dari ${pairs.length} titik sekutu (σ₀ = ${isFinite(r.s0) ? (r.s0 * 1000).toFixed(2) + ' mm' : '—'}).`, big && m !== 'full' ? 'warn' : 'ok');
}
$('dEstRun').onclick = () => dEstRun();
$('dUse').onclick = () => {
  if (!lastE) return status('Hitung parameter terlebih dahulu.', 'warn');
  const {p, m} = lastE;
  $('dApply').checked = true; $('dPreset').value = '';
  PK.forEach(k => setNum('d' + k, p[k], 8));
  $('dModel').value = m === 'mb' ? 'mb' : 'bw'; $('dCF').checked = true; $(m === 'full' ? 'dRfull' : 'dRsmall').checked = true; $('dDir').value = 'fwd';
  if (m === 'mb') { setNum('dx0', p.x0, 4); setNum('dy0', p.y0, 4); setNum('dz0', p.z0, 4); }
  dMode(); saveAll(); status('Parameter hasil hitungan dipindahkan ke mode Terapkan.', 'ok');
};

/* =====================================================================
   TAB PROYEKSI & ZONA
   ===================================================================== */
const zSys = () => chk('zTM3') ? 'TM3' : 'UTM';
function zMode() {
  const m = chk('zG2P') ? 'g2p' : chk('zP2G') ? 'p2g' : 'z2z';
  document.querySelectorAll('.zg').forEach(e => e.hidden = m !== 'g2p');
  document.querySelectorAll('.zp').forEach(e => e.hidden = m !== 'p2g');
  document.querySelectorAll('.zz').forEach(e => e.hidden = m !== 'z2z');
  const P = GT.SYS[zSys()];
  $('zSysInfo').textContent = `${zSys() === 'UTM' ? 'UTM' : 'TM-3'}: k₀ = ${P.k0}, FE = ${P.FE.toLocaleString('id-ID')} m, FN = ${zSys() === 'UTM' ? '0 (U) / 10.000.000 (S)' : '1.500.000'} m, lebar zona ${2 * P.dB0}°.`;
  const full = chk('zIf');
  $('zXl').textContent = full ? 'Easting (m)' : 'X umum (m)'; $('zYl').textContent = full ? 'Northing (m)' : 'Y umum (m)';
}
['zG2P', 'zP2G', 'zZ2Z', 'zUTM', 'zTM3', 'zIc', 'zIf'].forEach(id => $(id).addEventListener('change', zMode));
function zoneOK(sys, z) { return sys === 'UTM' ? /^\d{1,2}$/.test(z) && +z >= 1 && +z <= 60 : /^\d{1,2}\.[12]$/.test(z) && +z.split('.')[0] >= 1 && +z.split('.')[0] <= 60; }
function zoneLines(sys, zone) {
  const cm = GT.zoneCM(sys, zone), w = GT.SYS[sys].dB0;
  return [{lon: cm, label: `CM ${sys === 'UTM' ? 'UTM' : 'TM-3'} ${zone} (${cm}°)`, cls: 'mr'}, {lon: cm - w, label: '', cls: 'mb'}, {lon: cm + w, label: '', cls: 'mb'}];
}
let lastZ = null;
function zRun(quiet) {
  const e = EL(), sys = zSys(), P = GT.SYS[sys], nm = sys === 'UTM' ? 'UTM' : 'TM-3';
  $('zCmpPn').hidden = true;
  const L = [`SISTEM  : ${nm} · k₀ = ${P.k0} · FE = ${P.FE} m · FN = ${sys === 'UTM' ? '0 / 10 000 000' : '1 500 000'} m`, `ELLIPSOID ${ellName()} : a = ${e.a} m, 1/f = ${e.invF}, e² = ${e.e2.toFixed(12)}`, ``];
  if (chk('zG2P')) {
    const lat = getAng('zLat'), lon = getAng('zLon');
    if (![lat, lon].every(isFinite)) return quiet || status('Lintang dan bujur belum lengkap.', 'warn');
    let zone = $('zZoneG').value.trim(); if (zone && !zoneOK(sys, zone)) return status(`Format zona ${nm} tidak valid (contoh: ${sys === 'UTM' ? '49' : '49.1'}).`, 'warn');
    zone = zone || GT.autoZone(sys, lon);
    const phi = GT.toRad(lat), lam = GT.toRad(lon);
    const kr = GT.toProjection(e, sys, phi, lam, zone, 'kruger'), ta = GT.toProjection(e, sys, phi, lam, zone, 'taylor');
    const main = chk('zMt') ? ta : kr, t = ta.d, nmP = $('zName').value.trim() || 'Titik';
    const dBdeg = lon - GT.zoneCM(sys, zone);
    $('zResTitle').textContent = `Hasil — ${nmP} dalam ${nm} zona ${zone}${sys === 'UTM' ? main.hemi : ''} (${chk('zMt') ? 'Taylor' : 'Krüger'})`;
    $('zRes').innerHTML = card('Zona', `${zone}${sys === 'UTM' ? ' ' + main.hemi : ''}`, `meridian tengah ${GT.zoneCM(sys, zone)}° · ΔB = ${dBdeg.toFixed(4)}°`) + card('Easting E', fm(main.E) + ' m', 'X umum = ' + fm(main.x) + ' m') + card('Northing N', fm(main.N) + ' m', 'Y umum = ' + fm(main.y) + ' m') +
      card('Faktor skala k', kr.k.toFixed(9), 'pada titik') + card('Konvergensi meridian γ', fAng(GT.toDeg(kr.gamma), 'm'), GT.toDeg(kr.gamma).toFixed(8) + '°');
    if (Math.abs(dBdeg) > P.dB0 + 1e-9) status(`Titik berada di luar zona ${zone} (|ΔB| > ${P.dB0}°).`, 'warn');
    if (chk('zMb')) {
      $('zCmpPn').hidden = false; $('zCmpT').textContent = 'Perbandingan metode: Krüger (orde n⁶) vs deret Taylor materi';
      $('zCmp').innerHTML = tbl(['Metode', 'E (m)', 'N (m)', 'X umum (m)', 'Y umum (m)'], [
        ['<span>Krüger (dipakai PROJ/ArcGIS)</span>', fm(kr.E), fm(kr.N), fm(kr.x), fm(kr.y)], ['<span>Taylor/Redfearn (slide Minggu 15)</span>', fm(ta.E), fm(ta.N), fm(ta.x), fm(ta.y)],
        ['<span><b>Selisih</b> Taylor − Krüger</span>', nf((ta.E - kr.E) * 1000, 3) + ' mm', nf((ta.N - kr.N) * 1000, 3) + ' mm', '', '']]);
    }
    L.push(`MASUKAN ${nmP}: L = ${fAng(lat, 'lat', 'dms')}   B = ${fAng(lon, 'lon', 'dms')}`,
      `1) Zona ${zone}: meridian tengah B₀ = ${GT.zoneCM(sys, zone)}°   ΔB = B − B₀ = ${dBdeg.toFixed(8)}° = ${t.dB.toFixed(5)}″`, ``,
      `2) DERET TAYLOR (slide Minggu 15), ρ″ = 206264,80625`,
      `   E0 = ${t.E0.toFixed(5)}   E2 = ${t.E2.toFixed(5)}`, `   E4 = ${t.E4.toFixed(6)}   E6 = ${t.E6.toExponential(6)}`,
      `   G  = E0(L/ρ) + E2 sin2L + E4 sin4L + E6 sin6L = ${t.G.toFixed(4)} m`,
      `   N  = ${t.N.toFixed(4)} m    M = ${t.M.toFixed(4)} m    N/M = ${(t.N / t.M).toFixed(10)}`,
      `   a0 = K₀G = ${t.a0.toFixed(4)}`, `   a1 = ${t.a1.toExponential(10)}`, `   a2 = ${t.a2.toExponential(10)}`, `   a3 = ${t.a3.toExponential(10)}`, `   a4 = ${t.a4.toExponential(10)}`, `   a5 = ${t.a5.toExponential(10)}`,
      `   X = a1ΔB + a3ΔB³ + a5ΔB⁵ = ${ta.x.toFixed(4)} m`, `   Y = a0 + a2ΔB² + a4ΔB⁴   = ${ta.y.toFixed(4)} m`,
      `   E = FE + X = ${ta.E.toFixed(4)} m    N = FN + Y = ${ta.N.toFixed(4)} m  (FN = ${ta.FN})`, ``,
      `3) DERET KRÜGER (Karney 2011, orde n⁶)`, `   n = ${kr.d.K.n.toExponential(10)}   A = ${kr.d.K.A.toFixed(5)} m`,
      `   ξ′ = ${kr.d.xi1.toFixed(12)}   η′ = ${kr.d.eta1.toFixed(12)}`,
      `   E = ${kr.E.toFixed(4)} m   N = ${kr.N.toFixed(4)} m`, `   k = ${kr.k.toFixed(10)}   γ = ${GT.toDeg(kr.gamma).toFixed(8)}°`, ``,
      `SELISIH Taylor − Krüger: ΔE = ${((ta.E - kr.E) * 1000).toFixed(3)} mm   ΔN = ${((ta.N - kr.N) * 1000).toFixed(3)} mm`);
    lastZ = {name: nmP, kind: 'geod', lat, lon, csv: `nama,zona,E,N\n${nmP},${zone},${main.E.toFixed(4)},${main.N.toFixed(4)}`};
    mapZ.set([{name: nmP, lat, lon}], nmP, true, {mers: zoneLines(sys, zone)});
    quiet || status(`Geodetik → ${nm} selesai (zona ${zone}).`, 'ok');
  } else if (chk('zP2G')) {
    const zone = $('zZoneP').value.trim(), E = num('zE'), N = num('zN'), hemi = chk('zHpU') ? 'U' : 'S', nmP = $('zName2').value.trim() || 'Titik';
    if (!zoneOK(sys, zone)) return quiet || status(`Isi zona ${nm} yang valid (contoh: ${sys === 'UTM' ? '48' : '48.2'}).`, 'warn');
    if (![E, N].every(isFinite)) return quiet || status('Easting dan northing belum lengkap.', 'warn');
    const g = GT.fromProjection(e, sys, zone, hemi, E, N), lat = GT.toDeg(g.phi), lon = GT.toDeg(g.lam);
    const chkF = GT.toProjection(e, sys, g.phi, g.lam, zone, 'kruger');
    $('zResTitle').textContent = `Hasil — ${nmP} dalam geodetik`;
    $('zRes').innerHTML = card('Lintang L', fAng(lat, 'lat'), lat.toFixed(10) + '°') + card('Bujur B', fAng(lon, 'lon'), lon.toFixed(10) + '°') + card('Faktor skala k', chkF.k.toFixed(9)) + card('Konvergensi γ', fAng(GT.toDeg(chkF.gamma), 'm'));
    L.push(`MASUKAN ${nmP}: zona ${zone} ${hemi === 'S' ? 'selatan' : 'utara'}   E = ${f4(E)}   N = ${f4(N)} m`,
      `1) Koordinat umum: x = E − FE = ${f4(g.x)} m   y = N − FN = ${f4(g.y)} m`,
      `2) Krüger invers: ξ = y/(k₀A), η = x/(k₀A)`, `   ξ′ = ${g.xi1.toFixed(12)}   η′ = ${g.eta1.toFixed(12)}`,
      `   χ = asin(sin ξ′ / cosh η′) = ${GT.toDeg(g.chi).toFixed(10)}°  (lintang konformal)`,
      `   L = χ + Σ δⱼ sin 2jχ = ${lat.toFixed(10)}°  = ${fAng(lat, 'lat', 'dms')}`,
      `   B = B₀ + tan⁻¹(sinh η′ / cos ξ′) = ${lon.toFixed(10)}°  = ${fAng(lon, 'lon', 'dms')}`, ``,
      `KONTROL (hitung maju): ΔE = ${mm(chkF.E - E)} mm   ΔN = ${mm(chkF.N - N)} mm`,
      `Catatan: slide hanya memuat rumus maju; hitungan balik memakai deret Krüger.`);
    lastZ = {name: nmP, kind: 'geod', lat, lon, csv: `nama,lintang,bujur\n${nmP},${lat.toFixed(10)},${lon.toFixed(10)}`};
    mapZ.set([{name: nmP, lat, lon}], nmP, true, {mers: zoneLines(sys, zone)});
    quiet || status(`${nm} → geodetik selesai.`, 'ok');
  } else {
    const zone = $('zZoneZ').value.trim(), hemi = chk('zHzU') ? 'U' : 'S', side = chk('zSE') ? 'E' : 'W', lit = chk('zLitY'), nmP = $('zName3').value.trim() || 'R';
    if (!zoneOK(sys, zone)) return quiet || status(`Isi zona asal ${nm} yang valid (contoh: ${sys === 'UTM' ? '49' : '49.1'}).`, 'warn');
    const a = num('zX'), b = num('zY'); if (![a, b].every(isFinite)) return quiet || status('Koordinat titik belum lengkap.', 'warn');
    const FN = hemi === 'S' ? P.FNs : P.FNn;
    const x = chk('zIf') ? a - P.FE : a, ys = chk('zIf') ? b - FN : (hemi === 'S' ? -Math.abs(b) : Math.abs(b)), Y = Math.abs(ys);
    const g = GT.gotthard(e, sys, zone, x, Y, side, lit), gl = GT.gotthard(e, sys, zone, x, Y, side, !lit), d = GT.zoneDirect(e, sys, zone, x, Y, side);
    const sY = hemi === 'S' ? -1 : 1, lat = sY * GT.toDeg(d.phi), lon = GT.toDeg(d.lam);
    const Eo = P.FE + g.X, No = FN + sY * g.Y;
    $('zResTitle').textContent = `Hasil — ${nmP} di ${nm} zona ${g.zoneTo} (Gotthard${lit ? ', tanda literal slide' : ''})`;
    $('zRes').innerHTML = card('Zona tujuan', `${g.zoneTo}`, `${side === 'W' ? 'barat' : 'timur'} dari zona ${zone}`) + card('X umum', fm(g.X) + ' m', 'E = ' + fm(Eo) + ' m') + card('Y umum', fm(g.Y) + ' m', 'N = ' + fm(No) + ' m') +
      card('Selisih vs metode langsung', `${nf(Math.hypot(g.X - d.X, g.Y - d.Y) * 1000, 1)} mm`, `ΔX ${nf((g.X - d.X) * 1000, 1)} · ΔY ${nf((g.Y - d.Y) * 1000, 1)} mm`);
    $('zCmpPn').hidden = false; $('zCmpT').textContent = 'Perbandingan: Gotthard vs metode langsung (zona asal → geodetik → zona tujuan)';
    $('zCmp').innerHTML = tbl(['Metode', 'X umum (m)', 'Y umum (m)', 'ΔX (mm)', 'ΔY (mm)'], [
      ['<span>Langsung via geodetik (Krüger)</span>', fm(d.X), fm(d.Y), '0', '0'],
      [`<span>Gotthard, tanda ${lit ? 'literal slide' : 'terkoreksi'} (dipakai)</span>`, fm(g.X), fm(g.Y), nf((g.X - d.X) * 1000, 1), nf((g.Y - d.Y) * 1000, 1)],
      [`<span>Gotthard, tanda ${lit ? 'terkoreksi' : 'literal slide'}</span>`, fm(gl.X), fm(gl.Y), nf((gl.X - d.X) * 1000, 1), nf((gl.Y - d.Y) * 1000, 1)]]);
    L.push(`MASUKAN ${nmP}: zona ${zone} ${hemi === 'S' ? 'selatan' : 'utara'}  x = ${f4(x)} m  |y| = ${f4(Y)} m`, `TUJUAN : zona ${g.zoneTo} (${side === 'W' ? 'barat' : 'timur'}), ΔB₀ = ${P.dB0}° = ${g.dBo.toFixed(10)} rad`, ``,
      `1) Lintang pendekatan Po: Lo = Y / (a·Ao·Ko) · ρ″   (Ao = 0,9983243)`, `   Lo = ${(g.Lo * GT.RHO_SEC).toFixed(4)}″ = ${GT.toDeg(g.Lo).toFixed(8)}° = ${fAng(GT.toDeg(g.Lo), 'lat', 'dms').replace(/ L[US]$/, '')}`,
      `2) Po di meridian batas B = ${GT.toDeg(g.lamBound).toFixed(4)}°. Koordinat Po di zona tujuan (Krüger):`, `   Xo = ${f4(g.Xo)} m   Yo = ${f4(g.Yo)} m`,
      `   di zona asal: xo = −Xo = ${f4(g.xo)} m   yo = Yo = ${f4(g.yo)} m`,
      `3) Δx = x − xo = ${f4(g.dx)} m    Δy = y − yo = ${f4(g.dy)} m`, ``,
      `4) Koefisien II (No = ${f4(g.No)} m, ΔBo dalam radian)`,
      `   k1 = ${g.k1.toExponential(10)}`, `   k2 = ${g.k2.toExponential(10)}   (hitungan: ${g.kh.k2.toExponential(6)})`, `   k3 = ${g.k3.toExponential(10)}   (hitungan: ${g.kh.k3.toExponential(6)})`,
      `   k4 = ${g.k4.toExponential(10)}`, `   k5 = ${g.k5.toExponential(10)}`, `   k6 = ${g.k6.toExponential(10)}   (hitungan: ${g.kh.k6.toExponential(6)})`,
      `   Tanda k2, k3, k6 ${g.flip ? 'DIUBAH (×−1)' : 'tidak diubah'} — aturan ${lit ? 'literal slide: diubah untuk barat → timur' : 'terkoreksi: diubah bila zona tujuan di barat'}`, ``,
      `5) Koefisien I`, `   K3 = k1Δx − k2Δy + k3 = ${g.K3.toExponential(10)}`, `   K4 = k1Δy + k2Δx + k4 = ${g.K4.toExponential(10)}`,
      `   K5 = K3Δx − K4Δy + k5 = ${g.K5.toExponential(10)}`, `   K6 = K3Δy + K4Δx + k6 = ${g.K6.toExponential(10)}`, ``,
      `6) X = Xo + Δx + K5Δx − K6Δy = ${f4(g.X)} m`, `   Y = Yo + Δy + K5Δy ${lit ? '−' : '+'} K6Δx = ${f4(g.Y)} m`,
      `   E = FE + X = ${f4(Eo)} m    N = ${hemi === 'S' ? 'FN − Y' : 'FN + Y'} = ${f4(No)} m`, ``,
      `KONTROL metode langsung: L = ${fAng(lat, 'lat', 'dms')}  B = ${fAng(lon, 'lon', 'dms')}`, `   X = ${f4(d.X)} m   Y = ${f4(d.Y)} m   → selisih ${((g.X - d.X) * 1000).toFixed(1)} / ${((g.Y - d.Y) * 1000).toFixed(1)} mm`,
      lit ? `` : `Catatan: dengan tanda literal slide selisihnya ${nf(Math.hypot(gl.X - d.X, gl.Y - d.Y), 2)} m, karena rumus Y dan aturan tanda di slide tidak konform.`);
    lastZ = {name: nmP + ` (zona ${g.zoneTo})`, kind: 'geod', lat, lon, csv: `nama,zona,X_umum,Y_umum,E,N\n${nmP},${g.zoneTo},${g.X.toFixed(4)},${g.Y.toFixed(4)},${Eo.toFixed(4)},${No.toFixed(4)}`};
    mapZ.set([{name: nmP, lat, lon}], nmP, true, {mers: [...zoneLines(sys, zone), {lon: GT.zoneCM(sys, g.zoneTo), label: `CM ${g.zoneTo}`, cls: 'mr'}]});
    quiet || status(`Transformasi zona ${zone} → ${g.zoneTo} selesai (beda dari metode langsung ${(Math.hypot(g.X - d.X, g.Y - d.Y) * 1000).toFixed(1)} mm).`, 'ok');
  }
  $('zSteps').textContent = L.filter((x, i, a) => x !== `` || a[i - 1] !== ``).join('\n');
}
$('zRun').onclick = () => zRun();
$('zCopy').onclick = () => lastZ ? copyText(lastZ.csv + '\n\n' + $('zSteps').textContent, 'Hasil proyeksi') : status('Belum ada hasil.', 'warn');
$('zSave').onclick = () => { if (!lastZ) return status('Belum ada hasil.', 'warn'); addPoint({name: lastZ.name, kind: 'geod', lat: lastZ.lat, lon: lastZ.lon, h: 0}); };

/* =====================================================================
   TAB BANYAK TITIK
   ===================================================================== */
let lastB = null;
const BINFO = {
  g2x: 'Setiap titik dihitung ke X, Y, Z dengan Hirvonen & Moritz memakai ellipsoid proyek.',
  x2g: 'Setiap titik dihitung ke L, B, H dengan Bowring memakai ellipsoid proyek.',
  utm: 'Zona dan belahan bumi ditentukan otomatis per titik, kecuali zona diisi.',
  tm3: 'Zona TM-3 (mis. 49.1) ditentukan otomatis per titik, kecuali zona diisi.',
  utmt: 'Sama seperti UTM, tetapi dengan deret Taylor dari slide Minggu 15.',
  datum: 'Memakai parameter, model, konvensi dan arah yang sedang diisi di tab Transformasi Datum. Titik diambil sebagai XYZ. Kirim ke Validasi mengirim lintang dan bujur hasil.',
  topo: 'E, N, U, azimut, sudut miring dan jarak setiap titik terhadap titik acuan yang dipilih.'
};
function bMode() {
  const op = $('bOp').value;
  document.querySelectorAll('.bz').forEach(e => e.hidden = !['utm', 'tm3', 'utmt'].includes(op));
  document.querySelectorAll('.bt').forEach(e => e.hidden = op !== 'topo');
  $('bOpInfo').textContent = BINFO[op];
}
$('bOp').addEventListener('change', bMode);
$('bGoProj').onclick = () => showTab('proyek');
function bRun() {
  const P = allPts(), e = EL(), op = $('bOp').value;
  if (!P.length) return status('Daftar titik kosong. Isi di tab Proyek.', 'warn');
  let head, rows, csvH, csv, vt = null, vrows = [];
  if (op === 'g2x') {
    head = ['Nama', 'X (m)', 'Y (m)', 'Z (m)']; csvH = 'nama,X,Y,Z'; vt = 'xyz';
    const R = P.map(p => { const c = GT.geodeticToGeocentric(e, GT.toRad(p.lat), GT.toRad(p.lon), p.h); return [p.name, c.X, c.Y, c.Z]; });
    rows = R.map(r => [`<span>${esc(r[0])}</span>`, fm(r[1]), fm(r[2]), fm(r[3])]); csv = R.map(r => [r[0], f4(r[1]), f4(r[2]), f4(r[3])]); vrows = csv;
  } else if (op === 'x2g') {
    head = ['Nama', 'Lintang L', 'Bujur B', 'H (m)']; csvH = 'nama,lintang_deg,bujur_deg,h'; vt = 'geod';
    const R = P.map(p => { const g = GT.bowring(e, p.X, p.Y, p.Z); return [p.name, GT.toDeg(g.phi), GT.toDeg(g.lam), g.h]; });
    rows = R.map(r => [`<span>${esc(r[0])}</span>`, fAng(r[1], 'lat'), fAng(r[2], 'lon'), fm(r[3])]); csv = R.map(r => [r[0], r[1].toFixed(10), r[2].toFixed(10), f4(r[3])]); vrows = csv;
  } else if (['utm', 'tm3', 'utmt'].includes(op)) {
    const sys = op === 'tm3' ? 'TM3' : 'UTM', z = $('bZone').value.trim();
    if (z && !zoneOK(sys, z)) return status('Format zona tidak valid.', 'warn');
    head = ['Nama', 'Zona', 'E (m)', 'N (m)', 'k', 'γ']; csvH = 'nama,zona,E,N,k,gamma_deg'; vt = 'en';
    const R = P.map(p => { const r = GT.toProjection(e, sys, GT.toRad(p.lat), GT.toRad(p.lon), z || null, op === 'utmt' ? 'taylor' : 'kruger'); const k = GT.toProjection(e, sys, GT.toRad(p.lat), GT.toRad(p.lon), r.zone, 'kruger'); return [p.name, r.zone + (sys === 'UTM' ? r.hemi : ''), r.E, r.N, k.k, GT.toDeg(k.gamma)]; });
    rows = R.map(r => [`<span>${esc(r[0])}</span>`, r[1], fm(r[2]), fm(r[3]), r[4].toFixed(8), r[5].toFixed(6) + '°']);
    csv = R.map(r => [r[0], r[1], f4(r[2]), f4(r[3]), r[4].toFixed(10), r[5].toFixed(8)]); vrows = R.map(r => [r[0], f4(r[2]), f4(r[3])]);
  } else if (op === 'datum') {
    const p = readParams(), o = readOpts(), rev = o.dir !== 'fwd', kOut = rev ? $('dEA').value : $('dEB').value, eOut = ELx(kOut);
    head = ['Nama', 'X′ (m)', 'Y′ (m)', 'Z′ (m)', 'Lintang L′', 'Bujur B′', 'H′ (m)']; csvH = 'nama,X,Y,Z,lintang_deg,bujur_deg,h'; vt = 'geod';
    const R = P.map(q => { const x = GT.helmert([q.X, q.Y, q.Z], p, o).X, g = GT.bowring(eOut, ...x); return [q.name, ...x, GT.toDeg(g.phi), GT.toDeg(g.lam), g.h]; });
    rows = R.map(r => [`<span>${esc(r[0])}</span>`, fm(r[1]), fm(r[2]), fm(r[3]), fAng(r[4], 'lat'), fAng(r[5], 'lon'), fm(r[6])]);
    csv = R.map(r => [r[0], f4(r[1]), f4(r[2]), f4(r[3]), r[4].toFixed(10), r[5].toFixed(10), f4(r[6])]); vrows = R.map(r => [r[0], r[4].toFixed(10), r[5].toFixed(10)]);
  } else {
    const oi = $('bOrigin').value; if (oi === '') return status('Pilih titik acuan untuk toposentrik.', 'warn');
    const o = P[+oi], A = {phi: GT.toRad(o.lat), lam: GT.toRad(o.lon), h: o.h};
    head = ['Nama', 'E (m)', 'N (m)', 'U (m)', 'Azimut', 'm', 'S (m)']; csvH = `nama,E,N,U,azimut_deg,m_deg,S  (acuan ${o.name})`;
    const R = P.filter((_, i) => i !== +oi).map(q => { const r = GT.geocentricToTopocentric(e, A, [q.X, q.Y, q.Z]); return [q.name, r.E, r.N, r.U, GT.toDeg(r.Az), GT.toDeg(r.m), r.S]; });
    rows = R.map(r => [`<span>${esc(r[0])}</span>`, fm(r[1]), fm(r[2]), fm(r[3]), fAng(r[4], 'az'), fAng(r[5], 'm'), fm(r[6])]);
    csv = R.map(r => [r[0], f4(r[1]), f4(r[2]), f4(r[3]), r[4].toFixed(8), r[5].toFixed(8), f4(r[6])]);
  }
  $('bTitle').textContent = `Hasil — ${$('bOp').selectedOptions[0].textContent} (${rows.length} titik)`;
  $('bOut').innerHTML = tbl(head, rows);
  lastB = {csv: [csvH, ...csv.map(r => r.join(','))].join('\n'), vt, vrows};
  mapB.set(P, null, true);
  status(`${rows.length} titik diproses: ${$('bOp').selectedOptions[0].textContent}.`, 'ok');
}
$('bRun').onclick = bRun;
$('bCopy').onclick = () => lastB ? copyText(lastB.csv, 'CSV hasil banyak titik') : status('Jalankan operasi terlebih dahulu.', 'warn');
$('bDl').onclick = () => lastB ? download('hasil_geotrans.csv', lastB.csv) : status('Jalankan operasi terlebih dahulu.', 'warn');
$('bToVal').onclick = () => {
  if (!lastB || !lastB.vt) return status('Operasi ini tidak bisa dikirim ke Validasi (pilih operasi selain toposentrik).', 'warn');
  $('vType').value = lastB.vt; $('vA').value = lastB.vrows.map(r => r.join(', ')).join('\n'); saveAll();
  showTab('valid'); status('Hasil dikirim ke tab Validasi. Tempel hasil software pembanding lalu tekan Bandingkan.', 'ok');
};

/* =====================================================================
   TAB VALIDASI
   ===================================================================== */
function parseList(t) {
  const m = new Map();
  for (const ln of t.split(/\r?\n/)) { if (!ln.trim() || ln.trim().startsWith('#')) continue; const c = splitRow(ln); const v = c.slice(1).map(parseNum); if (v.length >= 2 && v.slice(0, 2).every(isFinite)) m.set(c[0].toLowerCase(), {name: c[0], v}); }
  return m;
}
let lastV = null;
function vRun(quiet) {
  const type = $('vType').value, A = parseList($('vA').value), B = parseList($('vB').value), tol = parseNum($('vTol').value || '1'), sw = $('vSw').value.trim() || 'pembanding';
  if (!A.size || !B.size) return quiet || status('Isi kedua daftar hasil terlebih dahulu.', 'warn');
  const comp = type === 'en' ? ['ΔE', 'ΔN'] : type === 'xyz' ? ['ΔX', 'ΔY', 'ΔZ'] : ['ΔL (utara)', 'ΔB (timur)', 'Δh'];
  const e = EL(), rows = [], miss = [];
  for (const [k, a] of A) {
    const b = B.get(k); if (!b) { miss.push(a.name); continue; }
    let d;
    if (type === 'en') d = [a.v[0] - b.v[0], a.v[1] - b.v[1]];
    else if (type === 'xyz') d = [0, 1, 2].map(i => (a.v[i] ?? NaN) - (b.v[i] ?? NaN));
    else { const phi = GT.toRad(a.v[0]); d = [GT.toRad(a.v[0] - b.v[0]) * GT.radiusM(e, phi), GT.toRad(a.v[1] - b.v[1]) * GT.radiusN(e, phi) * Math.cos(phi), isFinite(a.v[2]) && isFinite(b.v[2]) ? a.v[2] - b.v[2] : 0]; }
    d = d.map(x => x * 1000);
    const res = Math.hypot(...(type === 'geod' ? d.slice(0, 2) : d));
    rows.push({name: a.name, d, res, ok: res <= tol});
  }
  for (const [k, b] of B) if (!A.has(k)) miss.push(b.name + ' (hanya pembanding)');
  if (!rows.length) return status('Tidak ada nama titik yang cocok di kedua daftar.', 'warn');
  const n = rows.length, st = comp.map((_, j) => {
    const v = rows.map(r => r.d[j]).filter(isFinite), m = v.reduce((s, x) => s + x, 0) / v.length;
    return {bias: m, sd: v.length > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)) : 0, rmse: Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length), mae: v.reduce((s, x) => s + Math.abs(x), 0) / v.length, max: Math.max(...v.map(Math.abs))};
  });
  const rr = Math.sqrt(rows.reduce((s, r) => s + r.res ** 2, 0) / n), rmax = Math.max(...rows.map(r => r.res)), pass = rows.filter(r => r.ok).length;
  const dimL = type === 'en' || type === 'geod' ? '2D (horizontal)' : '3D';
  $('vTitle').textContent = `Ringkasan perbandingan — GeoTrans vs ${sw}`;
  $('vSum').innerHTML = card('Titik dibandingkan', `${n} titik`, miss.length ? `tidak cocok: ${esc(miss.join(', '))}` : 'semua nama cocok') + card(`RMSE ${dimL}`, nf(rr, 3) + ' mm') + card('Selisih terbesar', nf(rmax, 3) + ' mm', esc(rows.find(r => r.res === rmax).name)) +
    card(`Lolos toleransi ${nf(tol, 2)} mm`, `${pass} / ${n}`, pass === n ? '<span class="pass">semua lolos</span>' : `<span class="fail">${n - pass} melebihi toleransi</span>`);
  $('vStat').innerHTML = tbl(['Komponen', 'Bias (rata-rata)', 'Simp. baku', 'RMSE', 'MAE', 'Maks |Δ|'], comp.map((c, j) => [`<span>${c}</span>`, nf(st[j].bias, 3), nf(st[j].sd, 3), nf(st[j].rmse, 3), nf(st[j].mae, 3), nf(st[j].max, 3)]).concat([[`<span><b>Resultan ${dimL}</b></span>`, '', '', nf(rr, 3), nf(rows.reduce((s, r) => s + r.res, 0) / n, 3), nf(rmax, 3)]]));
  $('vTbl').innerHTML = tbl(['Titik', ...comp.map(c => c + ' (mm)'), 'Resultan (mm)', 'Status'], rows.map(r => [`<span>${esc(r.name)}</span>`, ...r.d.map(x => nf(x, 3)), nf(r.res, 3), r.ok ? '<span class="pass">lolos</span>' : '<span class="fail">melebihi</span>']));
  lastV = {rows, comp, tol, type};
  drawVChart();
  $('vCopy').dataset.csv = ['titik,' + comp.map(c => c.split(' ')[0] + '_mm').join(',') + ',resultan_mm,status', ...rows.map(r => [r.name, ...r.d.map(x => x.toFixed(4)), r.res.toFixed(4), r.ok ? 'lolos' : 'melebihi'].join(','))].join('\n');
  quiet || status(`Validasi selesai: RMSE ${dimL} = ${rr.toFixed(3)} mm, ${pass}/${n} titik lolos toleransi.`, pass === n ? 'ok' : 'warn');
}
const COLS = ['#1f63c6', '#e4572e', '#2a9d5c'];
function drawVChart() {
  const host = $('vChart'); if (!lastV) { host.innerHTML = ''; return; }
  const {rows, comp, tol} = lastV, W = host.clientWidth || 600, rh = 16 * comp.length + 14, lw = Math.min(140, W * 0.28), H = rows.length * rh + 46;
  const mx = Math.max(tol, ...rows.flatMap(r => r.d.map(Math.abs).filter(isFinite))) * 1.1, cx = lw + (W - lw - 10) / 2, sc = (W - lw - 10) / 2 / mx;
  let s = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Grafik selisih per titik"><style>text{font:11px 'Instrument Sans',sans-serif;fill:var(--mute)}.n{fill:var(--ink);font-weight:600}</style>`;
  s += `<rect x="${cx - tol * sc}" y="22" width="${2 * tol * sc}" height="${H - 40}" fill="var(--blue2)"/><line x1="${cx}" y1="22" x2="${cx}" y2="${H - 18}" stroke="var(--mute)"/>`;
  s += `<text x="${cx - tol * sc + 3}" y="16">± toleransi ${nf(tol, 2)} mm</text>` + comp.map((c, j) => `<rect x="${lw + j * 92}" y="${H - 12}" width="10" height="8" fill="${COLS[j]}"/><text x="${lw + 14 + j * 92}" y="${H - 4}">${c}</text>`).join('');
  rows.forEach((r, i) => {
    const y0 = 26 + i * rh; s += `<text x="${lw - 8}" y="${y0 + rh / 2}" text-anchor="end" class="n">${esc(r.name)}</text>`;
    r.d.forEach((v, j) => { if (!isFinite(v)) return; const x = v < 0 ? cx + v * sc : cx, w = Math.max(1, Math.abs(v) * sc); s += `<rect x="${x}" y="${y0 + j * 16}" width="${w}" height="12" fill="${COLS[j]}" rx="2"><title>${esc(r.name)} ${comp[j]}: ${v.toFixed(3)} mm</title></rect><text x="${v < 0 ? x - 4 : x + w + 4}" y="${y0 + j * 16 + 10}" text-anchor="${v < 0 ? 'end' : 'start'}">${nf(v, 3)}</text>`; });
  });
  host.innerHTML = s + '</svg>';
}
const vRO = new ResizeObserver(() => drawVChart()); vRO.observe($('vChart'));
$('vRun').onclick = () => vRun();
$('vCopy').onclick = () => $('vCopy').dataset.csv ? copyText($('vCopy').dataset.csv, 'Tabel validasi') : status('Jalankan perbandingan terlebih dahulu.', 'warn');
$('vType').addEventListener('change', () => { const t = $('vType').value; $('vA').placeholder = $('vB').placeholder = t === 'en' ? 'nama, E, N' : t === 'xyz' ? 'nama, X, Y, Z' : 'nama, lintang, bujur, h'; });

/* =====================================================================
   TAB BANTUAN
   ===================================================================== */
function buildHelp() {
  $('helpDoc').innerHTML = `
<h2 id="h-pakai">Cara memakai</h2>
<p>Setiap tab memakai tata letak yang sama: <b>panel pengaturan bernomor di kiri</b> (isi dari atas ke bawah), <b>hasil, langkah perhitungan dan peta di kanan</b>, serta <b>bilah status</b> di bawah.</p>
<ol><li><b>Proyek</b> — pilih ellipsoid, format sudut dan angka, lalu isi daftar titik (tempel CSV atau simpan hasil dari tab lain).</li>
<li><b>Geodetik ⇄ Geosentrik</b>, <b>Toposentrik</b>, <b>Transformasi Datum</b>, <b>Proyeksi &amp; Zona</b> — hitung satu titik dengan langkah lengkap.</li>
<li><b>Banyak Titik</b> — jalankan satu operasi untuk seluruh daftar titik, lalu <i>Kirim ke Validasi</i>.</li>
<li><b>Validasi</b> — tempel hasil software lain (ArcGIS, QGIS, kalkulator online) dengan nama titik yang sama, lalu bandingkan.</li></ol>
<p>Isian tersimpan otomatis di browser ini. Hasil bisa disalin (format CSV, desimal titik) untuk ditempel ke Excel atau laporan.</p>

<h2 id="h-konv">Konvensi</h2>
<table><tbody>
<tr><td><b>Notasi</b></td><td>Mengikuti materi ITS: <b>L</b> = lintang (φ), <b>B</b> = bujur (λ), <b>H</b> = tinggi di atas ellipsoid (h).</td></tr>
<tr><td><b>Tanda</b></td><td>Lintang selatan (LS) dan bujur barat (BB) negatif pada format desimal. Azimut diukur searah jarum jam dari utara (0–360°). Sudut miring m positif ke atas.</td></tr>
<tr><td><b>Satuan</b></td><td>Jarak dalam meter, rotasi datum dalam detik busur (″), skala dalam ppm. Selisih validasi dalam milimeter.</td></tr>
<tr><td><b>Rotasi datum</b></td><td>Rumus materi memakai konvensi <b>Coordinate Frame</b> (ArcGIS: <i>Coordinate Frame</i>, EPSG 9607). <b>Position Vector</b> (EPSG 9606) memakai tanda rotasi sebaliknya. Salah memilih konvensi bisa menggeser hasil hingga beberapa meter.</td></tr>
<tr><td><b>Koordinat umum</b></td><td>Pada proyeksi: X = E − FE dan Y = N − FN. Pada transformasi antar zona, Y ditulis sebagai nilai mutlak seperti pada slide.</td></tr>
</tbody></table>

<h2 id="h-geo">Geodetik ⇄ Geosentrik</h2>
<pre>N = a / √(1 − e² sin² L)
X = (N + H) cos L cos B
Y = (N + H) cos L sin B
Z = [N(1 − e²) + H] sin L                       (Hirvonen &amp; Moritz)

Bowring:  p = √(X² + Y²),  θ = tan⁻¹(aZ / bp)
          L = tan⁻¹[(Z + e′² b sin³θ) / (p − e² a cos³θ)]
          B = tan⁻¹(Y / X),  H = p / cos L − N

Iteratif: L̂ = tan⁻¹[Z/p (1 − e²)⁻¹], ulangi
          N̂ = a/√(1 − e² sin² L̂), Ĥ = p/cos L̂ − N̂,
          L = tan⁻¹[Z/p (1 − e² N̂/(N̂ + Ĥ))⁻¹]  sampai |L − L̂| < toleransi</pre>
<p>Sumber: Anjasmara (SKPP, Transformasi Koordinat 3D) dan Hayati (Minggu 13). Kedua metode balik memberi hasil identik hingga di bawah 10⁻⁹″.</p>

<h2 id="h-topo">Toposentrik</h2>
<pre>R(L,B) = [ −sin B          cos B          0     ]
         [ −sin L cos B   −sin L sin B    cos L ]
         [  cos L cos B    cos L sin B    sin L ]
[E N U]ᵀ = R · ([X Y Z]ᵀ_B − [X Y Z]ᵀ_A)         [X Y Z]ᵀ_B = k · Rᵀ · [E N U]ᵀ + [X Y Z]ᵀ_A
E = S cos m sin Az,  N = S cos m cos Az,  U = S sin m</pre>

<h2 id="h-datum">Transformasi datum</h2>
<pre>3 parameter:          X_B = X_A + [ΔX ΔY ΔZ]ᵀ
Bursa-Wolf:           X_B = λ · R · X_A + t,           λ = 1 + ds·10⁻⁶
Molodensky-Badekas:   X_B = X₀ + t + λ · R · (X_A − X₀)
R penuh  = R3(κ)·R2(θ)·R1(ω)
R kecil  = [ 1  κ −θ ; −κ  1  ω ; θ −ω  1 ]        (ω = r_X, θ = r_Y, κ = r_Z)</pre>
<p><b>Arah balik.</b> Materi menyebut cukup mengubah tanda semua parameter (pendekatan). Kalkulator juga menyediakan invers matriks tepat. Selisih keduanya biasanya di bawah 1 mm.</p>
<p><b>Penentuan parameter.</b> Dari n titik sekutu disusun 3n persamaan. Model linear sudut kecil memakai matriks A dan F seperti slide, dengan solusi X = (AᵀA)⁻¹Aᵀ(−F) (setara dengan bentuk umum AX + BV + F = 0 untuk P = I). Untuk rotasi besar (sistem lokal, Latihan 2), gunakan model rotasi penuh: nilai awal dari metode kuaternion Horn lalu diratakan dengan Gauss-Newton.</p>
<p><b>Preset.</b> Parameter AGD84 → GDA94 diambil dari materi (Geoscience Australia). Parameter ID74 → WGS 84 diambil dari basis data EPSG yang dipakai PROJ. Ellipsoid ID74: a = 6.378.160 m, 1/f = 298,247.</p>

<h2 id="h-zona">Proyeksi &amp; zona</h2>
<table><tbody><tr><td></td><td><b>UTM</b></td><td><b>TM-3</b></td></tr>
<tr><td>Lebar zona</td><td>6°</td><td>3° (zona UTM dibagi dua: 49.1 barat, 49.2 timur)</td></tr>
<tr><td>k₀</td><td>0,9996</td><td>0,9999</td></tr><tr><td>False easting</td><td>500.000 m</td><td>200.000 m</td></tr>
<tr><td>False northing</td><td>0 (U) / 10.000.000 m (S)</td><td>1.500.000 m</td></tr></tbody></table>
<pre>Taylor (slide):  ΔB = B − B₀ (detik)
                 X = a1ΔB + a3ΔB³ + a5ΔB⁵,   Y = a0 + a2ΔB² + a4ΔB⁴
Krüger:          deret n hingga orde 6 (Karney 2011), sama dengan PROJ dan ArcGIS</pre>
<p>Selisih Taylor terhadap Krüger hanya sekitar 1 mm di tepi zona UTM, sehingga deret materi cukup teliti untuk Indonesia.</p>
<p><b>Antar zona (Gotthard).</b> Langkah 1–8 mengikuti slide Minggu 15: lintang pendekatan Lo, titik bantu Po di meridian batas, Δx dan Δy, koefisien k1…k6, lalu K3…K6. Hasilnya dibandingkan dengan <i>metode langsung</i> (zona asal → geodetik → zona tujuan).</p>
<p><b>Temuan penting.</b> Bila tanda dipakai persis seperti tertulis di slide, hasilnya meleset sekitar 30–45 m dari metode langsung. Ini terjadi karena rumus Y = Yo + Δy + K5Δy − K6Δx bersama X = Xo + Δx + K5Δx − K6Δy tidak membentuk transformasi konform. Dengan <b>Y = Yo + Δy + K5Δy + K6Δx</b>, serta tanda k2, k3 dan k6 dibalik saat zona tujuan berada di barat, hasilnya sama dengan metode langsung hingga orde milimeter untuk soal TDT-234. Kalkulator menyediakan pilihan <i>Terkoreksi</i> (bawaan) dan <i>Literal slide</i> agar keduanya bisa dibandingkan di laporan.</p>

<h2 id="h-valid">Validasi</h2>
<p>Untuk setiap titik dihitung Δ = hasil GeoTrans − hasil pembanding, dalam mm. Pada koordinat geodetik, ΔL dan ΔB diubah ke jarak (ΔL·M dan ΔB·N cos L). Statistik yang dihitung:</p>
<table><tbody><tr><td>Bias</td><td>rata-rata Δ (kesalahan sistematik)</td></tr><tr><td>Simpangan baku</td><td>sebaran Δ di sekitar rata-ratanya</td></tr>
<tr><td>RMSE</td><td>√(ΣΔ² / n)</td></tr><tr><td>MAE</td><td>Σ|Δ| / n</td></tr><tr><td>Resultan</td><td>√(ΔE² + ΔN²) atau √(ΔX² + ΔY² + ΔZ²)</td></tr></tbody></table>
<p><b>Penyebab selisih yang biasa ditemui:</b> pembulatan keluaran software (umumnya 3 desimal = 0,5 mm), parameter atau konvensi datum yang berbeda, metode proyeksi (Taylor vs Krüger), ellipsoid yang berbeda, dan arah transformasi datum.</p>
<p><b>Cara mengambil hasil ArcGIS Pro:</b> buat feature class titik dengan koordinat geodetik, lalu jalankan <i>Calculate Geometry Attributes</i> dengan sistem koordinat tujuan (mis. WGS 1984 UTM Zone 48S). Untuk datum, gunakan <i>Project</i> dengan transformasi geografis yang sama dengan parameter di kalkulator. Ekspor tabel sebagai CSV, lalu tempel kolom nama dan koordinatnya.</p>

<h2 id="h-csv">Format CSV</h2>
<pre>Daftar titik (Proyek):   nama, lintang, bujur, h      atau   nama, X, Y, Z
Titik sekutu (Datum):    nama, xA, yA, zA, xB, yB, zB   (x_B kosong = titik dicari)
Validasi:                nama, E, N  |  nama, X, Y, Z  |  nama, lintang, bujur, h</pre>
<p>Pemisah koma memakai desimal titik. Jika memakai desimal koma (format Indonesia), pisahkan kolom dengan titik koma atau tab. Baris berawalan # diabaikan.</p>

<h2 id="h-ref">Rujukan</h2>
<ul>
<li>Anjasmara, I. M. (2018). <i>Transformasi Koordinat 3D, Metode Bowring</i>. Materi kuliah Sistem Koordinat dan Proyeksi Peta, Teknik Geomatika ITS.</li>
<li>Hayati, N. <i>Transformation between Geodetic, Geocentric and Topocentric Coordinate Systems</i> (Minggu 13) dan <i>Coordinate Transformation between Projection Zones UTM–TM3</i> (Minggu 15). Teknik Geomatika ITS.</li>
<li>Hayati, N. &amp; Anjasmara, I. M. <i>Transformasi Datum: Bursa-Wolf dan Molodensky-Badekas</i>. Teknik Geomatika ITS.</li>
<li>Soedomo, A. &amp; Sudarman. <i>Sistem dan Transformasi Koordinat</i>.</li>
<li>Bowring, B. R. (1976). Transformation from spatial to geographical coordinates. <i>Survey Review</i>, 23(181), 323–327.</li>
<li>Karney, C. F. F. (2011). Transverse Mercator with an accuracy of a few nanometers. <i>Journal of Geodesy</i>, 85, 475–485.</li>
<li>Horn, B. K. P. (1987). Closed-form solution of absolute orientation using unit quaternions. <i>JOSA A</i>, 4(4), 629–642.</li>
<li>Lin, K. C. &amp; Ng, H. K. (1992). <i>Interconversions Between Different Coordinate Systems</i>. Institute for Simulation and Training.</li>
<li>Natural Earth — data garis pantai (domain publik).</li>
<li>Desain antarmuka terinspirasi dari D3D Toolbox: Nusantara, C. A. D. S. (2026). <i>D3D Toolbox: Delft3D-FLOW post-processing for MATLAB</i> (Versi 1.1). Geomarine Laboratory, Teknik Geomatika ITS.</li>
</ul>`;
}
$('v-bantuan').addEventListener('click', ev => { const a = ev.target.closest('.toc a'); if (!a) return; ev.preventDefault(); $(a.getAttribute('href').slice(1))?.scrollIntoView({behavior: 'smooth', block: 'start'}); });

/* ---------------- Proyek controls ---------------- */
ellSel.onchange = () => {
  S.ell = ellSel.value;
  if (S.ell !== 'CUSTOM') { S.a = GT.ELLIPSOIDS[S.ell].a; S.invF = GT.ELLIPSOIDS[S.ell].invF; }
  renderEll(); renderPts(); status(`Ellipsoid diganti ke ${ellName()}.`);
};
$('pA').onchange = $('pF').onchange = () => {
  const a = parseNum($('pA').value), f = parseNum($('pF').value);
  if (!(a > 6e6 && a < 7e6 && f > 250 && f < 350)) { renderEll(); return status('Nilai a atau 1/f tidak wajar (a ≈ 6.378.000 m, 1/f ≈ 298).', 'warn'); }
  S.a = a; S.invF = f; renderEll(); renderPts(); status('Ellipsoid custom diperbarui.');
};
function setFmt() {
  gReadUI();
  const keep = ANGS.map(id => [id, getAng(id)]);
  S.fA = $('fAdec').checked ? 'dec' : 'dms'; S.fN = $('fNen').checked ? 'en' : 'id';
  S.dS = Math.min(8, Math.max(0, parseInt($('pDs').value) || 0)); S.dM = Math.min(6, Math.max(0, parseInt($('pDm').value) || 0));
  document.body.classList.remove('m-dec','m-dms'); document.body.classList.add('m-' + S.fA);
  keep.forEach(([id, v]) => { if (isFinite(v)) setAng(id, v); });
  gWriteUI(); renderEll(); renderPts(); if (lastG) gRun(); rerunAll();
}
['fAdms','fAdec','fNid','fNen','pDs','pDm'].forEach(id => $(id).addEventListener('change', setFmt));

/* ---------------- Tab switching ---------------- */
function showTab(id) {
  const t = TABS.find(x => x.id === id); if (!t) return; S.tab = t.id;
  tabsEl.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.id === t.id));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.dataset.tab === t.id));
  firstVisit(t.id);
  if (location.hash.slice(1) !== t.id) history.replaceState(null, '', '#' + t.id);
  requestAnimationFrame(() => MAPS.forEach(m => m.draw()));
  persist();
}
tabsEl.onclick = e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.id); };
addEventListener('hashchange', () => showTab(location.hash.slice(1)));
$('bManual').onclick = () => showTab('bantuan');
/* ---------------- Mode terang / gelap ---------------- */
const SUN = 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0-5h0v3h0zM12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1';
const MOON = 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z';
function applyTheme(t) {
  document.documentElement.dataset.theme = t; S.theme = t;
  $('thLbl').textContent = t === 'dark' ? 'Mode terang' : 'Mode gelap';
  const ic = $('thIcon'); ic.setAttribute('d', t === 'dark' ? SUN : MOON);
  ic.setAttribute('fill', t === 'dark' ? 'none' : 'currentColor'); ic.setAttribute('stroke', t === 'dark' ? 'currentColor' : 'none'); ic.setAttribute('stroke-width', '2'); ic.setAttribute('stroke-linecap', 'round');
  requestAnimationFrame(() => { MAPS.forEach(m => m.draw()); drawVChart(); });
  persist();
}
$('bTheme').onclick = () => applyTheme(S.theme === 'dark' ? 'light' : 'dark');

/* ---------------- Init ---------------- */
function boot(d) {
  if (d && d.g) { S = Object.assign(structuredClone(DEF), d); S.g = Object.assign(structuredClone(DEF.g), d.g); S.f = d.f || {}; }
  $(S.fA === 'dec' ? 'fAdec' : 'fAdms').checked = true; $(S.fN === 'en' ? 'fNen' : 'fNid').checked = true;
  $('pDs').value = S.dS; $('pDm').value = S.dM;
  document.body.classList.remove('m-dec', 'm-dms'); document.body.classList.add('m-' + S.fA);
  applyTheme(S.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  renderEll(); gWriteUI(); restoreFields(); renderPts(); tMode(); dMode(); zMode(); bMode(); buildHelp();
  $('logBox').textContent = S.log.slice().reverse().join('\n');
  if ((S.g.lat != null && isFinite(S.g.lat)) || S.g.X) gRun();
  showTab(TABS.some(t => t.id === location.hash.slice(1)) ? location.hash.slice(1) : S.tab);
  status('Siap. Ellipsoid aktif: ' + ellName() + '.');
}
hot?.ready ? hot.ready(boot) : boot(hot?.data ?? null);
}
