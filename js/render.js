"use strict";
// Builds the final reel on a <canvas> and records it (MediaRecorder): 720×1280, 30 fps, one short line of text.
// Formats: don (one video per outfit), lookbook (black frames between outfits), bien_hinh (model photo → white
// flash → outfits), chon_bo ("1 hay 2?" two outfits side by side), truoc_sau (model photo vs outfit).
window.RENDER = (() => {
  const W = 720, H = 1280, FPS = 30;
  const WINE = "#7a263a", BLUSH = "#f3ded8";
  const FORMATS = { don: "Từng bộ (mỗi bộ 1 video)", lookbook: "Lookbook nhiều bộ", bien_hinh: "Biến hình (ảnh gốc → mặc đồ)", chon_bo: "1 hay 2? (2 bộ cạnh nhau)", truoc_sau: "Trước / sau (chia đôi)" };
  const POLISH = "contrast(1.04) saturate(1.06)";

  function pickMime() {
    if (!window.MediaRecorder) return null;
    return ["video/mp4;codecs=avc1.42E01F", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
      .find(m => MediaRecorder.isTypeSupported(m)) || "";
  }
  async function vid(blob) {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = URL.createObjectURL(blob);
    await new Promise((res, rej) => { v.oncanplaythrough = res; v.onerror = () => rej(new Error("không đọc được video")); v.load(); });
    return v;
  }
  const img = blob => createImageBitmap(blob);
  function cover(g, src, sw, sh, x, y, w, h, zoom = 1) {
    const s = Math.max(w / sw, h / sh) * zoom, dw = sw * s, dh = sh * s;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); g.restore();
  }
  function fit(g, text, font, maxW, start, min) {
    let s = start;
    for (; s > min; s -= 2) { g.font = `${font.replace("{s}", s)}`; if (g.measureText(text).width <= maxW) break; }
    g.font = font.replace("{s}", s); return s;
  }
  function line(g, text) {  // plain white text at ~62 % height, inside the middle 540 px (clear of app UI)
    if (!text) return;
    g.save(); g.textAlign = "center"; g.textBaseline = "middle";
    fit(g, text, "700 {s}px Montserrat, -apple-system, sans-serif", 540, 46, 28);
    g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 8; g.shadowOffsetY = 3;
    g.lineWidth = 3; g.strokeStyle = "rgba(0,0,0,.30)"; g.strokeText(text, W / 2, H * 0.62);
    g.fillStyle = "#fff"; g.fillText(text, W / 2, H * 0.62); g.restore();
  }

  // A "scene" draws one frame for local time t (s) and has a duration.
  const sceneVideo = (parts) => {      // parts = [HTMLVideoElement…] played back to back (long clips)
    const durs = parts.map(v => v.duration), dur = durs.reduce((a, b) => a + b, 0);
    let cur = -1;
    return { dur, async start() { cur = -1; }, frame(g, t) {
      let i = 0, acc = 0; while (i < parts.length - 1 && t >= acc + durs[i]) { acc += durs[i]; i++; }
      const v = parts[i];
      if (i !== cur) { parts.forEach(p => p.pause()); v.currentTime = i > 0 ? 0.04 : 0; v.play().catch(() => {}); cur = i; }
      g.filter = POLISH; cover(g, v, v.videoWidth, v.videoHeight, 0, 0, W, H); g.filter = "none";
    }, stop() { parts.forEach(p => p.pause()); } };
  };
  const sceneStill = (bm, dur) => ({ dur, start() {}, frame(g, t) { cover(g, bm, bm.width, bm.height, 0, 0, W, H, 1 + 0.06 * t / dur); }, stop() {} });
  const sceneBlack = dur => ({ dur, start() {}, frame(g) { g.fillStyle = "#000"; g.fillRect(0, 0, W, H); }, stop() {} });
  const scenePair = (left, right, title, labels) => {   // left/right: {el, w, h, isVideo}
    const pw = 344, ph = 800, y = 250;
    const dur = right.isVideo ? (left.isVideo ? Math.min(left.el.duration, right.el.duration) : right.el.duration) : 4;
    return { dur, start() { [left, right].forEach(s => { if (s.isVideo) { s.el.currentTime = 0; s.el.play().catch(() => {}); } }); },
      frame(g) {
        g.fillStyle = BLUSH; g.fillRect(0, 0, W, H);
        g.filter = POLISH;
        cover(g, left.el, left.w(), left.h(), 12, y, pw, ph); cover(g, right.el, right.w(), right.h(), W - pw - 12, y, pw, ph);
        g.filter = "none";
        g.save(); g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = WINE;
        fit(g, title, "700 {s}px 'Playfair Display', Georgia, serif", W - 70, 62, 30); g.fillText(title, W / 2, 160);
        g.font = "700 40px Montserrat, sans-serif";
        labels.forEach((lab, i) => {
          const cx = i ? W - 12 - pw / 2 : 12 + pw / 2, tw = g.measureText(lab).width + 40;
          g.fillStyle = WINE; g.fillRect(cx - tw / 2, y + ph + 22, tw, 64); g.fillStyle = "#fff"; g.fillText(lab, cx, y + ph + 55);
        });
        g.restore();
      }, stop() { [left, right].forEach(s => s.isVideo && s.el.pause()); } };
  };

  async function record(scenes, text, flashes, onProgress) {
    const mime = pickMime();
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    if (mime === null || !c.captureStream) throw new Error("Trình duyệt này không xuất được video (dùng Chrome hoặc Safari bản mới).");
    const g = c.getContext("2d");
    const stream = c.captureStream(FPS);
    const rec = new MediaRecorder(stream, Object.assign({ videoBitsPerSecond: 8e6 }, mime ? { mimeType: mime } : {}));
    const chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise(r => { rec.onstop = r; });
    const total = scenes.reduce((a, s) => a + s.dur, 0);
    // draw the first frame before starting so the video doesn't begin black
    await scenes[0].start(); scenes[0].frame(g, 0);
    rec.start(250);
    let elapsed = 0;
    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];
      if (i) await s.start();
      const t0 = performance.now();
      await new Promise(res => {
        const tick = () => {
          const t = (performance.now() - t0) / 1000;
          s.frame(g, Math.min(t, s.dur));
          if (flashes) {  // white flash at scene joins (bien_hinh)
            let a = 0;
            if (i > 0 && t < 0.18) a = 1 - t / 0.18;
            if (i < scenes.length - 1 && t > s.dur - 0.12) a = Math.max(a, (t - (s.dur - 0.12)) / 0.12);
            if (a > 0) { g.fillStyle = `rgba(255,255,255,${Math.min(1, a)})`; g.fillRect(0, 0, W, H); }
          }
          line(g, text);
          onProgress && onProgress(Math.min(1, (elapsed + t) / total));
          if (t >= s.dur) return res();
          document.hidden ? setTimeout(tick, 1000 / FPS) : requestAnimationFrame(tick);
        };
        tick();
      });
      s.stop(); elapsed += s.dur;
    }
    rec.stop(); await done;
    stream.getTracks().forEach(t => t.stop());
    const type = (rec.mimeType || mime || "video/webm").split(";")[0];
    return new Blob(chunks, { type });
  }

  // job.outfits[i].clips = [Blob, Blob?]; returns [{name, blob}]
  async function build(job, onProgress) {
    if (document.fonts) { try { await document.fonts.load("700 46px Montserrat"); await document.fonts.load("700 40px 'Playfair Display'"); } catch (e) {} }
    const clipEls = [];
    for (const o of job.outfits) clipEls.push(await Promise.all(o.clips.map(vid)));
    const text = (job.text || "").trim();
    const ext = b => b.type.includes("mp4") ? "mp4" : "webm";
    const out = [];
    const vSrc = el => ({ el, isVideo: true, w: () => el.videoWidth, h: () => el.videoHeight });
    const f = job.format;
    if (f === "don") {
      for (let i = 0; i < clipEls.length; i++) { const b = await record([sceneVideo(clipEls[i])], text, false, p => onProgress((i + p) / clipEls.length)); out.push({ name: `video-${i + 1}.${ext(b)}`, blob: b }); }
    } else if (f === "lookbook") {
      const sc = []; clipEls.forEach((c, i) => { if (i) sc.push(sceneBlack(0.14)); sc.push(sceneVideo(c)); });
      const b = await record(sc, text, false, onProgress); out.push({ name: `lookbook.${ext(b)}`, blob: b });
    } else if (f === "bien_hinh") {
      const sc = [sceneStill(await img(job.model), 1.8), ...clipEls.map(sceneVideo)];
      const b = await record(sc, text, true, onProgress); out.push({ name: `bien-hinh.${ext(b)}`, blob: b });
    } else if (f === "chon_bo") {
      if (clipEls.length < 2) throw new Error("Kiểu '1 hay 2?' cần ít nhất 2 bộ đồ");
      for (let i = 0; i + 1 < clipEls.length; i += 2) {
        const b = await record([scenePair(vSrc(clipEls[i][0]), vSrc(clipEls[i + 1][0]), text || "Nàng chọn bộ nào?", ["1", "2"])], "", false, onProgress);
        out.push({ name: `chon-bo-${i / 2 + 1}.${ext(b)}`, blob: b });
      }
    } else if (f === "truoc_sau") {
      const m = await img(job.model);
      for (let i = 0; i < clipEls.length; i++) {
        const left = { el: m, isVideo: false, w: () => m.width, h: () => m.height };
        const b = await record([scenePair(left, vSrc(clipEls[i][0]), text || "Trước & sau khi phối đồ", ["TRƯỚC", "SAU"])], "", false, onProgress);
        out.push({ name: `truoc-sau-${i + 1}.${ext(b)}`, blob: b });
      }
    }
    clipEls.flat().forEach(v => URL.revokeObjectURL(v.src));
    return out;
  }

  // zoom-in video from a still (always-free fallback when every AI video source is out of quota)
  async function stillVideo(blob, dur = 5) { return record([sceneStill(await img(blob), dur)], "", false); }

  return { FORMATS, build, stillVideo, pickMime };
})();
