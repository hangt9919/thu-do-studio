"use strict";
// Free generation chain, run from the browser. Each step tries several sources; when one is out of quota or
// fails, the next one is tried. Keys come from this device only (Settings).
window.GEN = (() => {
  const GRADIO = "https://cdn.jsdelivr.net/npm/@gradio/client@2.7.2/dist/index.min.js";
  let mod = null;
  // iPhone Safari: a Blob read back from IndexedDB can go out EMPTY in a form upload. The Space then gets a 0-byte
  // file and only answers "An error occurred" (every source fails the same way). So every Blob is first copied into
  // memory as a named File, and an upload that fails is reported with its real reason instead of being ignored.
  const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/webm": "webm" };
  async function fresh(b) {
    let buf;
    try { buf = await b.arrayBuffer(); } catch (e) { throw new Error("Điện thoại không đọc lại được ảnh đã lưu. Xóa bộ này, chọn lại ảnh rồi tạo lại."); }
    if (!buf.byteLength) throw new Error("Ảnh đã lưu bị rỗng (lỗi Safari). Xóa bộ này, chọn lại ảnh rồi tạo lại.");
    const type = b.type || "image/jpeg";
    return new File([buf], "input." + (EXT[type] || "jpg"), { type });
  }
  async function prep(v) {
    if (v instanceof Blob) return fresh(v);
    if (Array.isArray(v)) return Promise.all(v.map(prep));
    if (v && typeof v === "object") { const o = {}; for (const k in v) o[k] = await prep(v[k]); return o; }
    return v;
  }
  const client = async (space, token) => {
    mod = mod || await import(GRADIO);
    const c = await mod.Client.connect(space, token ? { hf_token: token } : {});
    const up = c.upload_files.bind(c);
    c.upload_files = async (...a) => { const r = await up(...a); if (r && r.error) throw new Error("tải ảnh lên lỗi: " + String(r.error).slice(0, 120)); return r; };
    const pr = c.predict.bind(c);
    c.predict = async (ep, data) => pr(ep, await prep(data));
    return c;
  };

  const STYLES = {
    di_tiec: ["Đi tiệc", "an evening party / wedding guest look"], di_lam: ["Đi làm", "a smart office look"],
    dao_pho: ["Dạo phố", "a casual weekend street-style look"], hen_ho: ["Hẹn hò", "a sweet date-night look"],
    tet: ["Tết / lễ hội", "a Vietnamese Lunar New Year look"], di_bien: ["Đi biển", "a beach vacation look"],
  };
  const MOTIONS = {
    xoay: ["Xoay nhẹ khoe dáng", "She slowly turns her body a little to the left then a little to the right (only about 30 degrees) to show the outfit, then smiles softly at the camera."],
    buoc: ["Bước tới camera", "She walks slowly toward the camera with a natural model walk, then stops and poses."],
    xoe: ["Đung đưa khoe váy", "She gently sways her hips side to side so the skirt flows and swings, then smiles at the camera."],
    tao_dang: ["Đổi 2–3 dáng", "She changes between two or three natural fashion poses: hand on hip, looking down at the outfit, then looking at the camera."],
    chinh_ao: ["Chỉnh áo, vuốt tóc", "She lightly adjusts the outfit and tucks her hair behind her ear, then looks at the camera with a gentle smile."],
  };
  const KIND = { ao: ["Top", "upper_body", "top"], duoi: ["Bottom", "lower_body", "bottoms"], dam: ["Dress/Suit", "dresses", "dress"], dai: ["Dress/Suit", "dresses", "long floor-length dress"] };
  const NEG = "bright tones, overexposed, static, blurred details, subtitles, worst quality, low quality, ugly, extra fingers, poorly drawn hands, poorly drawn face, deformed, changing clothes, changing pattern, watermark, text, back view, turning around, spinning, back of head, face hidden by hair, faceless, dark face";

  const SUN = " She wears the same dark sunglasses over her eyes the whole time; the sunglasses never come off and never change.";
  const videoPrompt = (m, sun) => "Realistic vertical phone video of the woman in the image, filmed by a friend in a fashion shop lookbook style. " +
    (MOTIONS[m] || MOTIONS.xoay)[1] + " Her face stays toward the camera and clearly visible the whole time: she never turns around, never turns her back and never hides her face. Keep her face, hairstyle and the outfit exactly the same as the image: same colors, same prints, same length, nothing added or removed. Camera almost static. Natural light, natural fabric movement. No text, no logos, no extra people." + (sun ? SUN : "");
  // Meta AI (meta.ai) image-to-video prompt, in the user's own wording (2026-12-09): static full-body camera, small natural
  // moves, one light touch of the skirt, silent. kind = outfit kind (dam/dai → "dress", else "outfit").
  const metaPrompt = (sun, kind) => {
    const w = kind === "dam" || kind === "dai" ? "dress" : "outfit", part = w === "dress" ? "the skirt" : "the outfit";
    return "Animate this photo into a realistic vertical 9:16 fashion try-on video, like a real phone video of a model showing an outfit. " +
    "The camera is completely static on a tripod: no zoom, no push-in, no camera movement at all. Keep the same full-body framing for the whole video, from head to feet, the whole " + w + " always visible. " +
    "The woman stands in place and moves only a little, naturally: she shifts her weight from one foot to the other, lightly touches the side of " + part + " with one hand so the fabric moves a bit, then rests her hands. " +
    "No swaying, no dancing, no turning. Lips stay closed, she does not talk. " +
    "Keep the " + w + " exactly as in the photo: same color, same fabric, same details, no added sparkle, glitter, glow or light effects. " +
    "Same face, same hair, same room, natural daylight, realistic." + (sun ? SUN : "");
  };
  const part2Prompt = (m, sun) => { const m2 = m === "tao_dang" ? "chinh_ao" : "tao_dang"; return videoPrompt(m2, sun) + " At the end she smoothly returns to exactly the starting pose of the final frame target, so the video can loop."; };

  const isQuota = e => /quota|zerogpu|exceeded|429|rate limit|too many|limit: 0|resource_exhausted|gpu task aborted/i.test(String(e && (e.message || e.title || e)) + JSON.stringify(e || {}));
  const errText = e => (e && (e.message || e.title)) || String(e);

  async function toBlob(out) {
    const url = typeof out === "string" ? out : (out && (out.url || (out.video && out.video.url) || out.path));
    if (!url) throw new Error("không có kết quả");
    const r = await fetch(url);
    if (!r.ok) throw new Error("tải kết quả lỗi " + r.status);
    return r.blob();
  }

  // ------------------------------------------------ try-on providers: (modelBlob, outfit, keys) -> Blob
  const tryon = [
    ["WeShop (không tốn lượt HF)", async (model, o, k) => {
      const c = await client("WeShopAI/WeShopAI-Virtual-Try-On", k.hf);
      const r = await c.predict("/generate_image", { main_image: o.main, background_image: model });
      return toBlob(r.data[0]);
    }],
    ["Miragic (không tốn lượt HF)", async (model, o, k) => {
      const c = await client("Miragic-AI/Miragic-Virtual-Try-On", k.hf);
      const r = await c.predict("/virtual_tryon", { human_img: model, garment_img: o.main, garment_type: (KIND[o.kind] || KIND.dam)[0] });
      return toBlob(r.data[0]);
    }],
    ["IDM-VTON (token)", (m, o, k) => idm("jallenjia/Change-Clothes-AI", m, o, k.hf, true)],
    ["IDM-VTON (không đăng nhập)", (m, o) => idm("jallenjia/Change-Clothes-AI", m, o, null, true)],
    ["IDM-VTON bản gốc", (m, o) => idm("yisol/IDM-VTON", m, o, null, false)],
  ];
  async function longMask(model) {
    const img = await createImageBitmap(model);
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#fff"; g.fillRect(c.width * .30, c.height * .19, c.width * .40, c.height * .78);
    return new Promise(r => c.toBlob(r, "image/png"));
  }
  async function idm(space, model, o, token, withCat) {
    if (token === undefined || (withCat && token === "")) throw new Error("chưa có HF token");
    const kind = KIND[o.kind] || KIND.dam;
    const long = o.kind === "dai";
    const editor = { background: model, layers: long ? [await longMask(model)] : [], composite: null };
    if (space.includes("jallenjia")) editor.id = null;
    const c = await client(space, token || undefined);
    const args = { dict: editor, garm_img: o.main, garment_des: o.note || kind[2], is_checked: !long, is_checked_crop: false, denoise_steps: 30, seed: 42 };
    if (withCat) args.category = kind[1];
    const r = await c.predict("/tryon", args);
    return toBlob(r.data[0]);
  }

  // ------------------------------------------------ accessories: (look, prompt, keys) -> Blob (shoes, jewellery, bag, makeup)
  const ACC = {
    di_tiec: "elegant strappy high-heeled sandals, sparkling drop earrings, a delicate necklace and a small evening clutch",
    di_lam: "pointed-toe low-heel pumps, small stud earrings, a thin necklace and a structured handbag",
    dao_pho: "chic strappy sandals, small pearl drop earrings, a delicate thin necklace and a small shoulder bag held in one hand",
    hen_ho: "dainty heeled sandals, pearl drop earrings, a fine necklace and a small cute handbag",
    tet: "elegant low heels, gold drop earrings, a gold bracelet and a small clutch",
    di_bien: "flat sandals, small shell earrings and a woven straw bag",
  };
  // sun = also put on sunglasses (hides the eyes, which free AI video redraws badly); only = sunglasses alone
  const SUNG = "stylish dark sunglasses worn properly over her eyes (opaque dark lenses, thin frame that suits the outfit)";
  const accPrompt = (style, sun, only) => "Add " + (only ? SUNG + " to this exact photo, nothing else"
      : "matching accessories to this exact photo: " + (ACC[style] || ACC.dao_pho) + (sun ? ", plus " + SUNG : "")) +
    ", in colors that match the outfit. " + (sun ? "Do not change her makeup, eyebrows or lips." : "Do not change her makeup, eyes or eyebrows.") + " Keep her face, hairstyle, body, pose, the outfit (same color, same print, same shape, same length), the room and the lighting exactly the same. Photorealistic.";
  const one = r => { const d = Array.isArray(r.data[0]) ? r.data[0][0] : r.data[0]; return toBlob((d && d.image) || d); };
  const kontext = tok => async (img, p, k) => {
    if (tok && !k.hf) throw new Error("chưa có HF token");
    const c = await client("black-forest-labs/FLUX.1-Kontext-Dev", tok ? k.hf : null);
    return one(await c.predict("/infer", { input_image: img, prompt: p, seed: 0, randomize_seed: true, guidance_scale: 2.5, steps: 20 }));
  };
  const accessories = [
    ["FLUX Kontext (token)", kontext(true)],
    ["Qwen Edit nhanh (token)", async (img, p, k) => { if (!k.hf) throw new Error("chưa có HF token"); const c = await client("linoyts/Qwen-Image-Edit-2511-Fast", k.hf);
      return one(await c.predict("/infer", { images: [{ image: img, caption: null }], prompt: p, seed: 0, randomize_seed: true, true_guidance_scale: 1, num_inference_steps: 4, height: 1168, width: 832, rewrite_prompt: false })); }],
    ["FLUX Kontext (không đăng nhập)", kontext(false)],
  ];

  // ------------------------------------------------ video providers: (start, end|null, prompt, keys) -> Blob
  const wanR3 = tok => async (s, e, p, k) => {
    if (tok && !k.hf) throw new Error("chưa có HF token");
    const c = await client("r3gm/wan2-2-fp8da-aoti-preview", tok ? k.hf : null);
    const r = await c.predict("/generate_video", { input_image: s, last_image: e || null, prompt: p, steps: 6, negative_prompt: NEG,
      duration_seconds: 4, guidance_scale: 1, guidance_scale_2: 1, seed: Math.floor(Math.random() * 1e5), randomize_seed: false, quality: 10,
      scheduler: "UniPCMultistep", flow_shift: 3, frame_multiplier: 32, video_component: true, safe_mode: true, enable_safety_checker: true });
    return toBlob(r.data[0]);
  };
  const wanFast = tok => async (s, e, p, k) => {
    if (tok && !k.hf) throw new Error("chưa có HF token");
    const c = await client("zerogpu-aoti/wan2-2-fp8da-aoti-faster", tok ? k.hf : null);
    const r = await c.predict("/generate_video", { input_image: s, prompt: p, steps: 6, negative_prompt: NEG, duration_seconds: 4,
      guidance_scale: 1, guidance_scale_2: 1, seed: Math.floor(Math.random() * 1e5), randomize_seed: false });
    return toBlob(r.data[0]);
  };
  const videoAI = [
    ["Wan 2.2 mượt 32 hình/giây (token)", wanR3(true)],
    ["Wan 2.2 (token)", wanFast(true)],
    ["Wan 2.2 mượt (không đăng nhập)", wanR3(false)],
    ["Wan 2.2 (không đăng nhập)", wanFast(false)],
    ["Wan 2.1 nhanh", async (s, e, p, k) => { const c = await client("multimodalart/wan2-1-fast", k.hf); const r = await c.predict("/generate_video", { input_image: s, prompt: p, height: 832, width: 480, negative_prompt: NEG, duration_seconds: 3, guidance_scale: 1, steps: 4, seed: 42, randomize_seed: true }); return toBlob(r.data[0]); }],
    ["LTX-Video", async (s, e, p, k) => { const c = await client("Lightricks/ltx-video-distilled", k.hf); const r = await c.predict("/image_to_video", { prompt: p, negative_prompt: "worst quality, inconsistent motion, blurry, jittery, distorted, changing clothes", input_image_filepath: s, input_video_filepath: null, height_ui: 768, width_ui: 448, mode: "image-to-video", duration_ui: 3, ui_frames_to_use: 9, seed_ui: 42, randomize_seed: true, ui_guidance_scale: 1, improve_texture_flag: true }); return toBlob(r.data[0]); }],
  ];

  // Phones: locking the screen or switching apps cuts the connection while the GPU job keeps running (and keeps
  // using quota). Then we must NOT jump to the next source (that burns more quota): pause and wait for the page.
  let hides = 0, tokenOutUntil = 0;
  document.addEventListener("visibilitychange", () => { if (document.hidden) hides++; });
  class Pause extends Error { constructor(m) { super(m); this.pause = true; } }

  async function chain(list, label, args, log) {
    const errs = [];
    for (const [name, fn] of list) {
      const tok = name.includes("(token)");
      if (tok && Date.now() < tokenOutUntil) { errs.push(name + ": token hết lượt hôm nay"); continue; }
      if (!navigator.onLine) throw new Pause("Mất mạng. Có mạng lại thì app tự chạy tiếp.");
      const h0 = hides;
      try {
        log(`${label}: thử ${name}…`);
        const out = await fn(...args);
        if (out && out.size) { log(`${label}: xong bằng ${name}`); return { blob: out, by: name }; }
        errs.push(name + ": không có kết quả");
      } catch (e) {
        const q = isQuota(e);
        if (!q && (hides !== h0 || document.hidden || !navigator.onLine)) {   // only when the page really went away
          log(`${label}: ${name} bị ngắt (${errText(e).slice(0, 80)})`);
          throw new Pause("Điện thoại tắt màn hình / chuyển app nên bị ngắt kết nối. Mở lại trang này, app tự chạy tiếp (không đổi nguồn để khỏi mất lượt).");
        }
        if (q && tok) tokenOutUntil = Date.now() + 3 * 3600e3;   // all "(token)" sources share the same 5-min/day GPU pool
        errs.push(`${name}: ${q ? "hết lượt" : errText(e).slice(0, 120)}`);
        log(`${label}: ${name} ${q ? "hết lượt" : "lỗi (" + errText(e).slice(0, 120) + ")"} → nguồn khác`);
      }
    }
    return { blob: null, err: errs.join("; ") };
  }

  // ------------------------------------------------ Gemini text (Interactions API)
  async function writeText(job, keys, log) {
    const outs = job.outfits.map(o => o.note || (KIND[o.kind] || KIND.dam)[2]).join("; ");
    const fallback = () => {
      const line = { di_tiec: "Set đi tiệc xinh xỉu", di_lam: "Đi làm vẫn phải xinh", dao_pho: "Dạo phố nhẹ nhàng", hen_ho: "Hẹn hò là phải xinh", tet: "Diện Tết thật xinh", di_bien: "Đi biển mặc gì đây" }[job.style] || "Phối đồ cùng nàng";
      const q = job.outfits.length > 1 ? "Nàng chọn bộ số mấy? 👇" : "Nàng chấm bộ này mấy điểm? 👇";
      return { line, caption: `${job.name || line} ✨\nMặc lên là xinh, phối thêm giày và phụ kiện là đủ bộ.\n\n${q}\n\n#phoido #outfit #tudocuanang` };
    };
    if (!keys.gemini) return fallback();
    const ask = `Bạn làm nội dung cho fanpage thời trang 'Tủ Đồ Của Nàng'. Video thử đồ: ${job.outfits.length} bộ (${outs}), phong cách ${(STYLES[job.style] || ["", ""])[0]}, tên: ${job.name}. line: 1 dòng chữ trên video, 3-6 chữ tiếng Việt, không emoji. caption: 2 câu mô tả tự nhiên, 1 câu hỏi kéo bình luận (xuống dòng trống trước câu hỏi), rồi 4-5 hashtag có #tudocuanang. Không nhắc AI, không bịa giá.`;
    for (const model of ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-flash-lite-latest"]) {
      try {
        const r = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
          method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": keys.gemini, "Api-Revision": "2026-05-20" },
          body: JSON.stringify({ model, input: ask, response_format: { type: "text", mime_type: "application/json", schema: { type: "object", properties: { line: { type: "string" }, caption: { type: "string" } }, required: ["line", "caption"] } } }),
        });
        if (!r.ok) { log(`Gemini ${model}: lỗi ${r.status}`); continue; }
        const j = await r.json();
        for (const st of j.steps || []) if (st.type === "model_output") for (const c of st.content || []) if (c.type === "text") {
          const d = JSON.parse(c.text); if (d.line && d.caption) return { line: d.line.trim(), caption: d.caption.trim() };
        }
      } catch (e) { log("Gemini lỗi: " + errText(e).slice(0, 100)); }
    }
    return fallback();
  }

  // last frame of a video blob, as PNG blob
  async function lastFrame(blob) {
    const v = await RENDER.vid(blob);
    try {
      v.currentTime = Math.max(0, v.duration - 0.06);
      await new Promise(res => { v.onseeked = res; setTimeout(res, 4000); });
      const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
      return await new Promise(r => c.toBlob(r, "image/png"));
    } finally { RENDER.drop(v); }
  }

  // Meta AI share link (meta.ai/share/...) → the original mp4 files. Both the share page and fbcdn answer with
  // "Access-Control-Allow-Origin: *", so the browser can read them directly. The original file has no logo
  // (only Meta's own "Tải xuống" button adds one).
  async function metaLink(link) {
    link = String(link || "").trim().match(/https?:\/\/[^\s]+/)?.[0] || "";
    if (!/^https:\/\/(www\.)?meta\.ai\//.test(link)) throw new Error("Link phải bắt đầu bằng https://www.meta.ai/ (bấm Chia sẻ → Sao chép liên kết)");
    let html;
    try { html = await fetch(link, { referrerPolicy: "no-referrer" }).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); }); }
    catch (e) { throw new Error("Không mở được link Meta (" + e.message + "). Kiểm tra mạng hoặc link chia sẻ."); }
    const urls = [...new Set((html.match(/https:[^"\s]*?\.mp4[^"\s]*/g) || []).map(u => u
      .replace(/\\u0026/g, "&").replace(/\\u0025/g, "%").replace(/\\u003[dD]/g, "=").replace(/\\\//g, "/").replace(/\\+$/, "").replace(/&amp;/g, "&")))];
    if (!urls.length) throw new Error("Không thấy video trong link này. Link phải là link chia sẻ của 1 video Meta AI.");
    const id = (link.split("?")[0].split("/").filter(Boolean).pop() || "meta").replace(/[^\w-]/g, "");
    const files = [];
    for (const [n, u] of urls.entries()) {
      try {
        const b = await fetch(u, { referrerPolicy: "no-referrer" }).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); });
        if (b.size > 20000) files.push(new File([b], `meta-${id}-${n + 1}.mp4`, { type: "video/mp4" }));
      } catch (e) { console.warn("meta video", n, e); }
    }
    if (!files.length) throw new Error("Thấy video nhưng tải không được (link video có thể đã hết hạn, mở lại link chia sẻ rồi thử lại).");
    return files;
  }

  return { STYLES, MOTIONS, KIND, metaLink, tryon, accessories, accPrompt, videoAI, chain, videoPrompt, metaPrompt, part2Prompt, writeText, lastFrame, isQuota };
})();
