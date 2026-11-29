// OpenThor Patch Maker UI. Everything goes through the Tauri commands (otp-core); the UI only edits the project JSON.
"use strict";
const T = window.__TAURI__;
const invoke = (cmd, args) => T.core.invoke(cmd, args);
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const human = (n) => { const u = ["B", "KB", "MB", "GB"]; let i = 0, v = Number(n) || 0; while (v >= 1024 && i < 3) { v /= 1024; i++; } return (i ? v.toFixed(1) : v) + " " + u[i]; };
const TITLES = { project: "Project", files: "Files", remove: "Removals", players: "Game & DATA.INI", news: "News & changelog", hosting: "Hosting", publish: "Publish" };

let project = null, path = null, tab = "project", dirty = false, scanItems = [], siteFiles = [], toastTimer = 0, pubHex = "";

function status(msg, kind = "ok") {
  const k = kind === true ? "ok" : kind === false ? "bad" : kind;
  const t = $("#toast");
  t.className = "toast " + k;
  t.innerHTML = icon(k === "ok" ? "check" : k === "warn" ? "warn" : "error") + `<span>${esc(msg)}</span>`;
  t.hidden = false;
  clearTimeout(toastTimer);
  t.onclick = () => (t.hidden = true);
  if (k !== "bad") toastTimer = setTimeout(() => (t.hidden = true), 4500);
}

function touch() {
  dirty = true;
  $("#dirty").hidden = false;
  $("#btn-save").disabled = false;
}

function clean() {
  dirty = false;
  $("#dirty").hidden = true;
  $("#btn-save").disabled = !project;
}

