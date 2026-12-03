"use strict";
// Background change for the model photo, fully in the browser (MediaPipe person segmentation, free, unlimited).
window.BG = (() => {
  const VER = "0.10.14";
  const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
  const MODEL = [new URL("mp/selfie_segmenter.tflite", location.href).href,
    "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite"];
  const PRESETS = {
    studio_kem: ["Studio kem", [244, 236, 226], [230, 219, 205], [214, 200, 182]],
    studio_hong: ["Studio hồng phấn", [247, 228, 228], [236, 210, 210], [222, 192, 190]],
    studio_xam: ["Studio xám nhạt", [236, 236, 234], [220, 220, 218], [200, 200, 198]],
    studio_trang: ["Studio trắng", [250, 250, 248], [240, 240, 237], [226, 225, 221]],
  };
  let seg = null;
  async function segmenter() {
    if (seg) return seg;
    const vision = await import(`${BASE}/vision_bundle.mjs`);
    const fs = await vision.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    let err;
    for (const u of MODEL) {
      try { seg = await vision.ImageSegmenter.createFromOptions(fs, { baseOptions: { modelAssetPath: u, delegate: "CPU" }, runningMode: "IMAGE", outputCategoryMask: false, outputConfidenceMasks: true }); return seg; }
      catch (e) { err = e; }
    }
    throw err;
  }
  const rgb = a => `rgb(${a[0]},${a[1]},${a[2]})`;

  function studio(g, w, h, p, horizon) {
    const [, top, bottom, floor] = PRESETS[p];
    let gr = g.createLinearGradient(0, 0, 0, horizon); gr.addColorStop(0, rgb(top)); gr.addColorStop(1, rgb(bottom));
    g.fillStyle = gr; g.fillRect(0, 0, w, horizon);
    gr = g.createLinearGradient(0, horizon, 0, h); gr.addColorStop(0, rgb(bottom)); gr.addColorStop(1, rgb(floor));
    g.fillStyle = gr; g.fillRect(0, horizon, w, h - horizon);
    const v = g.createRadialGradient(w / 2, h * .45, w * .2, w / 2, h * .45, h * .8);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.10)");
    g.fillStyle = v; g.fillRect(0, 0, w, h);
  }

  // returns PNG Blob: person from modelBlob on preset or bgBlob; scale 0.55–1 shrinks the person around her feet
  async function swap(modelBlob, { preset, bgBlob, scale = 1 }) {
    const src = await createImageBitmap(modelBlob);
    const w = src.width, h = src.height;
    const S = await segmenter();
    const r = S.segment(src);
    const ms = r.confidenceMasks, m = ms[ms.length - 1];
    const f = m.getAsFloat32Array(), mw = m.width, mh = m.height;
    // alpha mask canvas (soft edges), bbox of the person
    const mc = document.createElement("canvas"); mc.width = mw; mc.height = mh;
    const md = mc.getContext("2d").createImageData(mw, mh);
    let minX = mw, minY = mh, maxX = 0, maxY = 0;
    for (let i = 0; i < f.length; i++) {
      const a = Math.max(0, Math.min(1, (f[i] - 0.25) / 0.5));
      md.data[4 * i + 3] = a * 255;
      if (a > 0.5) { const x = i % mw, y = (i / mw) | 0; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
    mc.getContext("2d").putImageData(md, 0, 0);
    r.close && r.close();
    const sx = w / mw, sy = h / mh;
    const box = { x0: minX * sx, y0: minY * sy, x1: maxX * sx, y1: maxY * sy };

    // person layer = photo masked by alpha
    const pc = document.createElement("canvas"); pc.width = w; pc.height = h;
    const pg = pc.getContext("2d");
    pg.filter = "blur(0.6px)"; pg.drawImage(mc, 0, 0, w, h); pg.filter = "none";
    pg.globalCompositeOperation = "source-in"; pg.drawImage(src, 0, 0);

    // background
    const out = document.createElement("canvas"); out.width = w; out.height = h;
    const g = out.getContext("2d");
    if (preset) studio(g, w, h, preset, Math.round(box.y1 - (box.y1 - box.y0) * 0.18));
    else {
      const b = await createImageBitmap(bgBlob);
      const s = Math.max(w / b.width, h / b.height), dw = b.width * s, dh = b.height * s;
      g.drawImage(b, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }
    scale = preset ? 1 : Math.max(0.55, Math.min(1, scale));
    // contact shadow
    const cx = (box.x0 + box.x1) / 2, sw = (box.x1 - box.x0) * 0.55 * scale;
    const sh = g.createRadialGradient(cx, box.y1, 2, cx, box.y1, sw / 2);
    sh.addColorStop(0, "rgba(0,0,0,.28)"); sh.addColorStop(1, "rgba(0,0,0,0)");
    g.save(); g.translate(cx, box.y1); g.scale(1, 0.18); g.translate(-cx, -box.y1); g.fillStyle = sh; g.fillRect(cx - sw, box.y1 - sw, sw * 2, sw * 2); g.restore();
    // person (kept at the same place; shrunk around the feet when scale < 1)
    const ox = cx - cx * scale, oy = box.y1 - box.y1 * scale;
    g.drawImage(pc, ox, oy, w * scale, h * scale);
    return new Promise(res => out.toBlob(res, "image/png"));
  }
  return { PRESETS, swap };
})();
