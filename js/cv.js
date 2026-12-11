/* Computer vision in the browser: road photo -> normal / pothole / damaged.
   Runs the CNN trained in ml/cv/train_cv.py (MobileNetV2 fine-tuned with TensorFlow/Keras).
   Weights come from js/cv-model.js. No library and no server: convolution, depthwise
   convolution, residual add, pooling and dense layers are plain loops, so it works offline.
   BatchNorm is already folded into the convolutions by the exporter; conv weights are
   int8 with one scale per output channel (4x smaller file). */
const CV = (() => {
  const M = window.ROAD_CV_MODEL || null;

  function b64ToInt8(s) {
    const bin = atob(s), out = new Int8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = (bin.charCodeAt(i) << 24) >> 24;
    return out;
  }
  // de-quantise once: w[i] = q[i] * scale[out channel]
  function weights(L) {
    if (L._w) return L._w;
    const q = b64ToInt8(L.q), w = new Float32Array(q.length), co = L.scale.length;
    for (let i = 0; i < q.length; i++) w[i] = q[i] * L.scale[i % co];
    return (L._w = w);
  }
  const act = (y, a) => {
    if (a === 'relu6') for (let i = 0; i < y.length; i++) { const v = y[i]; y[i] = v < 0 ? 0 : v > 6 ? 6 : v; }
    else if (a === 'relu') for (let i = 0; i < y.length; i++) if (y[i] < 0) y[i] = 0;
    return y;
  };
  const outSize = (n, k, s, p0, p1) => Math.floor((n + p0 + p1 - k) / s) + 1;

  // standard conv; x is HWC. Weight order [ky][kx][in][out] (Keras HWIO)
  function conv(t, L) {
    const { h, w, c: ci, d: x } = t, { k, s, pad: [pt, pl, pb, pr] } = L, co = L.scale.length, W = weights(L), b = L.b;
    const oh = outSize(h, k, s, pt, pb), ow = outSize(w, k, s, pl, pr), y = new Float32Array(oh * ow * co);
    for (let oy = 0; oy < oh; oy++) for (let ox = 0; ox < ow; ox++) {
      const o = (oy * ow + ox) * co;
      for (let c = 0; c < co; c++) y[o + c] = b[c];
      for (let ky = 0; ky < k; ky++) {
        const sy = oy * s + ky - pt; if (sy < 0 || sy >= h) continue;
        for (let kx = 0; kx < k; kx++) {
          const sx = ox * s + kx - pl; if (sx < 0 || sx >= w) continue;
          const xi = (sy * w + sx) * ci, wi = (ky * k + kx) * ci * co;
          for (let i = 0; i < ci; i++) {
            const v = x[xi + i]; if (v === 0) continue;
            const wr = wi + i * co;
            for (let c = 0; c < co; c++) y[o + c] += v * W[wr + c];
          }
        }
      }
    }
    return { h: oh, w: ow, c: co, d: act(y, L.act) };
  }
  // depthwise conv: one k x k filter per channel. Weight order [ky][kx][c]
  function dw(t, L) {
    const { h, w, c, d: x } = t, { k, s, pad: [pt, pl, pb, pr] } = L, W = weights(L), b = L.b;
    const oh = outSize(h, k, s, pt, pb), ow = outSize(w, k, s, pl, pr), y = new Float32Array(oh * ow * c);
    for (let oy = 0; oy < oh; oy++) for (let ox = 0; ox < ow; ox++) {
      const o = (oy * ow + ox) * c;
      for (let j = 0; j < c; j++) y[o + j] = b[j];
      for (let ky = 0; ky < k; ky++) {
        const sy = oy * s + ky - pt; if (sy < 0 || sy >= h) continue;
        for (let kx = 0; kx < k; kx++) {
          const sx = ox * s + kx - pl; if (sx < 0 || sx >= w) continue;
          const xi = (sy * w + sx) * c, wi = (ky * k + kx) * c;
          for (let j = 0; j < c; j++) y[o + j] += x[xi + j] * W[wi + j];
        }
      }
    }
    return { h: oh, w: ow, c, d: act(y, L.act) };
  }
  function dense(t, L) {
    const W = weights(L), co = L.scale.length, y = Float32Array.from(L.b), x = t.d;
    for (let i = 0; i < x.length; i++) { const v = x[i]; if (v === 0) continue; const r = i * co; for (let j = 0; j < co; j++) y[j] += v * W[r + j]; }
    if (L.act === 'softmax') { const m = Math.max(...y); let s = 0; for (let j = 0; j < co; j++) { y[j] = Math.exp(y[j] - m); s += y[j]; } for (let j = 0; j < co; j++) y[j] /= s; }
    return { h: 1, w: 1, c: co, d: y };
  }

  // x: Float32Array size*size*channels, values already scaled as the model expects
  function run(x) {
    const vals = { input: { h: M.size, w: M.size, c: M.channels, d: x } };
    let last = vals.input;
    for (const L of M.layers) {
      const t = vals[L.in[0]];
      if (L.op === 'conv') last = conv(t, L);
      else if (L.op === 'dw') last = dw(t, L);
      else if (L.op === 'add') { const u = vals[L.in[1]], y = Float32Array.from(t.d); for (let i = 0; i < y.length; i++) y[i] += u.d[i]; last = { ...t, d: y }; }
      else if (L.op === 'gap') { const g = new Float32Array(t.c), n = t.h * t.w; for (let i = 0; i < n; i++) for (let k = 0; k < t.c; k++) g[k] += t.d[i * t.c + k]; for (let k = 0; k < t.c; k++) g[k] /= n; last = { h: 1, w: 1, c: t.c, d: g }; }
      else if (L.op === 'dense') last = dense(t, L);
      vals[L.name] = last;
    }
    return Array.from(last.d);
  }

  // Same preprocessing as Python: centre square crop, resize, grayscale (ITU-R 601 luma, as PIL), scale
  function pixels(img) {
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, s = Math.min(W, H);
    const cv = document.createElement('canvas'); cv.width = cv.height = M.size;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(img, (W - s) / 2, (H - s) / 2, s, s, 0, 0, M.size, M.size);
    const d = g.getImageData(0, 0, M.size, M.size).data, x = new Float32Array(M.size * M.size);
    const [mul, add] = M.scaleIn;
    for (let i = 0, j = 0; i < d.length; i += 4) x[j++] = ((d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 / 255) * mul + add;
    return x;
  }

  /* Classify an <img>. One pass on the phone (about 3 s on a laptop): the Python server
     also averages with the mirror image (test: 96.0% vs 95.6% damaged-or-not).
     Returns { label, conf, probs: {normal, pothole, damaged}, problem, ms } */
  function classify(img) {
    const t0 = performance.now();
    const p = run(pixels(img));
    let best = 0; p.forEach((v, i) => { if (v > p[best]) best = i; });
    const probs = {}; M.classes.forEach((c, i) => { probs[c] = p[i]; });
    return { label: M.classes[best], conf: p[best], probs, problem: 1 - probs.normal, ms: Math.round(performance.now() - t0) };
  }

  // Self-test against the answer Keras gave for one test photo (no mirror)
  function selfTest() {
    const p = run(Float32Array.from(M.check.x));
    return Math.max(...p.map((v, i) => Math.abs(v - M.check.p[i])));
  }

  return { ready: !!M, classify, selfTest,
    info: M && { classes: M.classes, accuracy: M.metrics.accuracy, problemAccuracy: M.metrics.problem_accuracy, testPhotos: M.metrics.test_photos, model: M.name } };
})();