const norm = (p) => String(p).replace(/\\/g, "/").replace(/^\.\//, "");
const without = (list, v) => list.filter((x) => norm(x) !== norm(v));

function bind(id, get, set) {
  const i = $(id);
  if (i.type === "checkbox") { i.checked = !!get(); i.onchange = () => { set(i.checked); touch(); }; }
  else { i.value = get() ?? ""; i.oninput = () => { set(i.value); touch(); }; }
}

function renderProject() {
  const p = project;
  bind("#f-server", () => p.server, (v) => (p.server = v));
  bind("#f-client", () => p.client, (v) => (p.client = v));
  bind("#f-site", () => p.site, (v) => (p.site = v));
  bind("#f-seed", () => p.signing_seed || "", (v) => { p.signing_seed = v || null; loadPub(); });
  bind("#f-full", () => p.full, (v) => (p.full = v));
  // OdinGuard hook: an empty profile switches it off; the og path is kept while a profile is set
  const og = () => p.odinguard || (p.odinguard = { profile: "" });
  const ogDone = () => { if (p.odinguard && !p.odinguard.profile) delete p.odinguard; };
  bind("#f-og-profile", () => p.odinguard?.profile || "", (v) => { og().profile = v; ogDone(); });
  bind("#f-og-bin", () => p.odinguard?.og || "", (v) => { if (!p.odinguard) return; if (v) p.odinguard.og = v; else delete p.odinguard.og; });
  // self-update: no version and no program = off
  const pu = () => p.patcher || (p.patcher = { version: "", files: {} });
  const puDone = () => { if (p.patcher && !p.patcher.version && !Object.keys(p.patcher.files).length) delete p.patcher; };
  const puFile = (k) => (v) => { const x = pu(); if (v) x.files[k] = v; else delete x.files[k]; puDone(); };
  bind("#u-ver", () => p.patcher?.version || "", (v) => { pu().version = v.trim(); puDone(); });
  bind("#u-win", () => p.patcher?.files?.["windows-x64"] || "", puFile("windows-x64"));
  bind("#u-mac", () => p.patcher?.files?.["macos-arm64"] || "", puFile("macos-arm64"));
  renderStatus();
  loadPub();
  renderKeyState();
}

async function renderStatus() {
  const box = $("#status-stats");
  try {
    const s = await invoke("site_status", { project });
    box.innerHTML = s.published
      ? `<div><b>${s.patches}</b><span>Patches</span></div><div><b>${s.files}</b><span>Synced files</span></div><div><b>${s.targets}</b><span>Patched GRFs</span></div><div><b>${s.signed ? "Signed" : "Unsigned"}</b><span>Patch list</span></div><div><b style="font-size:13px">${esc(s.updated || "–")}</b><span>Last publish</span></div>`
      : `<div><b>Not published</b><span>Patch site</span></div>`;
  } catch { box.innerHTML = ""; }
}

async function loadPub() {
  const seed = project?.signing_seed;
  pubHex = "";
  if (seed) {
    const dir = seed.replace(/[\\/][^\\/]*$/, "");
    try { pubHex = await invoke("read_pub", { dir }); } catch { pubHex = ""; }
  }
  $("#f-pub").value = pubHex || (seed ? "patcher.pub not found next to the key file" : "No key yet: create a key pair");
  renderConfig();
}

async function renderFiles() {
  try { scanItems = await invoke("scan", { dir: project.client }); } catch (e) { scanItems = []; status("Scan failed: " + e, false); }
  drawFiles();
}

function modeOf(path) {
  const n = norm(path);
  if (Object.keys(project.external || {}).some((x) => norm(x) === n)) return "external";
  if (Object.keys(project.offered || {}).some((x) => norm(x) === n)) return "offered";
  if ((project.package_only || []).some((x) => norm(x) === n)) return "package";
  if (project.thor.some((x) => norm(x) === n)) return "thor";
  if (project.sync.some((x) => norm(x) === n)) return "sync";
  return "ignore";
}

function setMode(path, mode) {
  const ext = project.external || (project.external = {});
  const links = Object.entries(ext).find(([k]) => norm(k) === norm(path))?.[1];
  project.thor = without(project.thor, path);
  project.sync = without(project.sync, path);
  const off = project.offered || (project.offered = {});
  const offLinks = Object.entries(off).find(([k]) => norm(k) === norm(path))?.[1];
  for (const k of Object.keys(off)) if (norm(k) === norm(path)) delete off[k];
  project.package_only = without(project.package_only || [], path);
  if (mode === "package") project.package_only.push(path);
  if (!project.package_only.length) delete project.package_only;
  for (const k of Object.keys(ext)) if (norm(k) === norm(path)) delete ext[k];
  if (mode === "thor") project.thor.push(path);
  if (mode === "sync") project.sync.push(path);
  if (mode === "external") {
    const v = prompt(`Download links for ${path} (one per line: MEGA, a release, your server). The file is not uploaded with the site; players without this version download it.`, (links || []).join("\n"));
    const l = (v || "").split(/\s+/).map((x) => x.trim()).filter(Boolean);
    if (l.length) ext[path] = l; else { status("No link given: the file stays ignored.", false); drawFiles(); }
  }
  if (mode === "offered") {
    const v = prompt(`Download links for ${path} (one per line: your server, MEGA, a release). The patcher only downloads it when the player asks (first start: "download ours" or "I have my own") and never checks, patches or repairs it afterwards. The file is not uploaded with the site; "Upload external files" uploads it.`, (offLinks || []).join("\n"));
    const l = (v || "").split(/\s+/).map((x) => x.trim()).filter(Boolean);
    if (l.length) off[path] = l; else { status("No link given: the file stays ignored.", false); drawFiles(); }
  }
  if (!Object.keys(off).length) delete project.offered;
  if (!Object.keys(ext).length) delete project.external;
  touch();
  summaryFiles();
}

function summaryFiles() {
  $("#scan-summary").textContent = `${project.thor.length} patched entry by entry · ${project.sync.length} synced whole · ${Object.keys(project.external || {}).length} external · ${Object.keys(project.offered || {}).length} offered once · ${(project.package_only || []).length} full client only`;
}

function drawFiles() {
  const t = $("#files");
  const known = new Set(scanItems.map((i) => norm(i.path)));
  const missing = [...project.thor, ...project.sync, ...Object.keys(project.external || {}), ...Object.keys(project.offered || {}), ...(project.package_only || [])].filter((p) => !known.has(norm(p))).map((p) => ({ path: p, size: 0, missing: true }));
  const rows = scanItems.concat(missing);
  t.innerHTML = '<thead><tr><th>File</th><th class="num">Size</th><th>How players get it</th></tr></thead>';
  const body = el("tbody");
  rows.forEach((r, i) => {
    const mode = modeOf(r.path);
    const tr = el("tr", null, `<td><b>${esc(r.path)}</b>${r.missing ? '<span class="sub" style="color:var(--danger)">not in the master client any more</span>' : ""}</td><td class="num">${r.missing ? "–" : human(r.size)}</td>
      <td><span class="seg" role="radiogroup" aria-label="Mode for ${esc(r.path)}">${[["thor", "Patch entries"], ["sync", "Sync whole"], ["external", "External link"], ["offered", "Offered once"], ["package", "Full client only"], ["ignore", "Ignore"]].map(([v, l]) => `<label><input type="radio" name="m${i}" value="${v}" ${mode === v ? "checked" : ""}><span>${l}</span></label>`).join("")}</span></td>`);
    tr.querySelectorAll("input").forEach((inp) => inp.addEventListener("change", () => setMode(r.path, inp.value)));
    body.appendChild(tr);
  });
  if (!rows.length) body.appendChild(el("tr", "empty-row", '<td colspan="3">No files found. Check the master client folder on the Project page.</td>'));
  t.appendChild(body);
  summaryFiles();
}

function list(sel, items, label, onremove, extra) {
  const root = $(sel);
  root.innerHTML = "";
  if (!items.length) root.appendChild(el("div", "note", label));
  items.forEach((v, i) => {
    const row = el("div", "item", `<span class="grow mono">${esc(v)}</span>`);
    if (extra) extra(row, i);
    const b = el("button", "btn icon small danger", icon("trash"));
    b.title = "Remove"; b.setAttribute("aria-label", "Remove " + v);
    b.onclick = () => { onremove(i); touch(); };
    row.appendChild(b);
    root.appendChild(row);
  });
}

function renderRemove() {
  list("#remove-list", project.remove, "Nothing is removed.", (i) => { project.remove.splice(i, 1); renderRemove(); });
}

function ensureIni() { project.data_ini = project.data_ini || { order: [], packs: [] }; return project.data_ini; }

function renderPlayers() {
  const g = () => (project.game = project.game || { exe: "", args: "", setup_exe: "" });
  bind("#g-exe", () => project.game?.exe, (v) => (g().exe = v));
  bind("#g-args", () => project.game?.args, (v) => (g().args = v));
  bind("#g-setup", () => project.game?.setup_exe, (v) => (g().setup_exe = v));
  bind("#g-max", () => project.game?.max_instances || "", (v) => (g().max_instances = Math.max(0, parseInt(v, 10) || 0)));
  bind("#n-url", () => project.news_url, (v) => (project.news_url = v));
  bind("#n-notice", () => project.notice, (v) => (project.notice = v));
  bind("#m-open", () => project.allow_patching, (v) => (project.allow_patching = v));
  bind("#m-msg", () => project.message, (v) => (project.message = v));
  renderOrder();
  renderPacks();
  renderGroups();
  renderServers();
}

function renderOrder() {
  const ini = project.data_ini || { order: [] };
  list("#order-list", ini.order, "No order set: the patcher leaves DATA.INI alone.", (i) => { ini.order.splice(i, 1); renderOrder(); }, (row, i) => {
    const mk = (ic, d, label) => { const b = el("button", "btn icon small", icon(ic)); b.title = label; b.setAttribute("aria-label", label); b.disabled = i + d < 0 || i + d >= ini.order.length; b.onclick = () => { [ini.order[i], ini.order[i + d]] = [ini.order[i + d], ini.order[i]]; touch(); renderOrder(); }; row.appendChild(b); };
    mk("up", -1, "Move up"); mk("down", 1, "Move down");
    if (String(ini.order[i]).startsWith("@pack:")) row.querySelector(".grow").insertAdjacentHTML("afterend", '<span class="tag">optional pack</span>');
  });
}

function renderPacks() {
  const ini = project.data_ini || { packs: [] };
  const t = $("#packs");
  t.innerHTML = '<thead><tr><th>Id</th><th>GRF file</th><th>Title</th><th>Title (Deutsch)</th><th>On by default</th><th>Required</th><th></th></tr></thead>';
  const body = el("tbody");
  ini.packs.forEach((p, i) => {
    const tr = el("tr", null, `<td><input value="${esc(p.id)}" size="10" aria-label="Pack id"></td><td><input value="${esc(p.file)}" size="16" aria-label="Pack file"></td><td><input value="${esc(p.title)}" size="16" aria-label="Pack title"></td><td><input value="${esc(p.titles?.de || "")}" size="16" aria-label="Pack title in German"></td>
      <td><span class="switch"><input type="checkbox" ${p.default ? "checked" : ""} aria-label="On by default"><i></i></span></td><td><span class="switch"><input type="checkbox" ${p.locked ? "checked" : ""} aria-label="Required"><i></i></span></td>
      <td><button class="btn icon small danger" title="Remove" aria-label="Remove pack">${icon("trash")}</button></td>`);
    const ins = tr.querySelectorAll("input");
    const keys = ["id", "file", "title"];
    keys.forEach((k, n) => ins[n].addEventListener("input", () => { p[k] = ins[n].value; touch(); }));
    ins[3].addEventListener("input", () => { p.titles = p.titles || {}; if (ins[3].value) p.titles.de = ins[3].value; else delete p.titles.de; touch(); });
    ins[4].addEventListener("change", () => { p.default = ins[4].checked; touch(); });
    ins[5].addEventListener("change", () => { p.locked = ins[5].checked; touch(); });
    tr.querySelector("button").onclick = () => { ini.packs.splice(i, 1); touch(); renderPacks(); };
    body.appendChild(tr);
  });
  if (!ini.packs.length) body.appendChild(el("tr", "empty-row", '<td colspan="7">No optional packs.</td>'));
  t.appendChild(body);
}

/* Optional file groups: files matched by the paths get the group's id in the patch list; a player who switches the group
   off (music) is not sent them. Paths: one per line, `folder/*` = everything below the folder. */
function renderGroups() {
  const gs = project.groups || [];
  const t = $("#groups");
  t.innerHTML = '<thead><tr><th>Id</th><th>Title</th><th>Title (Deutsch)</th><th>On by default</th><th>Paths (one per line)</th><th></th></tr></thead>';
  const body = el("tbody");
  gs.forEach((g, i) => {
    const tr = el("tr", null, `<td><input value="${esc(g.id)}" size="8" aria-label="Group id"></td><td><input value="${esc(g.title || "")}" size="14" aria-label="Group title"></td><td><input value="${esc((g.titles || {}).de || "")}" size="14" aria-label="Group title (Deutsch)"></td>
      <td><span class="switch"><input type="checkbox" ${g.default ? "checked" : ""} aria-label="On by default"><i></i></span></td><td><textarea rows="2" cols="22" aria-label="Group paths">${esc((g.paths || []).join("\n"))}</textarea></td>
      <td><button class="btn icon small danger" title="Remove" aria-label="Remove group">${icon("trash")}</button></td>`);
    const ins = tr.querySelectorAll("input");
    ins[0].addEventListener("input", () => { g.id = ins[0].value; touch(); });
    ins[1].addEventListener("input", () => { g.title = ins[1].value; touch(); });
    ins[2].addEventListener("input", () => { g.titles = g.titles || {}; if (ins[2].value) g.titles.de = ins[2].value; else delete g.titles.de; touch(); });
    ins[3].addEventListener("change", () => { g.default = ins[3].checked; touch(); });
    tr.querySelector("textarea").addEventListener("input", (e) => { g.paths = e.target.value.split("\n").map((x) => x.trim()).filter(Boolean); touch(); });
    tr.querySelector("button").onclick = () => { gs.splice(i, 1); if (!gs.length) delete project.groups; touch(); renderGroups(); };
    body.appendChild(tr);
  });
  if (!gs.length) body.appendChild(el("tr", "empty-row", '<td colspan="6">No optional groups.</td>'));
  t.appendChild(body);
}
$("#btn-group-add").onclick = () => { (project.groups || (project.groups = [])).push({ id: "music", title: "Music", default: true, paths: ["BGM/*"] }); touch(); renderGroups(); };

function today() { return new Date().toISOString().slice(0, 10); }

/* Language of a news or changelog entry: empty = every player; with languages the patcher shows the player's language,
   else English. Other codes than de/en can be typed into the project file (they are kept here). */
const LANGS = [["", "All languages"], ["de", "Deutsch"], ["en", "English"]];
function langSelect(item) {
  const opts = LANGS.some(([v]) => v === (item.lang || "")) ? LANGS : LANGS.concat([[item.lang, item.lang]]);
  return `<label class="fld"><span>Language</span><select data-lang>${opts.map(([v, n]) => `<option value="${esc(v)}" ${v === (item.lang || "") ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`;
}
function wireLang(card, item, arr, i) {
  const sel = card.querySelector("select[data-lang]");
  sel.onchange = () => { if (sel.value) item.lang = sel.value; else delete item.lang; touch(); };
  const copy = card.querySelector('[data-act="copy"]');
  if (copy) copy.onclick = () => {
    const c = JSON.parse(JSON.stringify(item));
    c.lang = item.lang === "de" ? "en" : "de";
    if (!item.lang) item.lang = c.lang === "de" ? "en" : "de";
    arr.splice(i + 1, 0, c); touch(); renderNewsPage();
  };
}

function renderNewsPage() {
  bind("#n-url2", () => project.news_url, (v) => (project.news_url = v));
  bind("#w-url", () => project.website, (v) => (project.website = v));
  const up = () => project.upload || (project.upload = {});
  const lines = (v) => v.split(/\n/).map((x) => x.trim()).filter(Boolean);
  bind("#up-site", () => (project.upload?.site || []).join("\n"), (v) => (up().site = lines(v)));
  bind("#up-pkg", () => (project.upload?.package || []).join("\n"), (v) => (up().package = lines(v)));
  bind("#up-ext", () => (project.upload?.external || []).join("\n"), (v) => (up().external = lines(v)));
  bind("#cp-news", () => project.news_from || "", (v) => (project.news_from = v.trim()));
  bind("#cp-status", () => project.status_url || "", (v) => (project.status_url = v.trim()));
  bind("#cp-realm", () => project.status_realm || "", (v) => (project.status_realm = v.trim()));
  const ll = $("#links-list");
  ll.innerHTML = "";
  project.links.forEach((l, i) => {
    const row = el("div", "item", `<input value="${esc(l.title)}" placeholder="Discord" size="14" aria-label="Link title"><input value="${esc(l.url)}" placeholder="https://…" aria-label="Link address" style="flex:1">`);
    const [t, u] = row.querySelectorAll("input");
    t.oninput = () => { l.title = t.value; touch(); }; u.oninput = () => { l.url = u.value; touch(); };
    const b = el("button", "btn icon small danger", icon("trash")); b.title = "Remove"; b.setAttribute("aria-label", "Remove link");
    b.onclick = () => { project.links.splice(i, 1); touch(); renderNewsPage(); };
    row.appendChild(b); ll.appendChild(row);
  });
  const nl = $("#news-list");
  nl.innerHTML = "";
  if (!project.news.length) nl.appendChild(el("div", "note", "No news yet."));
  project.news.forEach((n, i) => {
    const card = el("div", "card form");
    card.innerHTML = `<label class="fld"><span>Date</span><input value="${esc(n.date)}"></label>${langSelect(n)}<label class="fld wide"><span>Title</span><input value="${esc(n.title)}"></label><label class="fld wide"><span>Text</span><textarea rows="4">${esc(n.body)}</textarea></label><div class="row"><button class="btn small" data-act="up">${icon("up")}Up</button><button class="btn small" data-act="down">${icon("down")}Down</button><button class="btn small" data-act="copy" title="Adds a copy of this entry for the other language (Deutsch / English) to translate">Copy for another language</button><button class="btn small danger" data-act="del">${icon("trash")}Remove</button></div>`;
    const [d, t] = card.querySelectorAll("input"); const ta = card.querySelector("textarea");
    d.oninput = () => { n.date = d.value; touch(); }; t.oninput = () => { n.title = t.value; touch(); }; ta.oninput = () => { n.body = ta.value; touch(); };
    card.querySelectorAll("button:not([data-act=copy])").forEach((b) => (b.onclick = () => moveItem(project.news, i, b.dataset.act, renderNewsPage)));
    wireLang(card, n, project.news, i);
    nl.appendChild(card);
  });
  const cl = $("#change-list");
  cl.innerHTML = "";
  if (!project.changelog.length) cl.appendChild(el("div", "note", "No changelog yet."));
  project.changelog.forEach((c, i) => {
    const card = el("div", "card form");
    card.innerHTML = `<label class="fld"><span>Version / patch</span><input value="${esc(c.version)}" placeholder="Patch 12"></label><label class="fld"><span>Date</span><input value="${esc(c.date)}"></label>${langSelect(c)}<label class="fld wide"><span>Title (optional)</span><input value="${esc(c.title)}"></label><label class="fld wide"><span>Changes (one per line)</span><textarea rows="4">${esc((c.items || []).join("\n"))}</textarea></label><div class="row"><button class="btn small" data-act="up">${icon("up")}Up</button><button class="btn small" data-act="down">${icon("down")}Down</button><button class="btn small" data-act="copy" title="Adds a copy of this entry for the other language (Deutsch / English) to translate">Copy for another language</button><button class="btn small danger" data-act="del">${icon("trash")}Remove</button></div>`;
    const [v, d, t] = card.querySelectorAll("input"); const ta = card.querySelector("textarea");
    v.oninput = () => { c.version = v.value; touch(); }; d.oninput = () => { c.date = d.value; touch(); }; t.oninput = () => { c.title = t.value; touch(); };
    ta.oninput = () => { c.items = ta.value.split("\n").map((x) => x.trim()).filter(Boolean); touch(); };
    card.querySelectorAll("button:not([data-act=copy])").forEach((b) => (b.onclick = () => moveItem(project.changelog, i, b.dataset.act, renderNewsPage)));
    wireLang(card, c, project.changelog, i);
    cl.appendChild(card);
  });
}

function moveItem(arr, i, act, redraw) {
  if (act === "del") arr.splice(i, 1);
  else if (act === "up" && i > 0) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
  else if (act === "down" && i < arr.length - 1) [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
  touch(); redraw();
}

function renderServers() {
  const root = $("#servers-list");
  root.innerHTML = "";
  if (!project.servers.length) root.appendChild(el("div", "note", "No servers: the patcher shows no status."));
  project.servers.forEach((s, i) => {
    const row = el("div", "item", `<input value="${esc(s.name)}" size="10" placeholder="Login" aria-label="Name"><input value="${esc(s.host)}" placeholder="play.example.com" style="flex:1" aria-label="Host"><input type="number" value="${s.port}" style="width:90px" aria-label="Port">`);
    const [n, h, p] = row.querySelectorAll("input");
    n.oninput = () => { s.name = n.value; touch(); }; h.oninput = () => { s.host = h.value; touch(); }; p.oninput = () => { s.port = Number(p.value); touch(); };
    const b = el("button", "btn icon small danger", icon("trash")); b.title = "Remove"; b.setAttribute("aria-label", "Remove server");
    b.onclick = () => { project.servers.splice(i, 1); touch(); renderServers(); };
    row.appendChild(b); root.appendChild(row);
  });
}

function renderMirrors() {
  list("#mirror-list", project.base_urls, "No mirror yet: add one, or give every file a cloud link below.", (i) => { project.base_urls.splice(i, 1); renderMirrors(); renderConfig(); });
  project.sites = project.sites || [];
  list("#site-list", project.sites, "None: only needed when the patch site moves to another address.", (i) => { project.sites.splice(i, 1); touch(); renderMirrors(); renderConfig(); });
}

async function renderLinks() {
  try { siteFiles = (await invoke("files_to_upload", { project })).filter((f) => f.rel.startsWith("files/") || f.rel.startsWith("patches/")); } catch { siteFiles = []; }
  const t = $("#links");
  t.innerHTML = '<thead><tr><th>Site file</th><th class="num">Size</th><th>Full link (optional)</th></tr></thead>';
  const body = el("tbody");
  siteFiles.forEach((f) => {
    const tr = el("tr", null, `<td><b>${esc(f.rel)}</b></td><td class="num">${human(f.size)}</td><td><input value="${esc(project.url_map[f.rel] || "")}" placeholder="https://…  (share link)" style="min-width:300px" aria-label="Link for ${esc(f.rel)}"></td>`);
    tr.querySelector("input").addEventListener("input", (e) => { if (e.target.value.trim()) project.url_map[f.rel] = e.target.value.trim(); else delete project.url_map[f.rel]; touch(); linksSummary(); });
    body.appendChild(tr);
  });
  if (!siteFiles.length) body.appendChild(el("tr", "empty-row", '<td colspan="3">Publish once, then the files that need uploading appear here.</td>'));
  t.appendChild(body);
  linksSummary();
}

function linksSummary() {
  const n = Object.keys(project.url_map).length;
  $("#links-summary").textContent = siteFiles.length ? `${n} of ${siteFiles.length} files have a link` : "";
}

async function renderConfig() {
  if (!project) return;
  try {
    $("#cfg-out").textContent = await invoke("patcher_config", { project, pubHex: pubHex || "", listUrl: $("#list-url").value || null, headerName: $("#hdr-name").value || null, headerValue: $("#hdr-val").value || null });
  } catch (e) { $("#cfg-out").textContent = String(e); }
}

function setTab(name) {
  tab = name;
  document.querySelectorAll("nav button").forEach((b) => { const on = b.dataset.tab === name; b.classList.toggle("active", on); b.setAttribute("aria-current", on ? "page" : "false"); });
  document.querySelectorAll(".tab").forEach((s) => s.classList.toggle("active", s.id === "tab-" + name));
  $("#page-title").textContent = TITLES[name];
  $("#welcome").hidden = !!project;
  $("#main").scrollTop = 0;
  if (!project) return;
  if (name === "files") renderFiles();
  if (name === "hosting") { bind("#f-git", () => project.git_push, (v) => (project.git_push = v)); renderMirrors(); renderLinks(); renderConfig(); }
  if (name === "players") renderPlayers();
  if (name === "remove") renderRemove();
  if (name === "news") renderNewsPage();
  if (name === "project") renderProject();
}

function render() {
  document.body.classList.toggle("no-project", !project);
  $("#path").textContent = path || "No project open";
  $("#path").title = path || "";
  clean();
  setTab(tab);
}

async function openProject(p) {
  project = await invoke("load_project", { path: p });
  project.url_map = project.url_map || {};
  project.news = project.news || [];
  project.links = project.links || [];
  project.servers = project.servers || [];
  project.changelog = project.changelog || [];
  project.sites = project.sites || [];
  path = p;
  render();
  status("Project opened.");
}

async function save() {
  if (!project) return;
  try { await invoke("save_project", { path, project }); clean(); status("Saved."); } catch (e) { status("Not saved: " + e, false); }
}

async function openDialog() {
  const p = await T.dialog.open({ filters: [{ name: "OpenThor project", extensions: ["json"] }] });
  if (p) openProject(p).catch((e) => status(String(e), false));
}

async function newProject() {
  const client = await T.dialog.open({ directory: true, title: "Master client folder" });
  if (!client) return;
  const site = await T.dialog.open({ directory: true, title: "Folder for the patch site (output)" });
  if (!site) return;
  const file = await T.dialog.save({ defaultPath: "otp-project.json", filters: [{ name: "OpenThor project", extensions: ["json"] }] });
  if (!file) return;
  const server = (prompt("Server name shown to players", "My Ragnarok Server") || "").trim();
  if (!server) return;
  try {
    project = await invoke("new_project", { path: file, server, client, site });
    project.url_map = project.url_map || {};
    project.news = project.news || [];
  project.links = project.links || [];
  project.servers = project.servers || [];
    project.changelog = project.changelog || [];
    path = file;
    tab = "project";
    render();
    status(`Project created: ${project.thor.length} GRF to patch, ${project.sync.length} files to sync. Check the Files page.`);
  } catch (e) { status(String(e), false); }
}

async function busy(btn, label, fn) {
  const html = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = icon("patch") + label;
  $("#busy").hidden = false;
  try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = html; $("#busy").hidden = true; }
}

function drawPlan(r) {
  $("#plan-wrap").hidden = false;
  const t = $("#plan");
  const label = { file: ["file", "Whole file"], patch: ["patch", "Thor patch"], remove: ["ban", "Removal"], baseline: ["flag", "Starting point"], none: ["check", "Up to date"] };
  t.innerHTML = '<thead><tr><th>Kind</th><th>What</th><th>Detail</th><th class="num">Size</th></tr></thead>';
  const body = el("tbody");
  r.plan.forEach((p) => {
    const [ic, l] = label[p.kind] || ["file", p.kind];
    body.appendChild(el("tr", null, `<td><span class="kind ${esc(p.kind)}">${icon(ic)}${l}</span></td><td><b>${esc(p.name)}</b></td><td class="muted">${esc(p.detail)}</td><td class="num">${p.size ? human(p.size) : ""}</td>`));
  });
  t.appendChild(body);
}

async function doPublish(dry) {
  if (!project) return;
  await save();
  $("#log").textContent = "";
  const pass = $("#p-pass").value || null;
  const r = await invoke(dry ? "plan" : "publish_site", { project, grfPassword: pass });
  drawPlan(r);
  if (!dry) { status(`Published: ${r.patches_added.length} patch(es), ${r.files_updated.length} file(s). Upload the site folder.`); renderStatus(); }
  else status(r.plan.length === 1 && r.plan[0].kind === "none" ? "Nothing to publish." : `${r.plan.length} change(s) would be published.`, "ok");
}

document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
$("#btn-open").onclick = openDialog; $("#btn-open2").onclick = openDialog;
$("#btn-new").onclick = newProject; $("#btn-new2").onclick = newProject;
$("#btn-save").onclick = save;
$("#btn-scan").onclick = () => busy($("#btn-scan"), "Scanning…", renderFiles);
$("#btn-refresh-files").onclick = renderLinks;
$("#btn-plan").onclick = () => busy($("#btn-plan"), "Comparing…", () => doPublish(true).catch((e) => status(String(e), false)));
$("#btn-package").onclick = () => busy($("#btn-package"), "Packing…", async () => {
  const out = await T.dialog.save({ defaultPath: `${(project.server || "client").replace(/[^A-Za-z0-9_-]+/g, "")}-client.zip`, filters: [{ name: "ZIP", extensions: ["zip"] }] });
  if (!out) return;
  let cfg = null;
  try { cfg = await invoke("patcher_config", { project, pubHex: pubHex || "", listUrl: $("#list-url").value || null, headerName: $("#hdr-name").value || null, headerValue: $("#hdr-val").value || null }); } catch { cfg = null; }
  try {
    const r = await invoke("make_package", { project, out, patcher: $("#k-exe").value || null, patcherJson: cfg, includeExternal: $("#k-ext").checked });
    $("#log").textContent = [`${r.out}: ${r.files} files, ${human(r.size)}`, `SHA-256 ${r.sha256}`, ...(r.left_out.length ? [`left out (the patcher downloads them): ${r.left_out.join(", ")}`] : []), ...r.warnings.map((w) => "warning: " + w)].join("\n");
    status(r.warnings.length ? "Package written, with warnings (see the log)." : "Package written.", r.warnings.length ? "warn" : "ok");
    if ($("#k-up").checked) {
      const u = await invoke("upload", { project, site: false, external: false, package: r.out });
      $("#log").textContent += "\n" + u.map((x) => `uploaded to ${x.target}${x.link ? ": " + x.link : ""}`).join("\n");
      status("Package written and uploaded.");
    }
  } catch (e) { status(String(e), false); $("#log").textContent = String(e); }
});
function upLog(rs) {
  const o = $("#up-log");
  o.hidden = false;
  o.textContent = rs.map((u) => `${u.what} → ${u.target}${u.link ? "\n  " + u.link : ""}`).join("\n");
}
$("#btn-up-site").onclick = () => busy($("#btn-up-site"), "Uploading…", async () => {
  try { upLog(await invoke("upload", { project, site: true, external: false, package: null })); status("Site uploaded."); }
  catch (e) { status(String(e), false); }
});
$("#btn-up-ext").onclick = () => busy($("#btn-up-ext"), "Uploading…", async () => {
  try { upLog(await invoke("upload", { project, site: false, external: true, package: null })); status("External files uploaded. Put the links into the file list (External link)."); }
  catch (e) { status(String(e), false); }
});
$("#btn-publish").onclick = () => busy($("#btn-publish"), "Publishing…", () => doPublish(false).catch((e) => status(String(e), false)));
$("#btn-reveal").onclick = () => project && invoke("reveal", { path: project.site }).catch((e) => status(String(e), false));
$("#btn-remove-add").onclick = () => { const v = $("#remove-new").value.trim(); if (v) { project.remove.push(v); $("#remove-new").value = ""; touch(); renderRemove(); } };
$("#remove-new").onkeydown = (e) => e.key === "Enter" && $("#btn-remove-add").click();
$("#btn-order-add").onclick = () => { const v = $("#order-new").value.trim(); if (v) { ensureIni().order.push(v); $("#order-new").value = ""; touch(); renderOrder(); } };
$("#order-new").onkeydown = (e) => e.key === "Enter" && $("#btn-order-add").click();
$("#btn-pack-add").onclick = () => { ensureIni().packs.push({ id: "pack" + (project.data_ini.packs.length + 1), file: "", title: "", default: true, locked: false }); touch(); renderPacks(); };
$("#btn-link-add").onclick = () => { project.links.push({ title: "", url: "" }); touch(); renderNewsPage(); };
$("#btn-news-add").onclick = () => { project.news.unshift({ date: today(), title: "", body: "" }); touch(); renderNewsPage(); };
$("#btn-change-add").onclick = () => { project.changelog.unshift({ date: today(), version: "", title: "", items: [] }); touch(); renderNewsPage(); };
$("#btn-theme").onclick = async () => {
  const dir = await T.dialog.open({ directory: true, title: "Folder to write patcher-theme/ into (usually the master client)" });
  if (!dir) return;
  invoke("export_theme", { dir }).then((p) => status("Theme written to " + p + ". Edit it, then add its files on the Files page.")).catch((e) => status(String(e), false));
};
$("#btn-shortcut-icon").onclick = async () => {
  const image = await T.dialog.open({ title: "Logo for the shortcut (PNG, JPEG, BMP or ICO)", filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "bmp", "ico"] }] });
  if (!image) return;
  const dir = await T.dialog.open({ directory: true, title: "Master client folder (patcher-theme/shortcut.ico is written into it)" });
  if (!dir) return;
  invoke("make_shortcut_icon", { image, dir }).then((p) => status("Shortcut icon written to " + p + ". Add it on the Files page, then publish.")).catch((e) => status(String(e), false));
};
$("#btn-site-add").onclick = () => {
  const v = $("#site-new").value.trim();
  if (!v) return;
  if (!/^(https?|file):\/\/.{2,}/i.test(v)) { status("A patch site address starts with https:// (or http://).", false); return; }
  project.sites = project.sites || [];
  if (!project.sites.some((x) => x.replace(/\/+$/, "") === v.replace(/\/+$/, ""))) project.sites.push(v);
  $("#site-new").value = ""; touch(); renderMirrors(); renderConfig();
};
$("#btn-mirror-add").onclick = () => { const v = $("#mirror-new").value.trim(); if (v) { project.base_urls.push(v); $("#mirror-new").value = ""; touch(); renderMirrors(); renderConfig(); } };
$("#mirror-new").onkeydown = (e) => e.key === "Enter" && $("#btn-mirror-add").click();
$("#list-url").oninput = renderConfig;
$("#hdr-name").oninput = renderConfig;
$("#hdr-val").oninput = renderConfig;
$("#btn-server-add").onclick = () => { project.servers.push({ name: "", host: "", port: 6900 }); touch(); renderServers(); };
$("#btn-server-std").onclick = () => {
  const host = (project.servers[0] && project.servers[0].host) || "";
  project.servers = [{ name: "Login", host, port: 6900 }, { name: "Char", host, port: 6121 }, { name: "Map", host, port: 5121 }];
  touch(); renderServers();
};
$("#btn-cfg-copy").onclick = async () => { await navigator.clipboard.writeText($("#cfg-out").textContent); status("patcher.json copied."); };
$("#btn-cfg-save").onclick = async () => {
  const p = await T.dialog.save({ defaultPath: "patcher.json", filters: [{ name: "JSON", extensions: ["json"] }] });
  if (p) invoke("write_text", { path: p, text: $("#cfg-out").textContent }).then(() => status("Saved.")).catch((e) => status(String(e), false));
};
// One password-protected file with the signing key (it never leaves this computer unencrypted).
const stampKey = () => "otp.keys.backed." + (project?.signing_seed || "");
function renderKeyState() {
  const st = $("#keys-state"), has = !!project?.signing_seed, when = has ? localStorage.getItem(stampKey()) : null;
  $("#btn-keys-backup").disabled = !has || !path;
  $("#btn-keys-restore").disabled = !path;
  st.classList.toggle("warn", has && !when);
  st.innerHTML = !has ? "No key yet: create a key pair, or restore one from a backup."
    : when ? `Key backed up on ${esc(new Date(+when).toLocaleString())}.`
    : "<b>Not backed up yet.</b> Without this key you can never publish for your existing players again. One file, one password: keep it in two places (not on the server, not in git).";
}

function keysDialog(mode) {
  if (!path) { status("Save the project first.", false); return; }
  const d = $("#keys-dlg"), backup = mode === "backup";
  $("#keys-title").textContent = backup ? "Back up the signing key" : "Restore the signing key";
  $("#keys-text").textContent = backup
    ? "Choose a password (at least 8 characters). Write it down or keep it in your password manager: without it the file cannot be opened."
    : "Choose the backup file, then enter its password. A key that already exists and is the same stays as it is.";
  $("#keys-go").textContent = backup ? "Choose file and back up" : "Choose file and restore";
  $("#keys-pw2-row").hidden = !backup;
  $("#keys-force-row").hidden = backup;
  $("#keys-pw").value = $("#keys-pw2").value = ""; $("#keys-force").checked = false; $("#keys-err").hidden = true;
  d.dataset.mode = mode;
  d.showModal();
  $("#keys-pw").focus();
}
$("#btn-keys-backup").onclick = () => keysDialog("backup");
$("#btn-keys-restore").onclick = () => keysDialog("restore");
$("#keys-cancel").onclick = () => $("#keys-dlg").close();
$("#keys-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const d = $("#keys-dlg"), backup = d.dataset.mode === "backup", pw = $("#keys-pw").value;
  const fail = (m) => { $("#keys-err").textContent = m; $("#keys-err").hidden = false; };
  if (pw.length < 8) return fail("The password needs at least 8 characters.");
  if (backup && pw !== $("#keys-pw2").value) return fail("The two passwords differ.");
  try {
    if (backup) {
      const out = await T.dialog.save({ defaultPath: `${(project.server || "server").replace(/\W+/g, "-")}-keys.otpkeys`, filters: [{ name: "OpenThor key backup", extensions: ["otpkeys"] }] });
      if (!out) return;
      if (dirty) await save();
      const n = await invoke("keys_backup", { path, out, password: pw });
      localStorage.setItem(stampKey(), String(Date.now()));
      d.close(); renderKeyState();
      status(`${n} key file(s) saved encrypted and read back successfully. Keep the file in two places and remember the password.`);
    } else {
      const file = await T.dialog.open({ filters: [{ name: "OpenThor key backup", extensions: ["otpkeys"] }] });
      if (!file) return;
      if (dirty) await save();
      const res = await invoke("keys_restore", { path, file, password: pw, force: $("#keys-force").checked });
      d.close();
      await openProject(path);
      localStorage.setItem(stampKey(), String(Date.now())); renderKeyState();
      const kept = res.filter((r) => r.action === "kept").length;
      status(`Restored: ${res.filter((r) => r.action === "written").length} written, ${res.filter((r) => r.action === "same").length} already the same` + (kept ? `, ${kept} differ and were kept (tick "Replace" to overwrite).` : "."), kept ? "warn" : "ok");
    }
  } catch (e) { fail(String(e)); }
});

$("#btn-keygen").onclick = async () => {
  const dir = await T.dialog.open({ directory: true, title: "Folder for the new key pair (keep it private)" });
  if (!dir) return;
  try {
    const k = await invoke("make_keys", { dir });
    project.signing_seed = k.seed_path; pubHex = k.pub_hex; touch(); renderProject();
    status("Key pair ready. BACK UP signing.seed now (password manager or encrypted archive). Without it you can never publish for your existing players again.");
  } catch (e) { status(String(e), false); }
};
document.querySelectorAll(".pick").forEach((b) => b.addEventListener("click", async () => {
  const p = await T.dialog.open({ directory: !!b.dataset.dir });
  if (p) { const i = $("#" + b.dataset.for); i.value = p; i.dispatchEvent(new Event("input")); }
}));
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "o") { e.preventDefault(); openDialog(); }
});
window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

(async () => {
  try {
    $("#ver").textContent = "v" + (await invoke("app_version"));
    await T.event.listen("log", (ev) => { const l = $("#log"); l.textContent += (l.textContent ? "\n" : "") + ev.payload; l.scrollTop = l.scrollHeight; });
  } catch (e) { status(String(e), false); }
  render();
})();
