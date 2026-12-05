// "Look up your medicine": type-ahead search over every medicine, and a result card that
// explains what the data says about it in plain language. Links are shareable (#drug=KEY).
import * as Plot from "@observablehq/plot";

const UNIT = { EA: "each (tablet, capsule…)", ML: "per mL", GM: "per gram" };
const unitShort = { EA: "each", ML: "/mL", GM: "/g" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function setupLookup({ index, base, fmt, onOpen }) {
  const input = document.getElementById("q"), list = document.getElementById("suggest"), result = document.getElementById("result");
  const shards = {};
  const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const rows = index.map((d) => ({ ...d, _n: norm(d.n), _b: norm(d.b), _k: norm(d.k) }));
  let shown = [], sel = -1;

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
    return rows.map((d) => [score(d), d]).filter(([s]) => s).sort((a, b) => b[0] - a[0] || (b[1].sp || 0) - (a[1].sp || 0)).slice(0, 8).map(([, d]) => d);
  }
  function render() {
    list.hidden = !shown.length;
    list.innerHTML = shown.map((d, i) => `<li role="option" data-i="${i}" aria-selected="${i === sel}">
      <span><span class="n">${esc(d.n)}</span>${d.b ? ` <span class="b">${esc(d.b.split("; ").slice(0, 3).join(", "))}</span>` : ""}</span>
      <span class="tags">${d.sh === "Current" ? '<span class="badge short">shortage</span>' : ""}${d.ng ? `<span class="badge neg">negotiated ${d.ng}</span>` : ""}</span></li>`).join("");
  }
  input.addEventListener("input", () => { shown = search(input.value); sel = shown.length ? 0 : -1; render(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { sel = Math.min(shown.length - 1, sel + 1); render(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
    else if (e.key === "Enter" && shown[sel]) { open(shown[sel].k); }
    else if (e.key === "Escape") { shown = []; render(); }
  });
  list.addEventListener("mousedown", (e) => { const li = e.target.closest("li"); if (li) open(shown[+li.dataset.i].k); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".search")) { shown = []; render(); } });

  async function open(key, scroll = true) {
    const meta = index.find((d) => d.k === key);
    if (!meta) return;
    shown = []; render(); input.value = meta.n;
    shards[meta.f] ??= await fetch(`${base}drugs/${meta.f}.json`).then((r) => r.json());
    const d = shards[meta.f][key];
    result.hidden = false;
    result.innerHTML = card(d, fmt);
    drawCharts(d, fmt);
    result.querySelector(".close").addEventListener("click", () => { result.hidden = true; history.replaceState(null, "", location.pathname); });
    history.replaceState(null, "", `#drug=${encodeURIComponent(key)}`);
    if (scroll) result.scrollIntoView({ behavior: "smooth", block: "start" });
    onOpen?.(result);
  }
  const fromHash = () => { const m = location.hash.match(/drug=([^&]+)/); if (m) open(decodeURIComponent(m[1])); };
  window.addEventListener("hashchange", fromHash);
  fromHash();
  return { open };
}

function spark(series, up) {
  const v = series?.v || [];
  if (v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v), W = 110, H = 28;
  const pts = v.map((y, i) => `${(i / (v.length - 1)) * W},${H - 3 - ((y - lo) / (hi - lo || 1)) * (H - 6)}`).join(" ");
  return `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${up ? "var(--up)" : "var(--down)"}" stroke-width="1.6"/></svg>`;
}

function median(a) { const s = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; }

function card(d, f) {
  const gens = d.products.filter((p) => p.c === "G"), brands = d.products.filter((p) => p.c === "B");
  const cheapest = [...d.products].sort((a, b) => a.p - b.p)[0];
  const med52 = median(d.products.map((p) => p.p52));
  const lastM = d.medicare[d.medicare.length - 1];
  const badges = [
    d.shortage ? `<span class="badge short">${d.shortage.status === "Current" ? "In shortage now" : "To be discontinued"}</span>` : "",
    d.negotiated ? `<span class="badge neg">Medicare negotiated price from ${d.negotiated.price_year}</span>` : "",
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
  if (d.negotiated) notes.push(`From <b>${d.negotiated.price_year}</b>, Medicare's negotiated price for ${esc(d.negotiated.drug_name)} is <b>${f.usd(d.negotiated.negotiated_price_30day)}</b> for a 30-day supply, versus a list price of ${f.usd(d.negotiated.list_price_30day)} in ${d.negotiated.list_price_year} (${d.negotiated.discount_pct}% lower). It applies to people with Medicare Part D.`);
  if (lastM) notes.push(`Medicare Part D spent <b>${f.money(lastM.spending)}</b> on it in ${lastM.year}, across <b>${f.n(lastM.claims)}</b> prescriptions.`);
  if (!d.products.length) notes.push("There is no retail pharmacy price for it in NADAC. It may be given in clinics or hospitals, or not sold through retail pharmacies.");

  const tiles = [
    cheapest ? tile("Lowest pharmacy cost", f.usd(cheapest.p), `${esc(cheapest.d)} · ${UNIT[cheapest.u] ?? cheapest.u}`) : "",
    med52 != null ? tile("Price change, 1 year", f.pct(med52, true), "median across its products", med52 > 1 ? "up" : med52 < -1 ? "down" : "") : "",
    lastM ? tile(`Medicare spending ${lastM.year}`, f.money(lastM.spending, true), `${f.n(lastM.beneficiaries)} people`) : "",
    d.negotiated ? tile(`Negotiated price ${d.negotiated.price_year}`, f.usd(d.negotiated.negotiated_price_30day), `30-day supply · list ${f.usd(d.negotiated.list_price_30day)}`) : "",
  ].join("");

  const rowsHtml = d.products.map((p) => `<tr>
      <td>${esc(p.d)} ${p.c === "B" ? '<span class="badge gen" style="opacity:.8">brand</span>' : ""}${p.otc ? ' <span class="badge">OTC</span>' : ""}</td>
      <td class="num">${f.usd(p.p)}<span style="color:var(--ink-3)"> ${unitShort[p.u] ?? p.u}</span></td>
      <td class="num">${p.u === "EA" ? f.usd(p.p * 30) : "–"}</td>
      <td class="num ${p.p52 > 1 ? "pos" : p.p52 < -1 ? "neg" : ""}">${p.p52 == null ? "–" : f.pct(p.p52, true)}</td>
      <td>${spark(p.s, (p.p52 ?? 0) > 0)}</td></tr>`).join("");
  const st = (d.states || []).filter((s) => s.geo !== "United States").map((s) => `<tr><td>${esc(s.geo)}</td><td class="num">#${s.rank_in_geo}</td><td class="num">${f.money(s.drug_cost)}</td><td class="num">${f.usd(s.cost_per_beneficiary)}</td></tr>`).join("");

  return `<button class="close" type="button">Close ✕</button>
    <div class="drug-head"><h2>${esc(d.n)}</h2>${d.b ? `<span class="brands">${esc(d.b)}</span>` : ""}</div>
    <div class="badges">${badges}</div>
    <div class="plain"><h3>What the data says</h3><ul>${notes.map((n) => `<li>${n}</li>`).join("")}</ul></div>
    <div class="tiles">${tiles}</div>
    ${d.products.length ? `<div class="card"><h2>Pharmacy cost by product</h2><p class="sub">Average price retail pharmacies pay per unit (NADAC), latest weekly file. Not what you pay at the counter. "30 units" is a rough cost for 30 tablets or capsules.</p>
      <div class="tablewrap"><table><thead><tr><th>Product</th><th class="num">Per unit</th><th class="num">30 units</th><th class="num">1 year</th><th>Trend</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
      ${d.more_products ? `<p class="sub">…and ${d.more_products} more products.</p>` : ""}</div>` : ""}
    <div class="grid2">
      ${d.medicare.length ? `<div class="card"><h2>Medicare Part D spending by year</h2><p class="sub">Gross spending before rebates, all versions combined.</p><div id="drug-medicare"></div></div>` : ""}
      ${st ? `<div class="card"><h2>New Jersey &amp; New York</h2><p class="sub">Rank among all drugs by Medicare Part D cost in the state, newest year.</p><table><thead><tr><th>State</th><th class="num">Rank</th><th class="num">Cost</th><th class="num">Per person</th></tr></thead><tbody>${st}</tbody></table></div>` : ""}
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
