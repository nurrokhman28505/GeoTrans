/* =====================================================================
   GeoTrans Toolbox - BAGIAN INTI (rumus murni, tanpa tampilan)
   Mata Kuliah Sistem Koordinat dan Proyeksi Peta
   Semua sudut di dalam fungsi memakai RADIAN, jarak dalam METER.
   Notasi materi ITS: L = lintang (phi), B = bujur (lambda), H = tinggi (h)
   ===================================================================== */
(function (root) {
  'use strict';
  const RHO = 180 / Math.PI;               // derajat per radian
  const RHO_SEC = 206264.80625;            // detik per radian (p" pada materi)

  /* ---------- 1. Ellipsoid referensi ---------- */
  const ELLIPSOIDS = {
    WGS84:   { nama: 'WGS 84',                 a: 6378137.0,   invF: 298.257223563 },
    GRS80:   { nama: 'GRS 1980 (SRGI2013/DGN95)', a: 6378137.0, invF: 298.257222101 },
    ID74:    { nama: 'Indonesian 1974 (ID74)', a: 6378160.0,   invF: 298.247 },
    BESSEL:  { nama: 'Bessel 1841 (Batavia)',  a: 6377397.155, invF: 299.1528128 },
    ANS:     { nama: 'Australian National (AGD84)', a: 6378160.0, invF: 298.25 },
    INTL24:  { nama: 'International 1924',     a: 6378388.0,   invF: 297.0 }
  };

  /* Turunan parameter ellipsoid: f, b, e^2, e'^2 */
  function ellipsoid(a, invF) {
    const f = 1 / invF;
    const b = a * (1 - f);
    const e2 = (a * a - b * b) / (a * a);      // eksentrisitas pertama kuadrat
    const ep2 = (a * a - b * b) / (b * b);     // eksentrisitas kedua kuadrat
    return { a, invF, f, b, e2, ep2 };
  }

  /* Jari-jari kelengkungan vertikal utama N (nu) */
  function radiusN(el, phi) {
    const s = Math.sin(phi);
    return el.a / Math.sqrt(1 - el.e2 * s * s);
  }
  /* Jari-jari kelengkungan meridian M */
  function radiusM(el, phi) {
    const s = Math.sin(phi);
    return el.a * (1 - el.e2) / Math.pow(1 - el.e2 * s * s, 1.5);
  }

  /* ---------- 2. Utilitas sudut ---------- */
  const toRad = d => d / RHO;
  const toDeg = r => r * RHO;

  /* derajat desimal -> {d, m, s, tanda} */
  function decToDMS(dec, digits) {
    const sign = dec < 0 ? -1 : 1;
    let x = Math.abs(dec);
    let d = Math.floor(x);
    let m = Math.floor((x - d) * 60);
    let s = ((x - d) * 60 - m) * 60;
    const p = Math.pow(10, digits == null ? 4 : digits);
    s = Math.round(s * p) / p;
    if (s >= 60) { s -= 60; m += 1; }
    if (m >= 60) { m -= 60; d += 1; }
    return { sign, d, m, s };
  }
  function dmsToDec(d, m, s, sign) {
    return (sign < 0 ? -1 : 1) * (Math.abs(d) + Math.abs(m) / 60 + Math.abs(s) / 3600);
  }

  /* ---------- 3. Geodetik -> Geosentrik (Hirvonen & Moritz) ----------
     X = (N + h) cos L cos B
     Y = (N + h) cos L sin B
     Z = [N (1 - e^2) + h] sin L                                       */
  function geodeticToGeocentric(el, phi, lam, h) {
    const N = radiusN(el, phi);
    const X = (N + h) * Math.cos(phi) * Math.cos(lam);
    const Y = (N + h) * Math.cos(phi) * Math.sin(lam);
    const Z = (N * (1 - el.e2) + h) * Math.sin(phi);
    return { X, Y, Z, langkah: { N, e2: el.e2, cosL: Math.cos(phi), sinL: Math.sin(phi) } };
  }

  /* ---------- 4a. Geosentrik -> Geodetik, Bowring (langsung) ----------
     p = sqrt(X^2 + Y^2) ; theta = atan(aZ / bp)
     L = atan[(Z + e'^2 b sin^3 theta) / (p - e^2 a cos^3 theta)]
     B = atan(Y / X) ; H = p / cos L - N                              */
  function bowring(el, X, Y, Z) {
    const p = Math.hypot(X, Y);
    const theta = Math.atan2(el.a * Z, el.b * p);
    const st = Math.sin(theta), ct = Math.cos(theta);
    const phi = Math.atan2(Z + el.ep2 * el.b * st * st * st,
                           p - el.e2 * el.a * ct * ct * ct);
    const lam = Math.atan2(Y, X);
    const N = radiusN(el, phi);
    const h = heightFromP(el, p, Z, phi, N);
    return { phi, lam, h, langkah: { p, theta, N } };
  }

  /* Tinggi ellipsoid. p/cos L - N (rumus materi); dekat kutub memakai
     Z/sin L - N(1-e^2) agar tidak membagi dengan cos L ~ 0.          */
  function heightFromP(el, p, Z, phi, N) {
    return Math.abs(Math.cos(phi)) > 1e-3
      ? p / Math.cos(phi) - N
      : Z / Math.sin(phi) - N * (1 - el.e2);
  }

  /* ---------- 4b. Geosentrik -> Geodetik, iteratif ----------
     Langkah 1-7 slide "Bowring's Reverse Transformation"            */
  function iterative(el, X, Y, Z, tolRad, maxIter) {
    tolRad = tolRad || 1e-12; maxIter = maxIter || 50;
    const lam = Math.atan2(Y, X);                              // langkah 1
    const p = Math.hypot(X, Y);                                // langkah 2
    let phiHat = Math.atan2(Z, p * (1 - el.e2));               // langkah 3
    const iter = [];
    let phi = phiHat, N = 0, h = 0;
    for (let i = 1; i <= maxIter; i++) {
      N = radiusN(el, phiHat);                                 // langkah 4
      h = heightFromP(el, p, Z, phiHat, N);                    // langkah 5
      phi = Math.atan2(Z, p * (1 - el.e2 * N / (N + h)));      // langkah 6
      const d = phi - phiHat;
      iter.push({ i, phiHat, phi, N, h, d });
      phiHat = phi;
      if (Math.abs(d) < tolRad) break;                         // langkah 7
    }
    N = radiusN(el, phi);
    h = heightFromP(el, p, Z, phi, N);
    return { phi, lam, h, iter, langkah: { p, N } };
  }

  /* ---------- 5. Kontrol hitungan: bolak-balik ---------- */
  function roundTrip(el, X, Y, Z, method) {
    const g = method === 'iteratif' ? iterative(el, X, Y, Z) : bowring(el, X, Y, Z);
    const c = geodeticToGeocentric(el, g.phi, g.lam, g.h);
    return { dX: c.X - X, dY: c.Y - Y, dZ: c.Z - Z };
  }

  /* =====================================================================
     6. MATRIKS 3x3 (pembantu)
     ===================================================================== */
  const mulMV = (M, v) => M.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const mulMM = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const T3 = M => [0, 1, 2].map(i => [0, 1, 2].map(j => M[j][i]));

  /* =====================================================================
     7. TOPOSENTRIK (Minggu 13)
     R(L,B) = [ -sin B         cos B          0     ]
              [ -sin L cos B  -sin L sin B    cos L ]
              [  cos L cos B   cos L sin B    sin L ]
     [E N U]^T = R (X_B - X_A)        X_B = k R^T [E N U]^T + X_A
     ===================================================================== */
  function rotENU(phi, lam) {
    const sp = Math.sin(phi), cp = Math.cos(phi), sl = Math.sin(lam), cl = Math.cos(lam);
    return [[-sl, cl, 0], [-sp * cl, -sp * sl, cp], [cp * cl, cp * sl, sp]];
  }
  /* geosentrik -> toposentrik terhadap titik acuan A (phiA, lamA, hA) */
  function geocentricToTopocentric(el, A, XB) {
    const XA = geodeticToGeocentric(el, A.phi, A.lam, A.h);
    const d = [XB[0] - XA.X, XB[1] - XA.Y, XB[2] - XA.Z];
    const R = rotENU(A.phi, A.lam);
    const [E, N, U] = mulMV(R, d);
    return Object.assign({ E, N, U, R, XA: [XA.X, XA.Y, XA.Z], d }, enuToPolar(E, N, U));
  }
  /* azimut, sudut miring m, jarak miring S, jarak datar, sudut zenit */
  function enuToPolar(E, N, U) {
    const Sh = Math.hypot(E, N), S = Math.hypot(E, N, U);
    let Az = Math.atan2(E, N); if (Az < 0) Az += 2 * Math.PI;
    const m = Math.atan2(U, Sh);
    return { Az, m, S, Sh, z: Math.PI / 2 - m };
  }
  /* E = S cos m sin Az ; N = S cos m cos Az ; U = S sin m */
  function polarToENU(Az, m, S) {
    return { E: S * Math.cos(m) * Math.sin(Az), N: S * Math.cos(m) * Math.cos(Az), U: S * Math.sin(m) };
  }
  function topocentricToGeocentric(el, A, E, N, U, k) {
    k = k == null ? 1 : k;
    const XA = geodeticToGeocentric(el, A.phi, A.lam, A.h);
    const RT = T3(rotENU(A.phi, A.lam));
    const r = mulMV(RT, [E, N, U]);
    return { X: XA.X + k * r[0], Y: XA.Y + k * r[1], Z: XA.Z + k * r[2], RT, XA: [XA.X, XA.Y, XA.Z], r };
  }

  /* =====================================================================
     8. TRANSFORMASI DATUM (Bursa-Wolf, Molodensky-Badekas, 3 parameter)
     Rotasi ω (sumbu X), θ (sumbu Y), κ (sumbu Z) - konvensi materi
     (Coordinate Frame):  R = R3(κ) R2(θ) R1(ω)
     Sudut kecil:  R = [ 1  κ -θ ; -κ  1  ω ; θ -ω  1 ]
     Bursa-Wolf:          X_B = λ R X_A + t,         λ = 1 + ds·1e-6
     Molodensky-Badekas:  X_B = X0 + t + λ R (X_A - X0)
     Position Vector (ArcGIS/EPSG 9606) = rotasi bertanda kebalikan.
     ===================================================================== */
  function rotFull(w, t, k) {
    const cw = Math.cos(w), sw = Math.sin(w), ct = Math.cos(t), st = Math.sin(t), ck = Math.cos(k), sk = Math.sin(k);
    return [
      [ck * ct, ck * st * sw + sk * cw, sk * sw - ck * st * cw],
      [-sk * ct, ck * cw - sk * st * sw, sk * st * cw + ck * sw],
      [st, -ct * sw, ct * cw]
    ];
  }
  function rotSmall(w, t, k) { return [[1, k, -t], [-k, 1, w], [t, -w, 1]]; }

  /* Ambil ω, θ, κ dari matriks rotasi penuh */
  function anglesFromR(R) {
    return { w: Math.atan2(-R[2][1], R[2][2]), t: Math.asin(Math.max(-1, Math.min(1, R[2][0]))), k: Math.atan2(-R[1][0], R[0][0]) };
  }

  /* p = {tx,ty,tz (m), rx,ry,rz (detik busur), ds (ppm), x0,y0,z0 (m, MB)}
     o = {model:'3p'|'bw'|'mb', conv:'CF'|'PV', small:bool, dir:'fwd'|'flip'|'exact'} */
  function datumMatrix(p, o) {
    let sgn = o.conv === 'PV' ? -1 : 1;
    let w = sgn * p.rx / RHO_SEC, t = sgn * p.ry / RHO_SEC, k = sgn * p.rz / RHO_SEC;
    let tx = p.tx, ty = p.ty, tz = p.tz, ds = p.ds;
    if (o.dir === 'flip') { w = -w; t = -t; k = -k; tx = -tx; ty = -ty; tz = -tz; ds = -ds; }
    if (o.model === '3p') { w = t = k = 0; ds = 0; }
    const R = o.small ? rotSmall(w, t, k) : rotFull(w, t, k);
    return { R, lam: 1 + ds * 1e-6, T: [tx, ty, tz], ang: { w, t, k } };
  }
  function helmert(XA, p, o) {
    const m = datumMatrix(p, o);
    const X0 = o.model === 'mb' ? [p.x0 || 0, p.y0 || 0, p.z0 || 0] : [0, 0, 0];
    if (o.dir === 'exact') {
      /* invers tepat: X_A = X0 + R^-1 (X_B - X0 - t) / λ */
      const Ri = inv3(m.R);
      const d = [XA[0] - X0[0] - m.T[0], XA[1] - X0[1] - m.T[1], XA[2] - X0[2] - m.T[2]];
      const r = mulMV(Ri, d);
      return { X: [X0[0] + r[0] / m.lam, X0[1] + r[1] / m.lam, X0[2] + r[2] / m.lam], R: Ri, lam: 1 / m.lam, T: m.T, X0, ang: m.ang };
    }
    const d = [XA[0] - X0[0], XA[1] - X0[1], XA[2] - X0[2]];
    const r = mulMV(m.R, d);
    return { X: [X0[0] + m.T[0] + m.lam * r[0], X0[1] + m.T[1] + m.lam * r[1], X0[2] + m.T[2] + m.lam * r[2]], R: m.R, lam: m.lam, T: m.T, X0, ang: m.ang };
  }
  function inv3(M) {
    const [a, b, c] = M[0], [d, e, f] = M[1], [g, h, i] = M[2];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
            [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
            [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
  }

  /* ---------- Aljabar matriks umum untuk kuadrat terkecil ---------- */
  function invN(M) {                         // Gauss-Jordan dengan pivot parsial
    const n = M.length, A = M.map((r, i) => r.concat(Array.from({ length: n }, (_, j) => +(i === j))));
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-300) throw new Error('Matriks normal singular: titik sekutu kurang atau segaris.');
      [A[c], A[p]] = [A[p], A[c]];
      const v = A[c][c]; for (let j = 0; j < 2 * n; j++) A[c][j] /= v;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; if (f) for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j]; }
    }
    return A.map(r => r.slice(n));
  }
  const AtA = A => A[0].map((_, i) => A[0].map((_, j) => A.reduce((s, r) => s + r[i] * r[j], 0)));
  const AtL = (A, L) => A[0].map((_, i) => A.reduce((s, r, k) => s + r[i] * L[k], 0));

  /* ---------- 8b. Estimasi parameter, model linear sudut kecil (slide) ----------
     Persamaan per titik (x_A -> x_B), parameter X = [Δx Δy Δz Δλ κ θ ω]:
       x_B - x_A = Δx + Δλ x_A + κ y_A - θ z_A
       y_B - y_A = Δy + Δλ y_A - κ x_A + ω z_A
       z_B - z_A = Δz + Δλ z_A + θ x_A - ω y_A
     Matriks A sama dengan slide; F = x_A - x_B; X = (A^T A)^-1 A^T (-F)
     (bentuk umum slide dengan P = I dan B = [I -I] menghasilkan solusi yang sama).
     mb = true -> Molodensky-Badekas: x_A pada kolom skala & rotasi diganti (x_A - x̄_A). */
  function estimateLinear(pairs, mb) {
    const n = pairs.length;
    if (n < 3) throw new Error('Minimal 3 titik sekutu untuk 7 parameter.');
    const c = mb ? [0, 1, 2].map(i => pairs.reduce((s, p) => s + p.a[i], 0) / n) : [0, 0, 0];
    const SC = 1e6;   // penskalaan kolom agar matriks normal terkondisi baik
    const A = [], L = [];
    for (const p of pairs) {
      const [x, y, z] = [(p.a[0] - c[0]) / SC, (p.a[1] - c[1]) / SC, (p.a[2] - c[2]) / SC];
      A.push([1, 0, 0, x, y, -z, 0]); L.push(p.b[0] - p.a[0]);
      A.push([0, 1, 0, y, -x, 0, z]); L.push(p.b[1] - p.a[1]);
      A.push([0, 0, 1, z, 0, x, -y]); L.push(p.b[2] - p.a[2]);
    }
    const Qs = invN(AtA(A)), Xs = mulMV7(Qs, AtL(A, L));
    const V = A.map((r, i) => r.reduce((s, a, j) => s + a * Xs[j], 0) - L[i]);
    const dof = 3 * n - 7, vtv = V.reduce((s, v) => s + v * v, 0);
    const s0 = dof > 0 ? Math.sqrt(vtv / dof) : NaN;
    const scl = [1, 1, 1, 1 / SC, 1 / SC, 1 / SC, 1 / SC];
    const X = Xs.map((v, i) => v * scl[i]);
    const sd = Qs.map((r, i) => (isFinite(s0) ? s0 : 0) * Math.sqrt(r[i]) * scl[i]);
    const Araw = A.slice(0, 6).map(r => r.map((v, j) => j > 2 ? v * SC : v));
    return { X, sd, V, s0, dof, vtv, c, A: Araw, L: L.slice(0, 6), n,
      p: { tx: X[0], ty: X[1], tz: X[2], ds: X[3] * 1e6, rz: X[4] * RHO_SEC, ry: X[5] * RHO_SEC, rx: X[6] * RHO_SEC,
           x0: c[0], y0: c[1], z0: c[2] } };
  }
  function mulMV7(M, v) { return M.map(r => r.reduce((s, a, j) => s + a * v[j], 0)); }

  /* ---------- 8c. Estimasi parameter, rotasi penuh (non-linear) ----------
     Nilai awal: metode kuaternion Horn (1987), lalu Gauss-Newton pada model
     X_B = λ R3(κ)R2(θ)R1(ω) X_A + t (untuk rotasi besar, mis. sistem lokal). */
  function estimateFull(pairs) {
    const n = pairs.length;
    if (n < 3) throw new Error('Minimal 3 titik sekutu untuk 7 parameter.');
    const ca = [0, 1, 2].map(i => pairs.reduce((s, p) => s + p.a[i], 0) / n);
    const cb = [0, 1, 2].map(i => pairs.reduce((s, p) => s + p.b[i], 0) / n);
    const a = pairs.map(p => p.a.map((v, i) => v - ca[i])), b = pairs.map(p => p.b.map((v, i) => v - cb[i]));
    const S = [0, 1, 2].map(i => [0, 1, 2].map(j => a.reduce((s, _, k) => s + a[k][i] * b[k][j], 0)));
    const [Sxx, Sxy, Sxz] = S[0], [Syx, Syy, Syz] = S[1], [Szx, Szy, Szz] = S[2];
    const Nm = [
      [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx],
      [Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
      [Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
      [Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz]
    ];
    const q = jacobiMaxEig(Nm);
    const [q0, qx, qy, qz] = q;
    const Rq = [
      [q0 * q0 + qx * qx - qy * qy - qz * qz, 2 * (qx * qy - q0 * qz), 2 * (qx * qz + q0 * qy)],
      [2 * (qy * qx + q0 * qz), q0 * q0 - qx * qx + qy * qy - qz * qz, 2 * (qy * qz - q0 * qx)],
      [2 * (qz * qx - q0 * qy), 2 * (qz * qy + q0 * qx), q0 * q0 - qx * qx - qy * qy + qz * qz]
    ];
    let num = 0, den = 0;
    a.forEach((v, i) => { const r = mulMV(Rq, v); num += r[0] * b[i][0] + r[1] * b[i][1] + r[2] * b[i][2]; den += v[0] * v[0] + v[1] * v[1] + v[2] * v[2]; });
    const lam0 = num / den, ang = anglesFromR(Rq), r0 = mulMV(Rq, ca);
    // parameter: [w, t, k, tx, ty, tz, lam]
    let P = [ang.w, ang.t, ang.k, cb[0] - lam0 * r0[0], cb[1] - lam0 * r0[1], cb[2] - lam0 * r0[2], lam0];
    const model = (P, xa) => { const r = mulMV(rotFull(P[0], P[1], P[2]), xa); return [P[3] + P[6] * r[0], P[4] + P[6] * r[1], P[5] + P[6] * r[2]]; };
    const resid = P => pairs.flatMap(p => { const m = model(P, p.a); return [m[0] - p.b[0], m[1] - p.b[1], m[2] - p.b[2]]; });
    const hs = [1e-7, 1e-7, 1e-7, 1e-3, 1e-3, 1e-3, 1e-9];
    let J, it = 0;
    for (; it < 15; it++) {
      const r = resid(P);
      J = r.map(() => new Array(7));
      for (let j = 0; j < 7; j++) {
        const P1 = P.slice(); P1[j] += hs[j]; const P2 = P.slice(); P2[j] -= hs[j];
        const r1 = resid(P1), r2 = resid(P2);
        for (let i = 0; i < r.length; i++) J[i][j] = (r1[i] - r2[i]) / (2 * hs[j]);
      }
      const d = mulMV7(invN(AtA(J)), AtL(J, r.map(v => -v)));
      P = P.map((v, j) => v + d[j]);
      if (Math.max(...d.slice(0, 3).map(Math.abs)) < 1e-10 && Math.max(...d.slice(3, 6).map(Math.abs)) < 1e-5) { it++; break; }
    }
    const V = resid(P), dof = 3 * n - 7, vtv = V.reduce((s, v) => s + v * v, 0), s0 = dof > 0 ? Math.sqrt(vtv / dof) : NaN;
    const Q = invN(AtA(J)), sd = Q.map((r, i) => (isFinite(s0) ? s0 : 0) * Math.sqrt(r[i]));
    return { P, V, s0, dof, vtv, iter: it, n, sd, horn: { q, lam0 },
      p: { rx: P[0] * RHO_SEC, ry: P[1] * RHO_SEC, rz: P[2] * RHO_SEC, tx: P[3], ty: P[4], tz: P[5], ds: (P[6] - 1) * 1e6 },
      sdp: { rx: sd[0] * RHO_SEC, ry: sd[1] * RHO_SEC, rz: sd[2] * RHO_SEC, tx: sd[3], ty: sd[4], tz: sd[5], ds: sd[6] * 1e6 } };
  }
  function jacobiMaxEig(M) {               // eigenvektor dari nilai eigen terbesar (matriks simetris)
    const n = M.length; const A = M.map(r => r.slice()); const Vv = A.map((_, i) => A.map((_, j) => +(i === j)));
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] * A[i][j];
      if (off < 1e-30) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; }
        for (let k = 0; k < n; k++) { const vkp = Vv[k][p], vkq = Vv[k][q]; Vv[k][p] = c * vkp - s * vkq; Vv[k][q] = s * vkp + c * vkq; }
      }
    }
    let m = 0; for (let i = 1; i < n; i++) if (A[i][i] > A[m][m]) m = i;
    return Vv.map(r => r[m]);
  }

  /* =====================================================================
     9. PROYEKSI TRANSVERSE MERCATOR: UTM dan TM-3 (Minggu 15)
     UTM : lebar 6°, k0 = 0,9996, FE = 500.000, FN = 0 (U) / 10.000.000 (S)
     TM-3: lebar 3°, k0 = 0,9999, FE = 200.000, FN = 1.500.000
     ===================================================================== */
  const SYS = {
    UTM: { k0: 0.9996, FE: 500000, FNs: 10000000, FNn: 0, dB0: 3 },
    TM3: { k0: 0.9999, FE: 200000, FNs: 1500000, FNn: 1500000, dB0: 1.5 }
  };
  function utmZone(lonDeg) { return Math.min(60, Math.max(1, Math.floor((lonDeg + 180) / 6) + 1)); }
  function utmCM(z) { return -183 + 6 * z; }
  /* zona TM-3 ditulis "49.1" (setengah barat zona UTM 49) atau "49.2" (setengah timur) */
  function tm3Zone(lonDeg) { const z = utmZone(lonDeg); return z + '.' + (lonDeg < utmCM(z) ? 1 : 2); }
  function tm3CM(zs) { const [z, s] = String(zs).split('.').map(Number); return utmCM(z) + (s === 1 ? -1.5 : 1.5); }
  function zoneCM(sys, zone) { return sys === 'UTM' ? utmCM(+zone) : tm3CM(zone); }
  function autoZone(sys, lonDeg) { return sys === 'UTM' ? utmZone(lonDeg) : tm3Zone(lonDeg); }
  function neighbourZone(sys, zone, side) {        // side: 'W' atau 'E'
    if (sys === 'UTM') { let z = +zone + (side === 'W' ? -1 : 1); if (z < 1) z = 60; if (z > 60) z = 1; return z; }
    let [z, s] = String(zone).split('.').map(Number);
    if (side === 'W') { if (s === 2) s = 1; else { s = 2; z = z - 1 < 1 ? 60 : z - 1; } }
    else { if (s === 1) s = 2; else { s = 1; z = z + 1 > 60 ? 1 : z + 1; } }
    return z + '.' + s;
  }

  /* ---------- 9a. Deret Krüger (Karney 2011, orde n^6) ---------- */
  function krugerCoef(el) {
    const n = el.f / (2 - el.f), n2 = n * n, n3 = n2 * n, n4 = n3 * n, n5 = n4 * n, n6 = n5 * n;
    const A = el.a / (1 + n) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
    const al = [0,
      n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180 - 127 * n5 / 288 + 7891 * n6 / 37800,
      13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440 + 281 * n5 / 630 - 1983433 * n6 / 1935360,
      61 * n3 / 240 - 103 * n4 / 140 + 15061 * n5 / 26880 + 167603 * n6 / 181440,
      49561 * n4 / 161280 - 179 * n5 / 168 + 6601661 * n6 / 7257600,
      34729 * n5 / 80640 - 3418889 * n6 / 1995840,
      212378941 * n6 / 319334400];
    const be = [0,
      n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360 - 81 * n5 / 512 + 96199 * n6 / 604800,
      n2 / 48 + n3 / 15 - 437 * n4 / 1440 + 46 * n5 / 105 - 1118711 * n6 / 3870720,
      17 * n3 / 480 - 37 * n4 / 840 - 209 * n5 / 4480 + 5569 * n6 / 90720,
      4397 * n4 / 161280 - 11 * n5 / 504 - 830251 * n6 / 7257600,
      4583 * n5 / 161280 - 108847 * n6 / 3991680,
      20648693 * n6 / 638668800];
    const de = [0,
      2 * n - 2 * n2 / 3 - 2 * n3 + 116 * n4 / 45 + 26 * n5 / 45 - 2854 * n6 / 675,
      7 * n2 / 3 - 8 * n3 / 5 - 227 * n4 / 45 + 2704 * n5 / 315 + 2323 * n6 / 945,
      56 * n3 / 15 - 136 * n4 / 35 - 1262 * n5 / 105 + 73814 * n6 / 2835,
      4279 * n4 / 630 - 332 * n5 / 35 - 399572 * n6 / 14175,
      4174 * n5 / 315 - 144838 * n6 / 6237,
      601676 * n6 / 22275];
    return { n, A, al, be, de };
  }
  /* hasil x = koordinat umum timur (tanpa FE), y = koordinat umum utara (tanpa FN) */
  function krugerFwd(el, phi, lam, lam0, k0) {
    const K = krugerCoef(el), n = K.n, dl = lam - lam0, c = 2 * Math.sqrt(n) / (1 + n);
    const t = Math.sinh(Math.atanh(Math.sin(phi)) - c * Math.atanh(c * Math.sin(phi)));
    const xi1 = Math.atan2(t, Math.cos(dl)), eta1 = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
    let xi = xi1, eta = eta1, sg = 1, tau = 0;
    for (let j = 1; j <= 6; j++) {
      xi += K.al[j] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
      eta += K.al[j] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
      sg += 2 * j * K.al[j] * Math.cos(2 * j * xi1) * Math.cosh(2 * j * eta1);
      tau += 2 * j * K.al[j] * Math.sin(2 * j * xi1) * Math.sinh(2 * j * eta1);
    }
    const x = k0 * K.A * eta, y = k0 * K.A * xi;
    const tl = Math.tan(dl), st = Math.sqrt(1 + t * t);
    const gamma = Math.atan2(tau * st + sg * t * tl, sg * st - tau * t * tl);
    const k = k0 * K.A / el.a * Math.sqrt((1 + Math.pow((1 - n) / (1 + n) * Math.tan(phi), 2)) * (sg * sg + tau * tau) / (t * t + Math.cos(dl) * Math.cos(dl)));
    return { x, y, k, gamma, K, xi1, eta1, t };
  }
  function krugerInv(el, x, y, lam0, k0) {
    const K = krugerCoef(el), xi = y / (k0 * K.A), eta = x / (k0 * K.A);
    let xi1 = xi, eta1 = eta;
    for (let j = 1; j <= 6; j++) {
      xi1 -= K.be[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      eta1 -= K.be[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }
    const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
    let phi = chi; for (let j = 1; j <= 6; j++) phi += K.de[j] * Math.sin(2 * j * chi);
    const lam = lam0 + Math.atan2(Math.sinh(eta1), Math.cos(xi1));
    return { phi, lam, xi1, eta1, chi };
  }

  /* ---------- 9b. Deret Taylor / Redfearn sesuai slide Minggu 15 ----------
     ΔB = B - B0 (detik) ; X = a1 ΔB + a3 ΔB^3 + a5 ΔB^5 ; Y = a0 + a2 ΔB^2 + a4 ΔB^4
     G = E0 (L/ρ) + E2 sin 2L + E4 sin 4L + E6 sin 6L  (busur meridian)        */
  function taylorFwd(el, phi, lam, lam0, k0) {
    const e2 = el.e2, e4 = e2 * e2, e6 = e4 * e2, a = el.a, r = RHO_SEC;
    const E0 = a * (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256);
    const E2 = -a * (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024);
    const E4 = a * (15 * e4 / 256 + 45 * e6 / 1024);
    const E6 = -a * (35 * e6 / 3072);
    const G = E0 * phi + E2 * Math.sin(2 * phi) + E4 * Math.sin(4 * phi) + E6 * Math.sin(6 * phi);
    const N = radiusN(el, phi), M = radiusM(el, phi), nm = N / M;
    const s = Math.sin(phi), c = Math.cos(phi), t2 = Math.tan(phi) ** 2;
    const dB = (lam - lam0) * r;                                       // detik busur
    const a0 = k0 * G;
    const a1 = k0 * N * c / r;
    const a2 = k0 * N * s * c / (2 * r ** 2);
    const a3 = k0 * N * c ** 3 * (nm - t2) / (6 * r ** 3);
    const a4 = k0 * N * s * c ** 3 * (4 * nm * nm + nm - t2) / (24 * r ** 4);
    const a5 = k0 * N * c ** 5 * (14 * nm - 18 * t2 - 9) / (120 * r ** 5);
    const x = a1 * dB + a3 * dB ** 3 + a5 * dB ** 5;
    const y = a0 + a2 * dB ** 2 + a4 * dB ** 4;
    return { x, y, dB, G, E0, E2, E4, E6, N, M, a0, a1, a2, a3, a4, a5 };
  }

  /* ---------- 9c. Geodetik <-> koordinat proyeksi lengkap ---------- */
  function toProjection(el, sys, phi, lam, zone, method) {
    const P = SYS[sys]; zone = zone || autoZone(sys, lam * RHO);
    const lam0 = zoneCM(sys, zone) / RHO;
    const f = method === 'taylor' ? taylorFwd(el, phi, lam, lam0, P.k0) : krugerFwd(el, phi, lam, lam0, P.k0);
    const south = phi < 0, FN = south ? P.FNs : P.FNn;
    return { zone, hemi: south ? 'S' : 'U', E: P.FE + f.x, N: FN + f.y, x: f.x, y: f.y, lam0, FE: P.FE, FN, k0: P.k0, d: f, k: f.k, gamma: f.gamma };
  }
  function fromProjection(el, sys, zone, hemi, E, N) {
    const P = SYS[sys], lam0 = zoneCM(sys, zone) / RHO;
    const x = E - P.FE, y = N - (hemi === 'S' ? P.FNs : P.FNn);
    const g = krugerInv(el, x, y, lam0, P.k0);
    return Object.assign(g, { x, y, lam0 });
  }

  /* ---------- 9d. Transformasi antar zona metode Gotthard (Minggu 15) ----------
     x, y : koordinat umum titik R di zona asal (y bernilai mutlak, seperti slide)
     side : 'W' (zona tujuan di barat) atau 'E' (di timur)                        */
  function gotthard(el, sys, zoneFrom, x, y, side, literal) {
    const P = SYS[sys], k0 = P.k0;
    const zoneTo = neighbourZone(sys, zoneFrom, side);
    const Ao = 0.9983243;
    const Lo = y / (el.a * Ao * k0);                             // radian (= Y/(a Ao Ko) ρ" dalam detik)
    const dBo = P.dB0 / RHO;                                     // radian, selalu positif
    // Po di meridian batas: di zona tujuan ΔB = +ΔBo (barat) atau -ΔBo (timur)
    const lam0To = zoneCM(sys, zoneTo) / RHO;
    const lamBound = lam0To + (side === 'W' ? dBo : -dBo);
    const po = krugerFwd(el, Lo, lamBound, lam0To, k0);
    const Xo = po.x, Yo = po.y;                                   // di zona tujuan
    const xo = -Xo, yo = Yo;                                      // di zona asal (|Xo|=|xo|, |Yo|=|yo|)
    const dx = x - xo, dy = y - yo;
    const No = radiusN(el, Lo) * k0;
    const s = Math.sin(Lo), c = Math.cos(Lo), t2 = Math.tan(Lo) ** 2, ep = el.ep2 * c * c;
    const k1 = 1 / (3 * No * No) * c * c * (3 - 4 * t2) * dBo ** 2;
    let k2 = -1 / (3 * No * No) * s * (1 + 5 * t2) * dBo - 1 / (9 * No * No) * s * c * c * (37 - 26 * t2) * dBo ** 3;
    let k3 = -1 / No * c * (1 + ep) * dBo + 1 / (6 * No) * c ** 3 * (1 + 31 * t2) * dBo ** 3;
    const k4 = 3 / No * s * c * (1 + ep) * dBo ** 2 + 1 / (2 * No) * s * c ** 3 * (1 - 13 * t2) * dBo ** 4;
    const k5 = -2 * s * s * dBo ** 2 - 2 / 3 * s * s * c * c * (2 - t2) * dBo ** 4;
    let k6 = -2 * s * dBo - 2 / 3 * s * c * c * (1 - 2 * t2 + 3 * ep) * dBo ** 3 - 2 / 15 * s * c ** 4 * (2 - 11 * t2 + 2 * t2 * t2) * dBo ** 5;
    const kh = { k2, k3, k6 };
    /* literal = tanda persis seperti slide (k2,k3,k6 dibalik untuk barat -> timur,
       Y = Yo + Δy + K5Δy - K6Δx). Versi terkoreksi (bawaan): tanda k2,k3,k6 dibalik
       bila zona tujuan di BARAT dan Y = Yo + Δy + K5Δy + K6Δx, sehingga hasilnya
       konform dan sesuai metode langsung (diuji, selisih < 0,1 m s/d 2° dari batas zona). */
    const flip = literal ? side === 'E' : side === 'W';
    if (flip) { k2 = -k2; k3 = -k3; k6 = -k6; }
    const K3 = k1 * dx - k2 * dy + k3, K4 = k1 * dy + k2 * dx + k4;
    const K5 = K3 * dx - K4 * dy + k5, K6 = K3 * dy + K4 * dx + k6;
    const X = Xo + dx + K5 * dx - K6 * dy;
    const Y = Yo + dy + K5 * dy + (literal ? -1 : 1) * K6 * dx;
    return { zoneTo, X, Y, Lo, Xo, Yo, xo, yo, dx, dy, No, dBo, k1, k2, k3, k4, k5, k6, kh, K3, K4, K5, K6, lamBound, flip, literal: !!literal };
  }
  /* metode langsung (kontrol): zona asal -> geodetik -> zona tujuan */
  function zoneDirect(el, sys, zoneFrom, x, y, side) {
    const P = SYS[sys], zoneTo = neighbourZone(sys, zoneFrom, side);
    const g = krugerInv(el, x, y, zoneCM(sys, zoneFrom) / RHO, P.k0);
    const f = krugerFwd(el, g.phi, g.lam, zoneCM(sys, zoneTo) / RHO, P.k0);
    return { zoneTo, X: f.x, Y: f.y, phi: g.phi, lam: g.lam };
  }

  const api = { RHO, RHO_SEC, ELLIPSOIDS, ellipsoid, radiusN, radiusM, toRad, toDeg,
                decToDMS, dmsToDec, geodeticToGeocentric, bowring, iterative, roundTrip,
                mulMV, mulMM, T3, rotENU, geocentricToTopocentric, enuToPolar, polarToENU, topocentricToGeocentric,
                rotFull, rotSmall, anglesFromR, datumMatrix, helmert, inv3, estimateLinear, estimateFull,
                SYS, utmZone, utmCM, tm3Zone, tm3CM, zoneCM, autoZone, neighbourZone,
                krugerFwd, krugerInv, taylorFwd, toProjection, fromProjection, gotthard, zoneDirect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GT = api;
})(this);
