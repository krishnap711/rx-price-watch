// "Look up your medicine": type-ahead search over every medicine, and a result card that
// explains what the data says about it in plain language. Links are shareable (#drug=KEY).
import * as Plot from "@observablehq/plot";

const UNIT = { EA: "each (tablet, capsule…)", ML: "per mL", GM: "per gram" };
const unitShort = { EA: "each", ML: "/mL", GM: "/g" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function setupLookup({ index, base, fmt, onOpen }) {
  const input = document.getElementById("q"), list = document.getElementById("suggest"), result = document.getElementById("result");
  const drawer = document.getElementById("drawer"), scrim = document.getElementById("scrim");
  let lastFocus = null;
  function show() {
    lastFocus = document.activeElement;
    drawer.hidden = false; scrim.hidden = false; document.body.classList.add("locked");
    requestAnimationFrame(() => { drawer.classList.add("open"); scrim.classList.add("show"); });
    result.scrollTop = 0;
    setTimeout(() => drawer.querySelector(".close")?.focus({ preventScroll: true }), 50);
  }
  function hide() {
    drawer.classList.remove("open"); scrim.classList.remove("show"); document.body.classList.remove("locked");
    setTimeout(() => { drawer.hidden = true; scrim.hidden = true; }, 450);
    if (location.hash.startsWith("#drug=") || location.hash === "#browse") history.replaceState(null, "", location.pathname + location.search);
    lastFocus?.focus?.({ preventScroll: true });
  }
  scrim.addEventListener("click", hide);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && drawer.classList.contains("open")) hide(); });
  // swipe the sheet down to close it on phones
  let y0 = null;
  drawer.addEventListener("touchstart", (e) => { y0 = result.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  drawer.addEventListener("touchend", (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 90) hide(); y0 = null; }, { passive: true });
  const shards = {};
  const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const squash = (s) => norm(s).replace(/ /g, "");
  const rows = index.map((d) => ({ ...d, _n: norm(d.n), _b: norm(d.b), _k: norm(d.k), _w: [...new Set([d.n, ...(d.b ? d.b.split("; ") : [])].map(squash))] }));
  const byKey = new Map(index.map((d) => [d.k, d]));

  // spelling-tolerant similarity: share of letter pairs two words have in common (Dice)
  const pairs = (w) => { const o = new Map(); for (let i = 0; i < w.length - 1; i++) { const p = w.slice(i, i + 2); o.set(p, (o.get(p) || 0) + 1); } return o; };
  function dice(a, b) {
    if (a.length < 2 || b.length < 2) return 0;
    const A = pairs(a), B = pairs(b); let hit = 0;
    for (const [p, n] of A) hit += Math.min(n, B.get(p) || 0);
    return (2 * hit) / (a.length - 1 + b.length - 1);
  }
  function similar(d, q) {
    // compare against each name and the same-length start of it ("atorvastin" vs "atorvastatin calcium")
    let best = 0;
    for (const w of d._w) best = Math.max(best, dice(q, w), dice(q, w.slice(0, q.length + 2)));
    return best;
  }

  let shown = [], sel = -1, fuzzyFrom = -1;
  function search(qs) {
    const q = norm(qs);
    if (q.length < 2) return [];
    const score = (d) => {
      const hay = [d._n, d._b, d._k];
      if (hay.some((h) => h.startsWith(q))) return 3;
      if (hay.some((h) => h.split(" ").some((w) => w.startsWith(q)))) return 2;
      if (hay.some((h) => h.includes(q))) return 1;
      return 0;
    };
    const exact = rows.map((d) => [score(d), d]).filter(([x]) => x).sort((a, b) => b[0] - a[0] || (b[1].sp || 0) - (a[1].sp || 0)).slice(0, 8).map(([, d]) => d);
    fuzzyFrom = -1;
    if (exact.length < 4 && q.length >= 3) {
      const qq = q.replace(/ /g, ""), seen = new Set(exact.map((d) => d.k));
      const close = rows.filter((d) => !seen.has(d.k)).map((d) => [similar(d, qq), d]).filter(([x]) => x >= 0.5)
        .sort((a, b) => b[0] - a[0]).slice(0, 6 - Math.min(exact.length, 3)).map(([, d]) => d);
      if (close.length) { fuzzyFrom = exact.length; return [...exact, ...close]; }
    }
    return exact;
  }
  const tags = (d) => `${d.sh === "Current" ? '<span class="badge short">shortage</span>' : ""}${d.ng ? `<span class="badge neg">negotiated ${d.ng}</span>` : ""}`;
  function render() {
    const q = norm(input.value);
    if (!shown.length && q.length >= 3) {
      list.hidden = false;
      list.innerHTML = `<li class="none" role="option" aria-selected="false" data-browse="1"><span>No medicine matches “${esc(input.value)}”.</span><span class="b">Browse all A–Z →</span></li>`;
      return;
    }
    list.hidden = !shown.length;
    list.innerHTML = shown.map((d, i) => `${i === fuzzyFrom ? '<li class="sep" aria-hidden="true">Did you mean…</li>' : ""}<li role="option" data-i="${i}" aria-selected="${i === sel}">
      <span><span class="n">${esc(d.n)}</span>${d.b ? ` <span class="b">${esc(d.b.split("; ").slice(0, 3).join(", "))}</span>` : ""}</span>
      <span class="tags">${tags(d)}</span></li>`).join("") + (shown.length ? '<li class="more" data-browse="1">Not here? Browse all medicines A–Z →</li>' : "");
  }
  input.addEventListener("input", () => { shown = search(input.value); sel = shown.length ? 0 : -1; render(); });
  input.addEventListener("focus", () => { if (input.value) { shown = search(input.value); render(); } });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { sel = Math.min(shown.length - 1, sel + 1); render(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
    else if (e.key === "Enter" && shown[sel]) { open(shown[sel].k); }
    else if (e.key === "Enter" && !shown.length && norm(input.value).length >= 2) { browse({ filter: input.value }); }
    else if (e.key === "Escape") { shown = []; render(); }
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li"); if (!li) return;
    if (li.dataset.browse) { e.preventDefault(); browse({ filter: shown.length ? "" : input.value }); return; }
    if (li.dataset.i) open(shown[+li.dataset.i].k);
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".search")) { shown = []; render(); } });

  // ---------------------------------------------------------------- A–Z directory
  // Every medicine plus every brand name (pointing to its medicine), filterable and grouped by letter.
  const entries = [];
  for (const d of index) {
    entries.push({ name: d.n, key: d.k, of: null, d });
    for (const b of (d.b ? d.b.split("; ") : [])) if (b && norm(b) !== norm(d.n)) entries.push({ name: b, key: d.k, of: d.n, d });
  }
  const letterOf = (s) => { const c = norm(s)[0] || "#"; return c >= "a" && c <= "z" ? c.toUpperCase() : "#"; };
  entries.forEach((e) => { e.letter = letterOf(e.name); e._s = norm(e.name); e._q = squash(e.name); });
  entries.sort((a, b) => a._s.localeCompare(b._s));
  const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];
  const FLAGS = [
    ["sh", "In shortage", (d) => d.sh === "Current"],
    ["g", "Generic available", (d) => d.g],
    ["ng", "Negotiated price", (d) => !!d.ng],
    ["np", "Has pharmacy price", (d) => d.np > 0],
  ];
  const state = { letter: null, filter: "", flags: new Set(), scroll: 0, all: false };

  function browse(opts = {}) {
    if (opts.filter != null) state.filter = opts.filter;
    if (opts.letter) state.letter = opts.letter;
    shown = []; render(); input.blur();
    const counts = Object.fromEntries(LETTERS.map((L) => [L, 0]));
    entries.forEach((e) => counts[e.letter]++);
    state.letter ??= LETTERS.find((L) => counts[L]) || "A";
    result.innerHTML = `
      <div class="drug-top"><div class="drug-head"><h2 id="drug-title">All medicines A–Z</h2>
        <span class="brands">${index.length.toLocaleString("en-US")} medicines and their brand names. Tap any name to see its data.</span></div>
        <button class="close" type="button" aria-label="Close">Close ✕</button></div>
      <div class="browse-tools">
        <input class="browse-filter" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="Filter: type any part of a name" aria-label="Filter medicines" value="${esc(state.filter)}" />
        <div class="browse-flags">${FLAGS.map(([k, label]) => `<button type="button" data-f="${k}" aria-pressed="${state.flags.has(k)}">${label}</button>`).join("")}</div>
        <nav class="az" aria-label="Letters">${LETTERS.map((L) => `<button type="button" data-l="${L}" ${counts[L] ? "" : "disabled"} aria-pressed="${L === state.letter}">${L}</button>`).join("")}</nav>
      </div>
      <p class="browse-count" aria-live="polite"></p>
      <div class="browse-list"></div>`;
    const listEl = result.querySelector(".browse-list"), countEl = result.querySelector(".browse-count"), filterEl = result.querySelector(".browse-filter");
    const draw = () => {
      const q = norm(state.filter), qq = q.replace(/ /g, "");
      const flagOk = (e) => [...state.flags].every((k) => FLAGS.find((f) => f[0] === k)[2](e.d));
      let items, heading;
      if (q) {
        let hits = entries.filter((e) => (e._s.includes(q) || e._q.includes(qq) || norm(e.d.k).includes(q)) && flagOk(e));
        if (!hits.length && qq.length >= 3) hits = entries.filter((e) => flagOk(e) && Math.max(dice(qq, e._q), dice(qq, e._q.slice(0, qq.length + 2))) >= 0.5);
        items = hits; heading = `${hits.length.toLocaleString("en-US")} match${hits.length === 1 ? "" : "es"} for “${esc(state.filter)}”${hits.length && !entries.some((e) => e._s.includes(q)) ? " (closest spellings)" : ""}`;
      } else if (state.all && state.flags.size) {
        // a filter tapped on its own shows every letter
        items = entries.filter(flagOk);
        heading = `${items.length.toLocaleString("en-US")} name${items.length === 1 ? "" : "s"}, all letters`;
      } else {
        items = entries.filter((e) => e.letter === state.letter && flagOk(e));
        heading = `${items.length.toLocaleString("en-US")} name${items.length === 1 ? "" : "s"} under ${state.letter}`;
      }
      const allMode = q || (state.all && state.flags.size);
      result.querySelectorAll(".az button").forEach((b) => { b.setAttribute("aria-pressed", String(!allMode && b.dataset.l === state.letter)); });
      countEl.innerHTML = heading + (state.flags.size ? ` · filtered: ${[...state.flags].map((k) => FLAGS.find((f) => f[0] === k)[1].toLowerCase()).join(", ")}` : "");
      const MAX = 400;
      listEl.innerHTML = items.slice(0, MAX).map((e) => `<button type="button" class="brow" data-k="${esc(e.key)}">
          <span class="bn">${esc(e.name)}</span>
          <span class="bs">${e.of ? `brand of ${esc(e.of)}` : esc((e.d.b || "").split("; ").slice(0, 3).join(", "))}</span>
          <span class="bt">${tags(e.d)}${e.d.g ? '<span class="badge gen">generic</span>' : ""}${e.d.np ? "" : '<span class="badge">no pharmacy price</span>'}</span>
        </button>`).join("") + (items.length > MAX ? `<p class="sub">Showing the first ${MAX}. Type more of the name to narrow it down.</p>` : "")
        + (items.length ? "" : `<p class="sub">Nothing here${state.flags.size ? " with these filters" : ""}. Try fewer letters or another spelling.</p>`);
    };
    draw();
    filterEl.addEventListener("input", () => { state.filter = filterEl.value; draw(); });
    result.querySelector(".az").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b || b.disabled) return;
      state.letter = b.dataset.l; state.filter = ""; state.all = false; filterEl.value = ""; draw();
    });
    result.querySelector(".browse-flags").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      state.flags.has(b.dataset.f) ? state.flags.delete(b.dataset.f) : state.flags.add(b.dataset.f);
      state.all = true;
      b.setAttribute("aria-pressed", String(state.flags.has(b.dataset.f))); draw();
    });
    listEl.addEventListener("click", (e) => { const b = e.target.closest(".brow"); if (b) { state.scroll = result.scrollTop; open(b.dataset.k, { fromBrowse: true }); } });
    result.querySelector(".close").addEventListener("click", hide);
    if (drawer.hidden || !drawer.classList.contains("open")) show();
    if (opts.restore) requestAnimationFrame(() => (result.scrollTop = state.scroll));
    else result.scrollTop = 0;
    history.replaceState(null, "", "#browse");
  }

  async function open(key, opts = {}) {
    const meta = byKey.get(key);
    if (!meta) return;
    shown = []; render(); if (!opts.fromBrowse) input.value = meta.n; input.blur();
    shards[meta.f] ??= await fetch(`${base}drugs/${meta.f}.json`).then((r) => r.json());
    const d = shards[meta.f][key];
    result.innerHTML = (opts.fromBrowse ? '<button type="button" class="back">← All medicines</button>' : "") + card(d, fmt);
    if (!drawer.classList.contains("open")) show(); else result.scrollTop = 0;
    requestAnimationFrame(() => drawCharts(d, fmt));
    result.querySelector(".close").addEventListener("click", hide);
    result.querySelector(".back")?.addEventListener("click", () => browse({ restore: true }));
    history.replaceState(null, "", `#drug=${encodeURIComponent(key)}`);
    onOpen?.(result);
  }
  const fromHash = () => {
    const m = location.hash.match(/drug=([^&]+)/);
    if (m) open(decodeURIComponent(m[1]));
    else if (location.hash === "#browse") browse();
  };
  window.addEventListener("hashchange", fromHash);
  fromHash();
  return { open, browse, close: hide, has: (key) => byKey.has(key) };
}

