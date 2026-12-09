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
  // iPhone Safari only decodes video frames reliably when the <video> is in the page, and may never fire
  // "canplaythrough" for a blob: keep the elements in a hidden 1-px holder and wait for "loadeddata" (with timeout).
  let holder = null;
  async function vid(blob) {
    if (!holder) { holder = document.createElement("div"); holder.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1"; document.body.appendChild(holder); }
    const v = document.createElement("video");
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", "");
    v.preload = "auto"; v.src = URL.createObjectURL(blob); holder.appendChild(v);
    await new Promise((res, rej) => {
      const ok = () => { if (v.readyState >= 2 && v.duration > 0) res(); };
      v.onloadeddata = ok; v.oncanplay = ok; v.onerror = () => rej(new Error("không đọc được video"));
      setTimeout(() => v.readyState >= 1 ? res() : rej(new Error("điện thoại không mở được video này")), 15000);
      v.load();
    });
    return v;
  }
  function drop(v) { try { v.pause(); URL.revokeObjectURL(v.src); v.remove(); } catch (e) {} }

  // WebGL pass for AI clips (they come out ~592×832 and soft): light unsharp mask + the colour polish, done on the
  // GPU so it also works on iPhone (Safari has no canvas ctx.filter). Falls back to a plain draw if WebGL is missing.
  const GLS = new Map();
  function glFor(w, h) {
    const k = w + "x" + h; if (GLS.has(k)) return GLS.get(k);
    let r = null;
    try {
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const gl = c.getContext("webgl", { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false });
      if (gl) {
        const sh = (t, src) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
        const pr = gl.createProgram();
        gl.attachShader(pr, sh(gl.VERTEX_SHADER, "attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}"));
        gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `precision mediump float;uniform sampler2D t;uniform vec2 px;uniform float amt;varying vec2 uv;
          vec3 S(vec2 o){return texture2D(t,uv+o).rgb;}
          void main(){vec3 c=S(vec2(0.));
            vec3 b1=(S(vec2(px.x,0.))+S(vec2(-px.x,0.))+S(vec2(0.,px.y))+S(vec2(0.,-px.y)))*.25;
            vec3 b2=(S(vec2(px.x,px.y)*1.6)+S(vec2(-px.x,px.y)*1.6)+S(vec2(px.x,-px.y)*1.6)+S(vec2(-px.x,-px.y)*1.6))*.25;
            vec3 s=c+(c-b1)*amt+(c-b2)*amt*.15;
            s=(s-.5)*1.04+.5; float l=dot(s,vec3(.2126,.7152,.0722)); s=mix(vec3(l),s,1.06);
            gl_FragColor=vec4(clamp(s,0.,1.),1.);}`));
        gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error("link");
        gl.useProgram(pr);
        const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([a, v]) => gl.texParameteri(gl.TEXTURE_2D, a, v));
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.viewport(0, 0, w, h);
        r = { c, gl, px: gl.getUniformLocation(pr, "px"), amt: gl.getUniformLocation(pr, "amt") };
      }
    } catch (e) { console.warn("webgl sharpen off", e); r = null; }
    GLS.set(k, r); return r;
  }
  // Clips made in Google Flow / Gemini carry a small ✦ mark near the bottom-right corner (~x 79–88 %, y 88–93 %).
  // Fill that box from its own border pixels (inverse-distance blend, like ffmpeg "delogo"), so the light and colour
  // match the surroundings, then add a touch of noise so it doesn't look flat.
  let dlc = null;
  function delogo(v) {
    const w = v.videoWidth, h = v.videoHeight;
    dlc = dlc || document.createElement("canvas");
    if (dlc.width !== w || dlc.height !== h) { dlc.width = w; dlc.height = h; }
    const g = dlc.getContext("2d", { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h);
    const rx = Math.round(w * 0.775), ry = Math.round(h * 0.872), rw = Math.round(w * 0.118), rh = Math.round(h * 0.069);
    const im = g.getImageData(rx, ry, rw, rh), d = im.data, at = (x, y) => (y * rw + x) * 4;
    for (let y = 1; y < rh - 1; y++) for (let x = 1; x < rw - 1; x++) {
      const L = at(0, y), R = at(rw - 1, y), T = at(x, 0), B = at(x, rh - 1);
      const wl = 1 / x, wr = 1 / (rw - 1 - x), wt = 1 / y, wb = 1 / (rh - 1 - y), sw = wl + wr + wt + wb, n = (Math.random() - 0.5) * 5, i = at(x, y);
      for (let c = 0; c < 3; c++) d[i + c] = (d[L + c] * wl + d[R + c] * wr + d[T + c] * wt + d[B + c] * wb) / sw + n;
    }
    g.putImageData(im, rx, ry);
    return dlc;
  }

  function sharpened(v, dw, dh) {   // returns a canvas with the video frame scaled to dw×dh and sharpened, or null
    if (!v.videoWidth) return null;
    const s = glFor(Math.round(dw), Math.round(dh)); if (!s) return null;
    const { gl } = s;
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v._delogo ? delogo(v) : v); } catch (e) { return null; }
    gl.uniform2f(s.px, 1 / v.videoWidth, 1 / v.videoHeight);
    gl.uniform1f(s.amt, Math.min(0.4, 0.12 + 0.12 * (dw / v.videoWidth)));   // light only: strong sharpening made halos and a blocky face
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return s.c;
  }
  const img = blob => createImageBitmap(blob);
  const canFilter = (() => { try { const g = document.createElement("canvas").getContext("2d"); g.filter = "contrast(2)"; return g.filter === "contrast(2)"; } catch (e) { return false; } })();
  function cover(g, src, sw, sh, x, y, w, h, zoom = 1) {
    const s = Math.max(w / sw, h / sh) * zoom, dw = sw * s, dh = sh * s;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    const sharp = src instanceof HTMLVideoElement ? sharpened(src, dw, dh) : null;
    if (sharp) g.drawImage(sharp, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    else { if (canFilter && src instanceof HTMLVideoElement) g.filter = POLISH; g.drawImage(src._delogo ? delogo(src) : src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); }
    g.restore();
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
      cover(g, v, v.videoWidth, v.videoHeight, 0, 0, W, H);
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
        cover(g, left.el, left.w(), left.h(), 12, y, pw, ph); cover(g, right.el, right.w(), right.h(), W - pw - 12, y, pw, ph);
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
    const rec = new MediaRecorder(stream, Object.assign({ videoBitsPerSecond: 16e6 }, mime ? { mimeType: mime } : {}));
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
    const blob = new Blob(chunks, { type });
    // a hidden or covered window can record nothing: never save an empty video as finished
    if (blob.size < 20000) throw new Error("Không quay được video: trang đang bị ẩn hoặc bị cửa sổ khác che. Để trang này mở trên màn hình rồi bấm Ghép lại.");
    return blob;
  }

  // job.outfits[i].clips = [Blob, Blob?]; returns [{name, blob}]
  async function build(job, onProgress) {
    if (document.fonts) { try { await document.fonts.load("700 46px Montserrat"); await document.fonts.load("700 40px 'Playfair Display'"); } catch (e) {} }
    const clipEls = [];
    for (const o of job.outfits) {
      const els = await Promise.all(o.clips.map(vid));
      els.forEach(v => { v._delogo = !!(o.own && o.ownSrc !== "meta" && job.delogo !== false); });
      clipEls.push(els);
    }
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
    clipEls.flat().forEach(drop);
    return out;
  }

  // zoom-in video from a still (always-free fallback when every AI video source is out of quota)
  async function stillVideo(blob, dur = 5) { return record([sceneStill(await img(blob), dur)], "", false); }

  return { FORMATS, build, stillVideo, pickMime, vid, drop };
})();
