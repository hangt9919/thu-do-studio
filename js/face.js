"use strict";
// Keeps the model's own face after the AI adds accessories: finds the face in both images (MediaPipe, free, on this
// device), aligns the original inner face (brows to chin) onto the edited photo and blends it in softly.
window.FACE = (() => {
  const VER = "0.10.14", BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@" + VER;
  const MODEL = [new URL("mp/face_landmarker.task", location.href).href, "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"];
  const OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
  const KEY = [33,133,362,263,1,61,291,199,168,4];
  let lm = null;
  async function det() {
    if (lm) return lm;
    const v = await import(BASE + "/vision_bundle.mjs"); const fs = await v.FilesetResolver.forVisionTasks(BASE + "/wasm"); let err;
    for (const u of MODEL) { try { lm = await v.FaceLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: u, delegate: "CPU" }, runningMode: "IMAGE", numFaces: 1 }); return lm; } catch (e) { err = e; } }
    throw err;
  }
  // landmarks in image pixels; tries the whole image, then zoomed crops of the upper part (small face in a full-body shot)
  async function find(bm) {
    const L = await det(); const W = bm.width, H = bm.height;
    const tries = [[0, 0, W, H], [0, 0, W, H * .5], [W * .15, 0, W * .7, H * .35], [W * .25, 0, W * .5, H * .25]];
    for (const [x, y, w, h] of tries) {
      const s = Math.min(1, 1024 / Math.max(w, h)) * (w < W ? Math.max(1, 640 / w) : 1);
      const c = document.createElement("canvas"); c.width = Math.round(w * s); c.height = Math.round(h * s);
      c.getContext("2d").drawImage(bm, x, y, w, h, 0, 0, c.width, c.height);
      const r = L.detect(c); const f = r.faceLandmarks && r.faceLandmarks[0];
      if (f) return f.map(p => [x + p.x * w, y + p.y * h]);
    }
    return null;
  }
  function sim(a, b) {   // similarity transform (scale + rotation + shift) mapping points a -> b
    const n = a.length; let ax = 0, ay = 0, bx = 0, by = 0;
    for (let i = 0; i < n; i++) { ax += a[i][0]; ay += a[i][1]; bx += b[i][0]; by += b[i][1]; }
    ax /= n; ay /= n; bx /= n; by /= n; let sxx = 0, sxy = 0, na = 0;
    for (let i = 0; i < n; i++) { const x = a[i][0] - ax, y = a[i][1] - ay, u = b[i][0] - bx, v = b[i][1] - by; sxx += x * u + y * v; sxy += x * v - y * u; na += x * x + y * y; }
    const p = sxx / na, q = sxy / na; return [p, q, -q, p, bx - (p * ax - q * ay), by - (q * ax + p * ay)];
  }
  // returns a PNG blob, or null when a face is not found in one of the images
  async function keep(origBlob, editBlob) {
    const A = await createImageBitmap(origBlob), B = await createImageBitmap(editBlob);
    const fa = await find(A), fb = await find(B); if (!fa || !fb) return null;
    const T = sim(KEY.map(i => fa[i]), KEY.map(i => fb[i]));
    const s = Math.hypot(T[0], T[1]); if (s < .2 || s > 5) return null;
    const W = B.width, H = B.height;
    const face = document.createElement("canvas"); face.width = W; face.height = H; const g = face.getContext("2d");
    g.setTransform(...T); g.drawImage(A, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0);
    // inner face only: eyebrows down to the chin, cheeks narrowed (hair, ears, earrings and jaw outline stay from the edit)
    const m = document.createElement("canvas"); m.width = W; m.height = H; const mg = m.getContext("2d");
    const cx = OVAL.reduce((t, i) => t + fb[i][0], 0) / OVAL.length, cy = OVAL.reduce((t, i) => t + fb[i][1], 0) / OVAL.length;
    const browY = (fb[105][1] + fb[334][1]) / 2, N = 16; mg.fillStyle = "rgba(255,255,255," + (1.7 / N) + ")";
    for (let k = 0; k < N; k++) {
      const r = .62 + .26 * (k / (N - 1)); mg.beginPath();
      OVAL.forEach((i, j) => { const x = cx + (fb[i][0] - cx) * r * .92; let y = cy + (fb[i][1] - cy) * r; if (y < browY) y = browY - (browY - y) * .25; j ? mg.lineTo(x, y) : mg.moveTo(x, y); });
      mg.closePath(); mg.fill();
    }
    const ed = document.createElement("canvas"); ed.width = W; ed.height = H; const eg = ed.getContext("2d"); eg.drawImage(B, 0, 0);
    // colour match: original face tone -> edited face tone (per-channel gain inside the solid part of the mask)
    const bx = Math.max(0, Math.floor(cx - 60 * s)), by = Math.max(0, Math.floor(cy - 60 * s));
    const bw = Math.min(W - bx, Math.ceil(120 * s)), bh = Math.min(H - by, Math.ceil(120 * s));
    if (bw > 4 && bh > 4) {
      const P = eg.getImageData(bx, by, bw, bh).data, Q = g.getImageData(bx, by, bw, bh).data, M = mg.getImageData(bx, by, bw, bh).data;
      const sp = [0, 0, 0], sq = [0, 0, 0]; let n = 0;
      for (let i = 0; i < M.length; i += 4) if (M[i + 3] > 240 && Q[i + 3] > 250) { for (let c = 0; c < 3; c++) { sp[c] += P[i + c]; sq[c] += Q[i + c]; } n++; }
      if (n > 50) {
        const id = g.getImageData(0, 0, W, H), d = id.data, gain = sp.map((v, c) => Math.min(1.25, Math.max(.8, v / Math.max(1, sq[c]))));
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, d[i + c] * gain[c]);
        g.putImageData(id, 0, 0);
      }
    }
    g.globalCompositeOperation = "destination-in"; g.drawImage(m, 0, 0); g.globalCompositeOperation = "source-over";
    eg.drawImage(face, 0, 0);
    return new Promise(r => ed.toBlob(r, "image/png"));
  }
  return { keep, find };
})();