function spark(series, up) {
  const v = series?.v || [];
  if (v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v), W = 110, H = 28;
  const pts = v.map((y, i) => `${(i / (v.length - 1)) * W},${H - 3 - ((y - lo) / (hi - lo || 1)) * (H - 6)}`).join(" ");
  return `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${up ? "var(--up)" : "var(--down)"}" stroke-width="1.6"/></svg>`;
}

function median(a) { const s = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; }

// the negotiated price that matters now: the one in effect, else the next to start, else the last
function negotiation(list) {
  const priced = (list || []).filter((n) => n.first_price != null);
  return priced.find((n) => n.status === "in effect") || priced.find((n) => n.status === "upcoming") || priced[priced.length - 1] || null;
}

function negotiationNote(list, f) {
  const n = negotiation(list), day = (x) => f.date(x, { month: "short", day: "numeric", year: "numeric" });
  if (!n) {
    const no = (list || []).find((x) => x.status === "not negotiated");
    return no ? `Medicare selected ${esc(no.display_name)} for price negotiation for ${no.price_year}, but no price was set because it left the program first.` : null;
  }
  const parts = n.is_part_b ? "Medicare Part B and Part D" : "Medicare Part D";
  const price = n.status === "in effect" && n.price_now != null ? n.price_now : n.first_price;
  let t = n.status === "upcoming"
    ? `From <b>${day(n.starts_on)}</b>, Medicare's negotiated price for ${esc(n.display_name)} is <b>${f.exact(price)}</b> for a 30-day supply`
    : n.status === "ended"
      ? `Medicare's negotiated price for ${esc(n.display_name)} (${f.exact(n.first_price)} for a 30-day supply) ended on ${day(n.ends_on)}`
      : `Medicare's negotiated price for ${esc(n.display_name)} is <b>${f.exact(price)}</b> for a 30-day supply`;
  if (n.status !== "ended" && n.list_price_30day) t += `, versus a ${n.list_price_year} list price of ${f.exact(n.list_price_30day)} (${n.discount_pct}% lower)`;
  t += `. It applies to people with ${parts}.`;
  // the next scheduled change: for an upcoming price, the one after it starts
  const step = n.status === "upcoming"
    ? (n.latest_price > n.first_price + 0.005 ? { p: n.latest_price, d: n.latest_price_from } : null)
    : (n.next_price != null && Math.abs(n.next_price - price) > 0.005 ? { p: n.next_price, d: n.next_price_from } : null);
  if (step) t += ` With the yearly inflation adjustment it ${step.p > price ? "rises" : "changes"} to ${f.exact(step.p)} on ${day(step.d)}.`;
  const next = (list || []).find((x) => x.first_price != null && x.price_year > n.price_year);
  if (n.ends_on && n.status !== "ended") t += n.end_reason === "renegotiated" && next
    ? ` It was renegotiated: ${f.exact(next.first_price)} from ${day(next.starts_on)}.`
    : ` It ends on ${day(n.ends_on)}, because the drug leaves the program (usually when a generic or biosimilar arrives).`;
  return t;
}

