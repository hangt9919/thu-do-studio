"use strict";
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const ST = { cho_tao: "Chưa tạo", dang_tao: "Đang tự tạo…", cho_clip: "Chờ bạn tải clip", cho_duyet: "Chờ duyệt", xong: "Đã duyệt", loi: "Tạm dừng" };
  const RUN = new Set();
  let KEYS = {}, LIB = [], DEF = null, SELM = null, model = null, outfits = [], JOBS = [], SEL = null, BGP = null, BGB = null;
  const urls = new Map();
  const url = b => { if (!b) return ""; if (!urls.has(b)) urls.set(b, URL.createObjectURL(b)); return urls.get(b); };

  function toast(t, ms = 2400) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("on"), ms); }
  const sunOf = (j, o) => o.sun !== undefined ? !!o.sun : !!j.sun;   // sunglasses: per outfit, else the job default
  function pick(accept, multiple) { return new Promise(res => { const p = $("#picker"); p.accept = accept; p.multiple = !!multiple; p.value = ""; p.onchange = () => res([...p.files]); p.click(); }); }
  async function shrink(file, max = 2048) {   // images → JPEG ≤ max px (keeps uploads light)
    const bm = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bm.width, bm.height));
    if (s === 1 && file.size < 4e6 && /jpeg|png|webp/.test(file.type)) return file;
    const c = document.createElement("canvas"); c.width = Math.round(bm.width * s); c.height = Math.round(bm.height * s);
    c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, "image/jpeg", 0.93));
  }
  function dropZone(el, accept, onFiles, multiple) {
    el.onclick = async () => onFiles(await pick(accept, multiple));
    el.ondragover = e => { e.preventDefault(); el.classList.add("over"); };
    el.ondragleave = () => el.classList.remove("over");
    el.ondrop = e => { e.preventDefault(); el.classList.remove("over"); onFiles([...e.dataTransfer.files]); };
  }
  const opts = (sel, obj, val) => { sel.innerHTML = Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === val ? "selected" : ""}>${Array.isArray(v) ? v[0] : v}</option>`).join(""); };

  // ---------------------------------------------------------------- settings
  async function loadKeys() {
    KEYS = (await DB.get("keys")) || {};
    $("#hfState").textContent = KEYS.hf ? "✓ đã lưu" : "chưa có";
    $("#gemState").textContent = KEYS.gemini ? "✓ đã lưu" : "chưa có";
    if (!KEYS.hf) $("#cfg").hidden = false;
  }
  $("#cfgBtn").onclick = () => { $("#cfg").hidden = !$("#cfg").hidden; };
  $("#cfgSave").onclick = async () => {
    const h = $("#hfTok").value.trim(), g = $("#gemKey").value.trim();
    if (h) KEYS.hf = h; if (g) KEYS.gemini = g;
    await DB.set("keys", KEYS); $("#hfTok").value = ""; $("#gemKey").value = ""; await loadKeys(); $("#cfg").hidden = true; toast("Đã lưu trên máy này");
  };
  $("#cfgClear").onclick = async () => { if (!confirm("Xóa token và key khỏi trình duyệt này?")) return; KEYS = {}; await DB.set("keys", KEYS); loadKeys(); };

  // ---------------------------------------------------------------- model library
  async function seedLibrary() {
    if ((await DB.models()).length) return;
    try {
      const list = await (await fetch("models/models.json")).json();
      for (let i = 0; i < list.length; i++) {
        const blob = await (await fetch("models/" + list[i].file)).blob();
        const id = "seed-" + (i + 1);
        await DB.putModel({ id, name: list[i].name, blob, order: i });
        if (list[i].default) await DB.set("defaultModel", id);
      }
    } catch (e) { console.warn(e); }
  }
  async function loadLib(pickId) {
    LIB = await DB.models(); DEF = await DB.get("defaultModel");
    if (!LIB.find(m => m.id === DEF) && LIB.length) DEF = LIB[0].id;
    $("#lib").innerHTML = LIB.map(m => `<div class="m ${m.id === SELM ? "sel" : ""}" data-id="${m.id}"><img src="${url(m.blob)}">${m.id === DEF ? '<span class="star">★ </span>' : ""}${esc(m.name)}</div>`).join("");
    $("#lib").querySelectorAll(".m").forEach(x => x.onclick = () => choose(x.dataset.id));
    if (pickId !== false && LIB.length) choose(pickId || SELM || DEF);
  }
  function choose(id) {
    const m = LIB.find(x => x.id === id); if (!m) return;
    SELM = id; model = m.blob;
    $("#modelDrop").innerHTML = `<img src="${url(m.blob)}">`;
    $("#modelTag").textContent = `Đang dùng: ${m.name}${id === DEF ? " (mặc định)" : ""}`;
    $("#lib").querySelectorAll(".m").forEach(x => x.classList.toggle("sel", x.dataset.id === id));
  }
  dropZone($("#modelDrop"), "image/*", async f => { if (!f[0]) return; model = await shrink(f[0]); SELM = null; $("#modelDrop").innerHTML = `<img src="${url(model)}">`; $("#modelTag").textContent = "Ảnh mới tải lên (chưa có trong thư viện)"; $("#lib").querySelectorAll(".m").forEach(x => x.classList.remove("sel")); });
  $("#addModel").onclick = async () => {
    if (SELM || !model) return toast("Tải 1 ảnh người mẫu mới vào ô trên trước");
    const name = prompt("Đặt tên cho ảnh này (VD: Phòng khách)", "Người mẫu mới"); if (name === null) return;
    const id = "m-" + Date.now(); await DB.putModel({ id, name, blob: model, order: Date.now() }); await loadLib(id); toast("Đã thêm vào thư viện");
  };
  $("#setDefault").onclick = async () => {
    if (!SELM) { if (!model) return; const id = "m-" + Date.now(); await DB.putModel({ id, name: "Ảnh tải lên", blob: model, order: Date.now() }); SELM = id; }
    await DB.set("defaultModel", SELM); await loadLib(SELM); toast("Đã đặt làm mặc định");
  };
  $("#delModel").onclick = async () => {
    if (!SELM) return; if (LIB.length <= 1) return toast("Phải giữ ít nhất 1 người mẫu");
    if (!confirm("Xóa ảnh này khỏi thư viện?")) return; await DB.delModel(SELM); SELM = null; await loadLib();
  };
  // background panel
  $("#presets").innerHTML = Object.entries(BG.PRESETS).map(([k, v]) => `<button class="small" data-p="${k}">${v[0]}</button>`).join("");
  $("#presets").querySelectorAll("[data-p]").forEach(b => b.onclick = () => { BGP = b.dataset.p; BGB = null; $("#presets").querySelectorAll("button").forEach(x => x.classList.toggle("main", x === b)); $("#bgDrop").textContent = "Bấm hoặc kéo thả ảnh nền"; if (!$("#bgName").value) $("#bgName").value = b.textContent; });
  dropZone($("#bgDrop"), "image/*", async f => { if (!f[0]) return; BGB = await shrink(f[0], 2400); BGP = null; $("#bgDrop").innerHTML = `<img src="${url(BGB)}" style="max-height:110px">`; $("#presets").querySelectorAll("button").forEach(x => x.classList.remove("main")); });
  $("#bgScale").oninput = e => $("#scaleVal").textContent = e.target.value + "%";
  $("#openBg").onclick = () => { if (!model) return toast("Chọn người mẫu trước"); $("#bgPanel").hidden = false; };
  $("#closeBg").onclick = () => $("#bgPanel").hidden = true;
  $("#makeBg").onclick = async () => {
    if (!BGP && !BGB) return toast("Chọn nền có sẵn hoặc tải ảnh nền");
    const b = $("#makeBg"); b.disabled = true; b.textContent = "Đang đổi nền…";
    try {
      const blob = await BG.swap(model, { preset: BGP, bgBlob: BGB, scale: +$("#bgScale").value / 100 });
      const id = "m-" + Date.now(); await DB.putModel({ id, name: $("#bgName").value || "Nền mới", blob, order: Date.now() });
      $("#bgPanel").hidden = true; $("#bgName").value = ""; BGP = BGB = null; $("#bgDrop").textContent = "Bấm hoặc kéo thả ảnh nền";
      await loadLib(id); toast("Đã thêm người mẫu nền mới");
    } catch (e) { console.error(e); toast("Đổi nền lỗi: " + (e.message || e), 4000); }
    b.disabled = false; b.textContent = "Tạo người mẫu nền mới";
  };

  // ---------------------------------------------------------------- new job form
  function renderOutfits() {
    $("#outfits").innerHTML = "";
    outfits.forEach((o, i) => {
      const d = document.createElement("div"); d.className = "outfit";
      d.innerHTML = `<div class="row"><b>Bộ ${i + 1}</b>${outfits.length > 1 ? `<button class="small" data-rm>Xóa</button>` : ""}</div>
        <label>Ảnh bộ đồ (rõ, đủ cả bộ)</label><div class="drop" data-main>${o.main ? `<img src="${url(o.main)}">` : "Bấm hoặc kéo thả ảnh bộ đồ"}</div>
        <label>Loại đồ</label><select data-kind>
          <option value="dam" ${o.kind === "dam" ? "selected" : ""}>Đầm / váy (ngắn, tới gối)</option>
          <option value="dai" ${o.kind === "dai" ? "selected" : ""}>Đầm dài / áo dài (chấm gót)</option>
          <option value="ao" ${o.kind === "ao" ? "selected" : ""}>Áo (phần trên)</option>
          <option value="duoi" ${o.kind === "duoi" ? "selected" : ""}>Quần / chân váy</option></select>
        <label>Ghi chú (không bắt buộc, tiếng Anh càng tốt)</label><input type="text" data-note value="${esc(o.note)}" placeholder="VD: white ao dai, pink butterfly print">`;
      dropZone(d.querySelector("[data-main]"), "image/*", async f => { if (f[0]) { o.main = await shrink(f[0]); renderOutfits(); } });
      d.querySelector("[data-note]").oninput = e => o.note = e.target.value;
      d.querySelector("[data-kind]").onchange = e => o.kind = e.target.value;
      const rm = d.querySelector("[data-rm]"); if (rm) rm.onclick = () => { outfits.splice(i, 1); renderOutfits(); };
      $("#outfits").appendChild(d);
    });
  }
  $("#vsrc").onchange = e => { $("#vsrcHint").hidden = e.target.value !== "tay"; $("#length").disabled = e.target.value === "tay"; };
  $("#addOutfit").onclick = () => { outfits.push({ main: null, note: "", kind: "dam" }); renderOutfits(); };
  $("#create").onclick = async () => {
    if (!model) return toast("Chọn người mẫu");
    const outs = outfits.filter(o => o.main); if (!outs.length) return toast("Thêm ít nhất 1 ảnh bộ đồ");
    const fmt = document.querySelector("input[name=fmt]:checked").value;
    if (fmt === "chon_bo" && outs.length < 2) return toast("Kiểu '1 hay 2?' cần 2 bộ đồ");
    const vsrc = $("#vsrc").value;
    if (vsrc === "auto" && !KEYS.hf && !confirm("Máy này CHƯA có Hugging Face token (token lưu riêng từng máy, điện thoại phải dán lại).\nKhông có token thì video gần như chắc chắn hết lượt.\n\nBấm OK để vẫn chạy, Hủy để dán token trước.")) {
      $("#cfg").hidden = false; $("#cfg").scrollIntoView({ behavior: "smooth" }); return;
    }
    const job = { id: Date.now(), created: new Date().toLocaleString("vi-VN"), name: $("#name").value.trim() || "Bộ sưu tập mới",
      style: $("#style").value, acc: $("#acc").checked, sun: $("#sun").checked, motion: $("#motion").value, length: $("#length").value, format: fmt, vsrc,
      text: $("#text").value.trim(), caption: "", approved: false, log: [], model,
      outfits: outs.map(o => ({ main: o.main, kind: o.kind, note: o.note, look: null, clips: [] })), finals: [] };
    await DB.putJob(job);
    outfits = [{ main: null, note: "", kind: "dam" }]; renderOutfits(); $("#name").value = ""; $("#text").value = "";
    SEL = job.id; await loadJobs(); $("#detail").scrollIntoView({ behavior: "smooth" });
    run(job.id);
  };

  // ---------------------------------------------------------------- pipeline
  // Keep the phone screen on while working; the lock is dropped whenever the page is hidden, so take it again.
  let lock = null;
  async function wake() { if (!RUN.size || document.hidden || lock) return; try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } catch (e) { lock = null; } }
  function busy() { $("#busy").hidden = !RUN.size; if (RUN.size) wake(); else if (lock) { lock.release().catch(() => {}); lock = null; } }
  const PAUSED = new Set();   // jobs paused because the phone went to background / offline → resume by themselves
  async function resume() { if (document.hidden || !navigator.onLine) return; wake(); for (const id of [...PAUSED]) { PAUSED.delete(id); toast("Chạy tiếp…"); run(id); } }
  document.addEventListener("visibilitychange", resume); window.addEventListener("online", resume);

  async function run(id) {
    if (RUN.has(id)) return;
    RUN.add(id); PAUSED.delete(id); busy();
    const job = await DB.job(id); job.error = ""; job.log = job.log || [];
    const save = async () => { await DB.putJob(job); if (SEL === id) renderDetail(job); renderList(); };
    const log = async m => { job.log.push(new Date().toLocaleTimeString("vi-VN").slice(0, 5) + " " + m); job.log = job.log.slice(-60); await save(); };
    try {
      for (let i = 0; i < job.outfits.length; i++) {
        const o = job.outfits[i];
        if (!o.look) {
          const r = await GEN.chain(GEN.tryon, `Bộ ${i + 1} ảnh`, [job.model, o, KEYS], log);
          if (!r.blob) throw new Error(`Bộ ${i + 1}: mọi nguồn ảnh đều hết lượt/lỗi. Thử lại sau vài giờ.`);
          o.look = r.blob;
          try { const f = await FACE.keep(job.model, r.blob); if (f) { o.look = f; await log(`Bộ ${i + 1}: đã dán lại gương mặt từ ảnh mẫu`); } } catch (e) { console.warn(e); }
          await save();
        }
        const sun = sunOf(job, o);
        if ((job.acc || o.wantAcc || sun) && !o.accDone) {   // shoes, jewellery, bag + makeup; the model's own face is put back
          const r = await GEN.chain(GEN.accessories, `Bộ ${i + 1} phụ kiện`, [o.look, GEN.accPrompt(job.style, sun, sun && !job.acc && !o.wantAcc), KEYS], log);
          if (r.blob) {
            let img = r.blob;
            // with sunglasses the face is NOT pasted back (that would paste the bare eyes over the glasses)
            if (!sun) try { const f = await FACE.keep(job.model, r.blob); if (f) { img = f; await log(`Bộ ${i + 1}: đã giữ lại gương mặt theo ảnh mẫu`); } } catch (e) { console.warn(e); }
            o.plain = o.look; o.look = img;
          } else await log(`Bộ ${i + 1}: hết lượt phụ kiện, dùng ảnh không phụ kiện`);
          o.accDone = true; await save();
        }
        if (!o.clips.length && job.vsrc === "tay") continue;   // the user brings the clip (Flow, Kling…)
        if (!o.clips.length) {
          const p1 = GEN.videoPrompt(job.motion, sun);
          let r = await GEN.chain(GEN.videoAI, `Bộ ${i + 1} video`, [o.look, null, p1, KEYS], log);
          if (!r.blob) { await log(`Bộ ${i + 1}: hết lượt video AI → tạm làm chuyển động ảnh (không AI). Muốn người mẫu cử động: làm clip ở Flow rồi bấm "Thay bằng clip của tôi".`); o.clips = [await RENDER.stillVideo(o.look)]; o.still = true; await save(); continue; }
          o.clips = [r.blob]; await save();
          if (job.length === "dai") {
            const last = await GEN.lastFrame(r.blob);
            const r2 = await GEN.chain(GEN.videoAI.slice(0, 4), `Bộ ${i + 1} video phần 2`, [last, o.look, GEN.part2Prompt(job.motion, sun), KEYS], log);
            if (r2.blob) { o.clips.push(r2.blob); await log(`Bộ ${i + 1}: đã nối 2 đoạn thành video dài`); }
            else await log(`Bộ ${i + 1}: phần 2 hết lượt, dùng 1 đoạn`);
            await save();
          }
        }
      }
      const need = job.outfits.map((o, i) => o.clips.length ? 0 : i + 1).filter(Boolean);
      job.waitClips = need.length > 0;
      if (job.waitClips) { await log(`Ảnh mặc đồ xong. Chờ bạn tải clip cho bộ ${need.join(", ")} (làm ở Meta AI hoặc Google Flow theo các bước bên dưới).`); return; }
      if (!job.text || !job.caption) {
        const t = await GEN.writeText(job, KEYS, log);
        if (!job.text) job.text = t.line; if (!job.caption) job.caption = t.caption; await save();
      }
      await render(job, log);
    } catch (e) {
      console.error(e); job.error = e.message || String(e); await log("Dừng: " + job.error);
      if (e.pause) { PAUSED.add(id); setTimeout(resume, 1500); }
    }
    finally { RUN.delete(id); busy(); await save(); }
  }
  async function render(job, log) {
    await log("Ghép video… (giữ trang này mở)");
    job.finals = await RENDER.build(job, p => { const bar = document.querySelector(`#prog-${job.id} i`); if (bar) bar.style.width = Math.round(p * 100) + "%"; });
    job.approved = false;
    await log("Xong! Xem video và bấm Duyệt.");
  }

  // ---------------------------------------------------------------- list + detail
  const status = j => RUN.has(j.id) ? "dang_tao" : j.approved ? "xong" : (j.finals || []).length ? "cho_duyet" : j.error ? "loi" : j.waitClips ? "cho_clip" : "cho_tao";
  async function loadJobs() { JOBS = await DB.jobs(); renderList(); const j = JOBS.find(x => x.id === SEL); if (j) renderDetail(j); else $("#detail").hidden = true; }
  function renderList() {
    const el = $("#jobs");
    if (!JOBS.length) { el.innerHTML = '<span class="muted">Chưa có bộ nào.</span>'; return; }
    el.innerHTML = JOBS.map(j => `<div class="job ${j.id === SEL ? "sel" : ""}" data-id="${j.id}"><img src="${url(j.outfits[0].look || j.outfits[0].main)}">
      <div style="flex:1;min-width:0"><b>${esc(j.name)}</b><span class="muted">${j.outfits.length} bộ · ${esc(RENDER.FORMATS[j.format])} · ${esc(j.created)}</span></div>
      <span class="chip ${status(j)}">${ST[status(j)]}</span></div>`).join("");
    el.querySelectorAll(".job").forEach(x => x.onclick = async () => { SEL = +x.dataset.id; await loadJobs(); $("#detail").scrollIntoView({ behavior: "smooth" }); });
  }
  function hint(j) {
    return { cho_tao: "Bấm <b>Tạo tự động</b> để app làm ảnh + video.", dang_tao: "App đang tự làm (ảnh → video → chữ → ghép). Mỗi bộ khoảng 2–4 phút. <b>Điện thoại: để yên trên trang này, đừng khóa màn hình hay chuyển app</b> (bị ngắt thì app tự dừng chờ, mở lại là chạy tiếp).",
      cho_clip: "Ảnh mặc đồ đã xong. Làm clip ở <b>Meta AI</b> hoặc <b>Google Flow</b> theo các bước bên dưới (Kling, Hailuo… cũng được), tải clip lên là app tự ghép chữ + caption.",
      loi: "Tạm dừng vì các nguồn free hết lượt hoặc lỗi. Bấm <b>Chạy tiếp</b> sau ít giờ, phần đã xong được giữ lại.",
      cho_duyet: "Xem video. Ưng thì bấm <b>Duyệt video</b> để lấy caption; chưa ưng thì đổi chữ/kiểu rồi Ghép lại, hoặc Làm lại ảnh/video.",
      xong: "Đã duyệt. Tải video và copy caption để đăng (chọn nhạc thư viện Facebook lúc đăng)." }[status(j)];
  }
  function renderDetail(j) {
    const box = $("#detail"); box.hidden = false; const st = status(j);
    box.innerHTML = `<div class="btns" style="justify-content:space-between"><h2 style="margin:0">${esc(j.name)}</h2><span class="chip ${st}">${ST[st]}</span></div>
      <div class="hint">${hint(j)}</div>
      ${st === "dang_tao" ? `<div class="progress" id="prog-${j.id}"><i></i></div>` : ""}
      ${["cho_tao", "loi"].includes(st) ? `<p class="btns"><button class="main" id="runBtn">${(j.log || []).length ? "Chạy tiếp" : "Tạo tự động"}</button></p>` : ""}
      ${(j.log || []).length ? `<details ${st === "dang_tao" ? "open" : ""}><summary class="muted">Nhật ký</summary><div class="autolog">${esc(j.log.join("\n"))}</div></details>` : ""}
      ${j.outfits.map((o, i) => `<h3>Bộ ${i + 1}</h3><div class="grid3">
        <div class="slot"><span class="ttl">Bộ đồ</span><img src="${url(o.main)}"></div>
        <div class="slot"><span class="ttl">Ảnh mặc đồ${o.plain ? " (có phụ kiện)" : ""}</span>${o.look ? `<img src="${url(o.look)}"><div class="btns"><button class="small" data-redo="look" data-i="${i}">Làm lại</button>${st === "dang_tao" ? "" : o.plain ? `<button class="small" data-acc="redo" data-i="${i}">Làm lại phụ kiện</button><button class="small" data-acc="off" data-i="${i}">Bỏ phụ kiện</button>` : `<button class="small" data-acc="add" data-i="${i}">Thêm phụ kiện</button>`}${st === "dang_tao" ? "" : `<button class="small" data-acc="sun" data-i="${i}">${sunOf(j, o) ? "Bỏ kính râm" : "Đeo kính râm"}</button>`}</div>` : `<div class="empty" data-up="look" data-i="${i}">Chưa có · bấm để tự tải ảnh lên</div>`}</div>
        <div class="slot"><span class="ttl">Video${o.own ? " (clip của bạn)" : o.still ? " (ảnh chuyển động)" : ""}</span>${o.clips.length ? o.clips.map(c => `<video src="${url(c)}" controls playsinline loop muted></video>`).join("") +
          `<div class="btns">${j.vsrc === "tay" || o.own ? "" : `<button class="small" data-redo="clips" data-i="${i}">Làm lại bằng AI</button>`}<button class="small" data-up="clips" data-i="${i}">Thay bằng clip của tôi</button></div>`
          : `<div class="empty" data-up="clips" data-i="${i}">${o.look ? "Chưa có · bấm để tải clip lên" : "Chờ ảnh mặc đồ"}</div>`}
          ${o.look && st !== "dang_tao" ? `<div class="mlink slotlink"><input type="url" placeholder="Dán link Meta AI (meta.ai/share/...)" inputmode="url"><button class="small main" data-mlink="${i}">Lấy video Meta</button></div>` : ""}</div>
      </div>
      ${o.look && (!o.clips.length || o.still) && st !== "dang_tao" ? `<div class="flow meta">
        <b>Làm clip bằng Meta AI (free, đăng nhập Facebook cá nhân, khoảng 3–4 lần/ngày)</b>
        <ol>
          <li><button class="small" data-save="${i}">Lưu ảnh mặc đồ</button> <span class="muted">vào máy / thư viện ảnh</span></li>
          <li>Câu lệnh cho Meta AI <span class="muted">(sửa được nếu muốn)</span>:
            <textarea class="mprompt" id="mp-${i}" rows="6">${esc(GEN.metaPrompt(sunOf(j, o), o.kind))}</textarea>
            <button class="small main" data-mcopy="${i}">Copy câu lệnh</button> <button class="small" data-meta="${i}">Copy + mở Meta AI</button></li>
          <li>Trong Meta AI (web <a href="https://www.meta.ai/" target="_blank" rel="noopener">meta.ai</a> hoặc app Meta AI) → bấm <b>+</b> chọn ảnh mặc đồ → dán câu lệnh → gửi → chờ khoảng 40 giây → mở video đẹp hơn → bấm <b>Chia sẻ</b> → <b>Sao chép liên kết</b>. <span class="muted">Đừng bấm "Tải xuống" của Meta: bản đó dính logo.</span></li>
          <li>Dán link vào đây: <span class="mlink"><input type="url" placeholder="https://www.meta.ai/share/..." inputmode="url"><button class="small main" data-mlink="${i}">Lấy video (không logo)</button></span>
            <span class="muted">Hoặc nếu đã có file: <button class="small" data-up="clips" data-src="meta" data-i="${i}">Tải clip Meta lên</button>. App bỏ tiếng gốc và ghép chữ.</span></li>
        </ol></div>
      <div class="flow">
        <b>Hoặc làm clip bằng Google Flow (free 50 credit/ngày, tài khoản cá nhân)</b>
        <ol>
          <li><button class="small" data-save="${i}">Lưu ảnh mặc đồ</button> <span class="muted">vào máy / thư viện ảnh</span></li>
          <li><button class="small" data-prompt="${i}">Copy câu lệnh</button> <span class="muted">(chuyển động: ${esc((GEN.MOTIONS[j.motion] || GEN.MOTIONS.xoay)[0])})</span></li>
          <li><a href="https://flow.google.com" target="_blank" rel="noopener">Mở Google Flow</a> → dự án mới → khung dọc 9:16 → chọn ảnh làm khung <b>Bắt đầu</b> → dán câu lệnh → tạo → tải video 720p về máy.</li>
          <li><button class="small main" data-up="clips" data-i="${i}">Tải clip lên</button> <span class="muted">app tự xóa logo ✦ góc dưới và ghép chữ</span></li>
        </ol></div>` : ""}`).join("")}
      <h3>Ghép video</h3>
      <div class="formats">${Object.entries(RENDER.FORMATS).map(([k, v]) => `<label><input type="radio" name="dfmt" value="${k}" ${k === j.format ? "checked" : ""}>${v}</label>`).join("")}</div>
      <label>Chữ trên video (1 dòng ngắn)</label><input type="text" id="dText" maxlength="40" value="${esc(j.text)}">
      ${j.outfits.some(o => o.own && o.ownSrc !== "meta") ? `<label class="check"><input type="checkbox" id="dLogo" ${j.delogo !== false ? "checked" : ""}> Xóa logo ✦ góc phải dưới của clip tải lên (Flow / Gemini)</label>` : ""}
      <p class="btns"><button id="reRender" ${st === "dang_tao" || !j.outfits.every(o => o.clips.length) ? "disabled" : ""}>Ghép lại</button></p>
      ${(j.finals || []).length ? `<h3>Video thành phẩm</h3><div class="btns">${j.finals.map(f => `<div class="final"><video src="${url(f.blob)}" controls playsinline></video>
        <a href="${url(f.blob)}" download="${esc(f.name)}">Tải ${esc(f.name)}</a></div>`).join("")}</div>
        ${st === "cho_duyet" ? `<p><button class="main" id="approve">Duyệt video</button></p>` : ""}` : ""}
      ${st === "xong" ? `<h3>Caption</h3><textarea class="caption" id="capBox">${esc(j.caption)}</textarea><p class="btns"><button class="main" id="copyCap">Copy caption</button></p>` : ""}
      <p class="btns"><button class="small" id="reuse">Dùng người mẫu này cho bộ mới</button><button class="small" id="del" style="margin-left:auto;background:#fbe9e9;color:#a33">Xóa bộ này</button></p>`;
    const rb = $("#runBtn"); if (rb) rb.onclick = () => run(j.id);
    box.querySelectorAll("[data-redo]").forEach(b => b.onclick = async () => {
      if (!confirm("Bỏ kết quả này để làm lại?")) return;
      const o = j.outfits[+b.dataset.i]; if (b.dataset.redo === "look") { o.look = null; o.plain = null; o.accDone = false; o.clips = []; } else o.clips = [];
      o.own = o.still = false;
      j.finals = []; j.approved = false; await DB.putJob(j); run(j.id);
    });
    box.querySelectorAll("[data-acc]").forEach(b => b.onclick = async () => {
      const o = j.outfits[+b.dataset.i], a = b.dataset.acc, vid = o.clips.length && !o.own;
      if (a === "sun") {
        const on = !sunOf(j, o);
        if (!confirm((on ? "AI đeo kính râm cho người mẫu (che mắt, tốn khoảng 30 giây lượt HF)?" : "Bỏ kính râm, quay về ảnh trước đó?") + (vid ? "\nVideo của bộ này sẽ được làm lại (tốn lượt video)." : ""))) return;
        o.sun = on; if (o.plain) { o.wantAcc = o.wantAcc || j.acc; o.look = o.plain; o.plain = null; }
        o.accDone = !(on || j.acc || o.wantAcc);
        if (!o.own) { o.clips = []; o.still = false; }
        j.finals = []; j.approved = false; j.error = ""; await DB.putJob(j); run(j.id); return;
      }
      if (!confirm((a === "off" ? "Quay về ảnh không phụ kiện?" : "AI thêm giày, trang sức, túi (tốn khoảng 30 giây lượt HF)?") + (vid ? "\nVideo của bộ này sẽ được làm lại (tốn lượt video)." : ""))) return;
      if (a === "off") { o.look = o.plain; o.plain = null; o.accDone = true; o.wantAcc = false; }
      else { if (o.plain) o.look = o.plain; o.plain = null; o.accDone = false; o.wantAcc = true; }
      if (!o.own) { o.clips = []; o.still = false; }
      j.finals = []; j.approved = false; j.error = ""; await DB.putJob(j); run(j.id);
    });
    box.querySelectorAll("[data-up]").forEach(b => b.onclick = async () => {
      const kind = b.dataset.up, f = (await pick(kind === "look" ? "image/*" : "video/*"))[0]; if (!f) return;
      const o = j.outfits[+b.dataset.i];
      if (kind === "look") { o.look = await shrink(f, 2400); o.plain = null; o.accDone = true; if (!o.own) o.clips = []; }
      else return useClip(o, f, b.dataset.src || "khac");
      j.finals = []; j.approved = false; j.error = ""; await DB.putJob(j);
      if (j.outfits.every(x => x.look && x.clips.length)) { toast("Đã nhận clip, đang ghép…"); run(j.id); } else loadJobs();
    });
    async function useClip(o, f, src) {
      try { const v = await RENDER.vid(f); RENDER.drop(v); } catch (e) { return toast("Máy này không mở được clip đó. Tải bản .mp4 nhé.", 4000); }
      o.clips = [f]; o.own = true; o.ownSrc = src; o.still = false;
      j.finals = []; j.approved = false; j.error = ""; await DB.putJob(j);
      if (j.outfits.every(x => x.look && x.clips.length)) { toast("Đã nhận clip, đang ghép…"); run(j.id); } else loadJobs();
    }
    box.querySelectorAll("[data-mlink]").forEach(b => b.onclick = async () => {
      const i = +b.dataset.mlink, inp = b.parentElement.querySelector("input"), link = inp.value.trim();
      if (!link) { inp.focus(); return toast("Dán link chia sẻ Meta AI vào ô trước nhé"); }
      b.disabled = true; const old = b.textContent; b.textContent = "Đang lấy video…";
      try {
        const files = await GEN.metaLink(link);
        if (files.length > 1) toast(`Link có ${files.length} video, app lấy video 1`, 3500);
        await useClip(j.outfits[i], files[0], "meta");
      } catch (e) { toast(e.message, 5000); b.disabled = false; b.textContent = old; }
    });
    box.querySelectorAll("[data-save]").forEach(b => b.onclick = async () => {
      const i = +b.dataset.save, blob = j.outfits[i].look, name = `anh-mac-do-${i + 1}.${blob.type.includes("png") ? "png" : "jpg"}`;
      const file = new File([blob], name, { type: blob.type || "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; } }
      const a = document.createElement("a"); a.href = url(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    });
    box.querySelectorAll("[data-prompt]").forEach(b => b.onclick = async () => {
      const p = GEN.videoPrompt(j.motion, j.outfits.some(o => sunOf(j, o))) + " Vertical 9:16.";
      try { await navigator.clipboard.writeText(p); toast("Đã copy câu lệnh, dán vào Flow"); } catch (e) { window.prompt("Copy câu lệnh này:", p); }
    });
    const mtext = i => { const t = box.querySelector(`#mp-${i}`); return t ? t.value.trim() : GEN.metaPrompt(sunOf(j, j.outfits[i]), j.outfits[i].kind); };
    box.querySelectorAll("[data-mcopy]").forEach(b => b.onclick = async () => {
      const t = box.querySelector(`#mp-${b.dataset.mcopy}`), p = mtext(+b.dataset.mcopy);
      try { await navigator.clipboard.writeText(p); toast("Đã copy câu lệnh, dán vào Meta AI"); }
      catch (e) {   // no clipboard permission: select the text and try the old copy command
        let ok = false; if (t) { t.focus(); t.select(); t.setSelectionRange(0, t.value.length); try { ok = document.execCommand("copy"); } catch (x) {} }
        toast(ok ? "Đã copy câu lệnh, dán vào Meta AI" : "Đã chọn sẵn câu lệnh: bấm giữ → Sao chép", 3500);
      }
    });
    box.querySelectorAll("[data-meta]").forEach(b => b.onclick = () => {
      const p = mtext(+b.dataset.meta);
      let copied = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(p) : Promise.reject();
      const w = window.open("https://www.meta.ai/", "_blank"); if (w) try { w.opener = null; } catch (e) {}
      copied.then(() => toast("Đã copy câu lệnh, dán vào Meta AI", 3500)).catch(() => window.prompt("Copy câu lệnh này rồi dán vào Meta AI:", p));
      if (!w) toast("Trình duyệt chặn mở tab: bấm link meta.ai ở bước 3", 4000);
    });
    $("#reRender").onclick = async () => {
      j.format = document.querySelector("input[name=dfmt]:checked").value; j.text = $("#dText").value.trim();
      if ($("#dLogo")) j.delogo = $("#dLogo").checked;
      if (j.format === "chon_bo" && j.outfits.length < 2) return toast("Kiểu '1 hay 2?' cần 2 bộ đồ");
      RUN.add(j.id); busy(); renderDetail(j);
      const log = async m => { j.log.push(new Date().toLocaleTimeString("vi-VN").slice(0, 5) + " " + m); await DB.putJob(j); };
      try { await render(j, log); } catch (e) { toast("Ghép lỗi: " + e.message, 4000); }
      RUN.delete(j.id); busy(); await DB.putJob(j); loadJobs();
    };
    const ap = $("#approve"); if (ap) ap.onclick = async () => { j.approved = true; await DB.putJob(j); loadJobs(); };
    const cc = $("#copyCap"); if (cc) cc.onclick = async () => { j.caption = $("#capBox").value; await DB.putJob(j); try { await navigator.clipboard.writeText(j.caption); toast("Đã copy caption"); } catch (e) { $("#capBox").select(); toast("Bấm giữ để copy"); } };
    $("#reuse").onclick = () => { model = j.model; SELM = null; $("#modelDrop").innerHTML = `<img src="${url(model)}">`; $("#modelTag").textContent = "Người mẫu của bộ " + j.name; $("#newCard").scrollIntoView({ behavior: "smooth" }); };
    $("#del").onclick = async () => { if (!confirm("Xóa hẳn bộ này?")) return; await DB.delJob(j.id); SEL = null; loadJobs(); };
  }

  // ---------------------------------------------------------------- Meta AI link → download only (no job)
  $("#metaDl").onclick = async () => {
    const b = $("#metaDl"), inp = $("#metaUrl"), out = $("#metaOut"), link = inp.value.trim();
    if (!link) { inp.focus(); return toast("Dán link chia sẻ Meta AI vào ô trước nhé"); }
    b.disabled = true; b.textContent = "Đang tải…"; out.innerHTML = "";
    try {
      const files = await GEN.metaLink(link);
      out.innerHTML = files.map((f, n) => `<div class="final"><video src="${url(f)}" controls playsinline loop></video>
        <a class="btnlink" href="${url(f)}" download="${esc(f.name)}">⬇ Lưu video ${files.length > 1 ? n + 1 : ""}</a>
        ${navigator.canShare && navigator.canShare({ files: [f] }) ? `<button class="small" data-share="${n}">Chia sẻ / lưu vào Ảnh</button>` : ""}</div>`).join("");
      out.querySelectorAll("[data-share]").forEach(x => x.onclick = () => navigator.share({ files: [files[+x.dataset.share]] }).catch(() => {}));
      const a = out.querySelector("a[download]"); if (a) a.click();
      toast(files.length > 1 ? `Có ${files.length} video, đã lưu video 1. Bấm "Lưu video" để lưu cái khác` : "Đã tải video về máy", 4000);
    } catch (e) { toast(e.message, 5000); }
    b.disabled = false; b.textContent = "Tải video";
  };

  // ---------------------------------------------------------------- init
  (async () => {
    opts($("#style"), GEN.STYLES, "dao_pho"); opts($("#motion"), GEN.MOTIONS, "xoay");
    $("#formats").innerHTML = Object.entries(RENDER.FORMATS).map(([k, v]) => `<label><input type="radio" name="fmt" value="${k}" ${k === "don" ? "checked" : ""}>${v}</label>`).join("");
    outfits = [{ main: null, note: "", kind: "dam" }]; renderOutfits();
    await loadKeys(); await seedLibrary(); await loadLib(); await loadJobs();
    // jobs that were running when the page closed → mark paused
    for (const j of JOBS) if (!j.finals?.length && (j.log || []).length && !j.error && !j.waitClips && !RUN.has(j.id)) { j.error = "Trang bị đóng giữa chừng (điện thoại khóa màn hình hoặc tải lại trang). Bấm Chạy tiếp, phần đã xong vẫn giữ."; await DB.putJob(j); }
    renderList();
  })();
})();