function card(d, f) {
  const ng = negotiation(d.negotiated);
  const gens = d.products.filter((p) => p.c === "G"), brands = d.products.filter((p) => p.c === "B");
  const cheapest = [...d.products].sort((a, b) => a.p - b.p)[0];
  const med52 = median(d.products.map((p) => p.p52));
  const lastM = d.medicare[d.medicare.length - 1];
  const badges = [
    d.shortage ? `<span class="badge short">${d.shortage.status === "Current" ? "In shortage now" : "To be discontinued"}</span>` : "",
    ng ? `<span class="badge neg">${ng.status === "ended" ? "Negotiated price ended" : ng.status === "upcoming" ? `Medicare negotiated price from ${ng.price_year}` : "Medicare negotiated price"}</span>` : "",
    gens.length ? '<span class="badge gen">Generic available</span>' : "",
    d.products.some((p) => p.spike) ? '<span class="badge spike">Recent price spike</span>' : "",
  ].join("");

  // plain-language notes, each only when the data supports it
  const notes = [];
  const gapB = brands.find((p) => p.gp && p.gr);
  if (gapB) notes.push(`Pharmacies pay about <b>${f.usd(gapB.p)}</b> ${UNIT[gapB.u] ?? gapB.u} for <b>${esc(gapB.d)}</b>, versus <b>${f.usd(gapB.gp)}</b> for its generic equivalent (${f.x(gapB.gr)}). Ask your doctor or pharmacist whether the generic is right for you.`);
  else if (gens.length && brands.length) notes.push(`Both brand and generic versions are on the market. Generic versions start at <b>${f.usd(Math.min(...gens.map((p) => p.p)))}</b> ${UNIT[gens[0].u] ?? ""} in pharmacy cost.`);
  const sp = d.products.filter((p) => p.spike);
  if (sp.length) notes.push(`<b>${esc(sp[0].d)}</b> rose <b>${f.pct(sp[0].p13)}</b> in pharmacy cost over the last 13 weeks.`);
  else if (med52 != null && Math.abs(med52) >= 5) notes.push(`Over the past year its pharmacy cost ${med52 > 0 ? "rose" : "fell"} a median <b>${f.pct(Math.abs(med52))}</b> across ${d.products.length} product${d.products.length > 1 ? "s" : ""}.`);
  if (d.shortage) notes.push(d.shortage.status === "Current"
    ? `The FDA has listed this medicine in shortage since <b>${f.date(d.shortage.first_posted)}</b>. Some forms or strengths may be hard to find, so it can help to call your pharmacy ahead.`
    : `A manufacturer has told the FDA a version of this medicine will be discontinued.`);
  const ngNote = negotiationNote(d.negotiated, f);
  if (ngNote) notes.push(ngNote);
  if (lastM) notes.push(`Medicare Part D spent <b>${f.money(lastM.spending)}</b> on it in ${lastM.year}, across <b>${f.n(lastM.claims)}</b> prescriptions.`);
  if (!d.products.length) notes.push("There is no retail pharmacy price for it in NADAC. It may be given in clinics or hospitals, or not sold through retail pharmacies.");

  const tiles = [
    cheapest ? tile("Lowest pharmacy cost", f.usd(cheapest.p), `${esc(cheapest.d)} · ${UNIT[cheapest.u] ?? cheapest.u}`) : "",
    med52 != null ? tile("Price change, 1 year", f.pct(med52, true), "median across its products", med52 > 1 ? "up" : med52 < -1 ? "down" : "") : "",
    lastM ? tile(`Medicare spending ${lastM.year}`, f.money(lastM.spending, true), `${f.n(lastM.beneficiaries)} people`) : "",
    ng && ng.status !== "ended" ? tile(ng.status === "upcoming" ? `Negotiated price from ${ng.price_year}` : "Negotiated price now",
      f.exact(ng.status === "in effect" && ng.price_now != null ? ng.price_now : ng.first_price),
      `30-day supply${ng.list_price_30day ? ` · list ${f.usd(ng.list_price_30day)}` : ""}`) : "",
  ].join("");

  const rowsHtml = d.products.map((p) => `<tr>
      <td class="prod-name">${esc(p.d)} ${p.c === "B" ? '<span class="badge gen" style="opacity:.8">brand</span>' : ""}${p.otc ? ' <span class="badge">OTC</span>' : ""}
        ${p.u === "EA" ? `<small class="sub">30 units ≈ ${f.usd(p.p * 30)}</small>` : ""}</td>
      <td class="num">${f.usd(p.p)}<span style="color:var(--ink-3)"> ${unitShort[p.u] ?? p.u}</span></td>
      <td class="num hide-sm">${p.u === "EA" ? f.usd(p.p * 30) : "–"}</td>
      <td class="num ${p.p52 > 1 ? "pos" : p.p52 < -1 ? "neg" : ""}">${p.p52 == null ? "–" : f.pct(p.p52, true)}</td>
      <td class="hide-sm">${spark(p.s, (p.p52 ?? 0) > 0)}</td></tr>`).join("");
  const st = (d.states || []).filter((s) => s.geo !== "United States").map((s) => `<tr><td>${esc(s.geo)}</td><td class="num">#${s.rank_in_geo}</td><td class="num">${f.money(s.drug_cost)}</td><td class="num">${f.usd(s.cost_per_beneficiary)}</td></tr>`).join("");

  return `<div class="drug-top"><div class="drug-head"><h2 id="drug-title">${esc(d.n)}</h2>${d.b ? `<span class="brands">${esc(d.b)}</span>` : ""}</div>
    <button class="close" type="button" aria-label="Close">Close ✕</button></div>
    <div class="badges">${badges}</div>
    <div class="plain"><h3>What the data says</h3><ul>${notes.map((n) => `<li>${n}</li>`).join("")}</ul></div>
    <div class="tiles">${tiles}</div>
    ${d.products.length ? `<div class="card"><h3>Pharmacy cost by product</h3><p class="sub">Average price retail pharmacies pay per unit (NADAC), latest weekly file. Not what you pay at the counter. "30 units" is a rough cost for 30 tablets or capsules.</p>
      <div class="tablewrap"><table><thead><tr><th>Product</th><th class="num">Per unit</th><th class="num hide-sm">30 units</th><th class="num">1 year</th><th class="hide-sm">Trend</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
      ${d.more_products ? `<p class="sub">…and ${d.more_products} more products.</p>` : ""}</div>` : ""}
    <div class="grid2">
      ${d.medicare.length ? `<div class="card"><h3>Medicare Part D spending by year</h3><p class="sub">Gross spending before rebates, all versions combined.</p><div id="drug-medicare"></div></div>` : ""}
      ${st ? `<div class="card"><h3>New Jersey &amp; New York</h3><p class="sub">Rank among all drugs by Medicare Part D cost in the state, newest year.</p><div class="tablewrap"><table><thead><tr><th>State</th><th class="num">Rank</th><th class="num">Cost</th><th class="num">Per person</th></tr></thead><tbody>${st}</tbody></table></div></div>` : ""}
    </div>
    <p class="sub">Not medical advice. Sources: CMS Medicare Part D, Medicaid NADAC, FDA drug shortages, CMS negotiated prices.</p>`;
}

function tile(k, v, n, cls = "") { return `<div class="tile ${cls}"><div class="k">${k}</div><div class="v">${v}</div><div class="n">${n}</div></div>`; }

function drawCharts(d, f) {
  const el = document.getElementById("drug-medicare");
  if (!el || !d.medicare.length) return;
  const W = el.clientWidth || 480;
  el.replaceChildren(Plot.plot({
    width: W, height: 220, marginLeft: 60, style: { background: "transparent", color: "var(--ink-2)", fontFamily: "var(--mono)" },
    x: { label: null, tickFormat: (y) => String(y), type: "band" }, y: { label: null, grid: true, tickFormat: (v) => f.money(v, true) },
    marks: [Plot.barY(d.medicare, { x: "year", y: "spending", fill: "var(--s1)", rx: 4, tip: true,
      title: (r) => `${r.year}\n${f.money(r.spending)}\n${f.n(r.claims)} prescriptions\n${f.n(r.beneficiaries)} people` }), Plot.ruleY([0])],
  }));
}
