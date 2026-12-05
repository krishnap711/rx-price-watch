import "@fontsource-variable/fraunces/full.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./style.css";
import * as Plot from "@observablehq/plot";
import { setupLookup } from "./lookup.js";
import { heroLines, spendingStory, countUp, reveal, progress, ticker, animateSplit } from "./motion.js";

const BASE = "./data/";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

// ------------------------------------------------------------------ formatting
const f = {
  n: (x) => (x == null ? "–" : Math.round(x).toLocaleString("en-US")),
  usd: (x) => {
    if (x == null || !isFinite(x)) return "–";
    const d = x < 1 ? 3 : x < 100 ? 2 : 0;
    return "$" + x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  },
  money: (x, short = false) => {
    if (x == null || !isFinite(x)) return "–";
    const a = Math.abs(x), s = x < 0 ? "−" : "";
    if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(a >= 1e10 ? 0 : 1)}${short ? "B" : " billion"}`;
    if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(0)}${short ? "M" : " million"}`;
    if (a >= 1e3 && short) return `${s}$${(a / 1e3).toFixed(0)}K`;
    return `${s}$${Math.round(a).toLocaleString("en-US")}`;
  },
  pct: (x, sign = false, d = 0) => (x == null || !isFinite(x) ? "–" : `${sign && x > 0 ? "+" : ""}${x.toFixed(d)}%`),
  x: (r) => (r == null ? "–" : r >= 10 ? `${Math.round(r)}× the price` : `${r.toFixed(1)}× the price`),
  date: (s, o = { month: "short", day: "numeric", year: "numeric" }) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString("en-US", o) : "–"),
};
const plotStyle = () => ({ background: "transparent", color: css("--ink-2"), fontFamily: "IBM Plex Mono, monospace", fontSize: "11.5px", overflow: "visible" });
const tile = (k, v, n = "", cls = "") => `<div class="tile ${cls}"><div class="k">${k}</div><div class="v">${v}</div><div class="n">${n}</div></div>`;
const legend = (items) => `<div class="legend">${items.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join("")}</div>`;
function table(el, cols, rows, onClick) {
  el.innerHTML = `<table><thead><tr>${cols.map((c) => `<th class="${c.num ? "num" : ""}">${c.label}</th>`).join("")}</tr></thead><tbody>${rows
    .map((r, i) => `<tr class="${onClick ? "click" : ""}" data-i="${i}">${cols.map((c) => `<td class="${c.num ? "num" : ""} ${c.cls ? c.cls(r) : ""}">${c.html ? c.html(r) : esc(c.fmt ? c.fmt(r[c.key]) : r[c.key])}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
  if (onClick) el.querySelectorAll("tr.click").forEach((tr) => tr.addEventListener("click", () => onClick(rows[+tr.dataset.i])));
}
const load = (n) => fetch(`${BASE}${n}.json`).then((r) => { if (!r.ok) throw new Error(`${n}.json: ${r.status}`); return r.json(); });
const run = (fn) => { try { fn(); } catch (e) { console.error(e); } };
let lookup;
const openDrug = (key) => key && lookup?.open(key);

// ------------------------------------------------------------------ hero
function hero(ov, idx, sp, pr, sh) {
  if (ov.is_sample_data) $("sample-banner").hidden = false;
  $("lede").innerHTML = `Search <b>${f.n(idx.length)}</b> medicines. See what pharmacies pay this week, whether it's in shortage,
    what Medicare spends on it, and whether a cheaper generic or a new negotiated price exists.`;
  const popular = idx.filter((d) => d.sp).slice(0, 6);
  const shortage = idx.find((d) => d.sh === "Current" && !popular.includes(d));
  $("chips").innerHTML = [...popular, shortage].filter(Boolean)
    .map((d) => `<button type="button" data-k="${esc(d.k)}">${esc((d.b || d.n).split("; ")[0])}</button>`).join("");
  $("chips").addEventListener("click", (e) => openDrug(e.target.dataset.k));
  $("hero-note").textContent = `Pharmacy prices as of ${f.date(ov.nadac_as_of)} · Medicare ${ov.medicare_from}–${ov.medicare_to} · FDA shortages updated ${f.date(ov.shortages_updated)}`;
  ticker($("ticker"), [
    `<b>${f.n(ov.nadac_products_now)}</b> pharmacy products priced this week`,
    `<b>${f.n(sh.count_current)}</b> medicines in shortage`,
    pr.spike_count ? `<b>${f.n(pr.spike_count)}</b> price spikes ≥${pr.spike_pct}% in 13 weeks` : null,
    `Medicare Part D ${ov.medicare_to}: <b>${f.money(ov.medicare_spending_latest)}</b>`,
    `GLP-1 drugs: <b>${f.pct(sp.glp1_share_last, false, 1)}</b> of Part D spending`,
    pr.median_change_52w != null ? `median pharmacy price change, 1 yr: <b>${f.pct(pr.median_change_52w, true, 1)}</b>` : null,
  ]);
}

// ------------------------------------------------------------------ spending
function spending(sp) {
  const last = sp.by_year[sp.by_year.length - 1];
  $("spending-title").textContent = `Medicare's ${f.money(last.spending)} prescription drug bill`;
  $("spending-lede").innerHTML = `Medicare Part D covers prescriptions for about 50 million older and disabled Americans. Scroll to see how its spending changed from ${sp.y0} to ${sp.y1}, and why.`;
  spendingStory($("spending-story"), sp, f.money);
  // waterfall: start, volume, price, new drugs, gone, end
  const steps = [["Start", sp.by_year[0].spending, "total"], ["More prescriptions", sp.volume_effect], ["Price per unit", sp.price_effect],
    ["New drugs", sp.new_drugs_effect], ["Drugs that left", sp.gone_drugs_effect], ["End", last.spending, "total"]];
  let acc = 0;
  const bars = steps.map(([label, v, kind]) => {
    if (kind === "total") { acc = v; return { label, y1: 0, y2: v, v, kind }; }
    const b = { label, y1: acc, y2: acc + v, v, kind: v >= 0 ? "up" : "down" }; acc += v; return b;
  }).map((b, i) => ({ ...b, label: i === 0 ? `${sp.y0}` : i === steps.length - 1 ? `${sp.y1}` : b.label }));
  $("waterfall-sub").textContent = `From ${f.money(sp.by_year[0].spending)} in ${sp.y0} to ${f.money(last.spending)} in ${sp.y1}. For drugs sold in both years, the change splits exactly into more units and a different price per unit.`;
  const el = $("chart-waterfall"), W = el.clientWidth || 520, c = { total: css("--s1"), up: css("--up"), down: css("--down") };
  el.replaceChildren(Plot.plot({
    width: W, height: 300, marginLeft: 56, marginBottom: 40, style: plotStyle(),
    x: { label: null, domain: bars.map((b) => b.label), tickRotate: 0 }, y: { label: null, grid: true, tickFormat: (v) => f.money(v, true) },
    marks: [
      Plot.barY(bars, { x: "label", y1: "y1", y2: "y2", fill: (d) => c[d.kind], rx: 3, tip: true, title: (d) => `${d.label}\n${d.kind === "total" ? "" : d.v >= 0 ? "+" : ""}${f.money(d.v)}` }),
      Plot.text(bars, { x: "label", y: (d) => Math.max(d.y1, d.y2), text: (d) => (d.kind === "total" ? f.money(d.v, true) : `${d.v >= 0 ? "+" : ""}${f.money(d.v, true)}`), dy: -8, fill: css("--ink"), fontSize: 11 }),
      Plot.ruleY([0]),
    ],
  }));
  $("drivers-sub").textContent = `The 10 biggest increases account for ${f.pct(sp.top10_share_of_growth)} of the total change. Click a row for details.`;
  table($("table-drivers"), [
    { label: "Medicine", html: (r) => `<b>${esc(r.display_name)}</b><br><span style="color:var(--ink-2);font-size:12px">${esc((r.brand_names || "").split("; ").slice(0, 3).join(", "))}</span>` },
    { label: `Change ${sp.y0}–${sp.y1}`, key: "spending_change", num: true, fmt: (v) => f.money(v, true), cls: (r) => (r.spending_change > 0 ? "pos" : "neg") },
    { label: "From volume", key: "volume_effect", num: true, fmt: (v) => (v == null ? "new" : f.money(v, true)) },
    { label: "From price", key: "price_effect", num: true, fmt: (v) => (v == null ? "–" : f.money(v, true)) },
  ], sp.top_drivers.slice(0, 10), (r) => openDrug(r.generic_key));
}

// ------------------------------------------------------------------ brand vs generic
function generics(sp, ge) {
  const last = sp.by_year[sp.by_year.length - 1];
  const gc = sp.generic_claims_share, gs = sp.generic_spending_share;
  $("split").innerHTML = `
    <div class="row"><div class="lab">Prescriptions ${sp.y1}</div><div class="bar"><div class="g" data-w="${gc}%">Generic ${f.pct(gc)}</div><div class="b" data-w="${100 - gc}%">Brand ${f.pct(100 - gc)}</div></div></div>
    <div class="row"><div class="lab">Spending ${sp.y1}</div><div class="bar"><div class="g" data-w="${gs}%">${gs > 12 ? `Generic ${f.pct(gs)}` : ""}</div><div class="b" data-w="${100 - gs}%">Brand ${f.pct(100 - gs)}</div></div></div>
    <p class="lede-s" style="margin-top:14px">Generics filled <b>${f.pct(gc)}</b> of Medicare Part D prescriptions in ${sp.y1} but took only <b>${f.pct(gs)}</b> of the money.</p>`;
  animateSplit($("split"));
  const top = ge.gap_top.slice(0, 14);
  $("gap-sub").textContent = ge.gap_products
    ? `${f.n(ge.gap_products)} brand products have a generic equivalent priced in the same weekly file. Median gap: ${f.x(ge.gap_median_ratio)}. Log scale; per unit.`
    : "No brand products with a priced generic equivalent in the latest file.";
  if (top.length) {
    const el = $("chart-gap"), W = el.clientWidth || 520;
    const long = top.flatMap((d) => [{ ...d, who: "Brand", v: d.brand_price }, { ...d, who: "Generic", v: d.generic_price }]);
    el.replaceChildren(Plot.plot({
      width: W, height: 34 + top.length * 26, marginLeft: Math.min(230, W * 0.45), style: plotStyle(),
      x: { type: "log", label: "pharmacy cost per unit ($, log scale)", grid: true, tickFormat: (v) => f.usd(v), ticks: 5 }, y: { label: null, domain: top.map((d) => d.description) },
      marks: [
        Plot.link(top, { y1: "description", y2: "description", x1: "generic_price", x2: "brand_price", stroke: css("--axis"), strokeWidth: 2 }),
        Plot.dot(long, { y: "description", x: "v", fill: (d) => (d.who === "Brand" ? css("--s2") : css("--s1")), r: 5, stroke: css("--surface"), strokeWidth: 1.5, tip: true,
          title: (d) => `${d.description}\n${d.who}: ${f.usd(d.v)} per unit\n${f.x(d.price_ratio)}` }),
      ],
    }));
    el.insertAdjacentHTML("afterbegin", legend([[css("--s1"), "Generic equivalent"], [css("--s2"), "Brand"]]));
  }
  $("savings-sub").innerHTML = ge.savings_year
    ? `In ${ge.savings_year}, Medicare spent <b>${f.money(ge.brand_spending_with_generic)}</b> on brand versions of medicines that also sell as generics. At the generics' average price per unit, the same units would have cost about <b>${f.money(ge.savings_total)}</b> less. That is a rough estimate: strengths and forms can differ, and some patients need the brand.`
    : "Not enough brand and generic pairs in the data.";
  table($("table-savings"), [
    { label: "Medicine", html: (r) => `<b>${esc(r.display_name)}</b><br><span style="color:var(--ink-2);font-size:12px">${esc((r.brand_names || "").split("; ").slice(0, 2).join(", "))}</span>` },
    { label: "Brand spending", key: "brand_spending", num: true, fmt: (v) => f.money(v, true) },
    { label: "If generic", key: "savings_if_generic", num: true, fmt: (v) => `−${f.money(v, true)}`, cls: () => "neg" },
  ], ge.savings_top.slice(0, 10), (r) => openDrug(r.generic_key));
}

// ------------------------------------------------------------------ prices
function prices(pr) {
  $("prices-lede").innerHTML = `Every week Medicaid surveys what retail pharmacies pay for <b>${f.n(pr.products_priced)}</b> drug products. Latest file: <b>${f.date(pr.as_of)}</b>.`;
  $("price-tiles").innerHTML = [
    tile("Got pricier, 1 year", f.pct(pr.share_up_52w), "of products (≥5¢ per unit)", "up"),
    tile("Got cheaper, 1 year", f.pct(pr.share_down_52w), "of products", "down"),
    tile("Median change", f.pct(pr.median_change_52w, true, 1), "per product, past 52 weeks"),
    tile(`Spikes ≥${pr.spike_pct}%`, f.n(pr.spike_count), "in the last 13 weeks", pr.spike_count ? "up" : ""),
  ].join("");
  const idx = pr.index.map((d) => ({ ...d, date: new Date(`${d.month}T12:00:00`), kind: d.classification === "G" ? "Generic" : "Brand" }));
  const ch = pr.index_change;
  $("index-sub").textContent = `Chained index of what pharmacies pay, ${f.date(pr.index_from, { month: "short", year: "numeric" })} = 100. Generics ${f.pct(ch.G, true, 1)}, brands ${f.pct(ch.B, true, 1)} since then. Each month compares the same products with the month before.`;
  const el = $("chart-index"), W = el.clientWidth || 900;
  el.replaceChildren(Plot.plot({
    width: W, height: 300, marginLeft: 44, style: plotStyle(), x: { label: null }, y: { label: null, grid: true },
    color: { domain: ["Generic", "Brand"], range: [css("--s1"), css("--s2")] },
    marks: [Plot.ruleY([100], { stroke: css("--axis") }), Plot.line(idx, { x: "date", y: "index_value", stroke: "kind", strokeWidth: 2.2, curve: "monotone-x" }),
      Plot.text(idx, Plot.selectLast({ x: "date", y: "index_value", z: "kind", text: (d) => `${d.kind} ${d.index_value.toFixed(1)}`, dx: 6, textAnchor: "start", fill: "kind", fontSize: 11 })),
      Plot.tip(idx, Plot.pointerX({ x: "date", y: "index_value", stroke: "kind", title: (d) => `${f.date(d.month, { month: "short", year: "numeric" })}\n${d.kind}: ${d.index_value.toFixed(1)}\n${f.n(d.products)} products` }))],
  }));
  el.insertAdjacentHTML("afterbegin", legend([[css("--s1"), "Generic products"], [css("--s2"), "Brand products"]]));
  $("spikes-title").textContent = pr.spike_count ? `${f.n(pr.spike_count)} price spikes in the last 13 weeks` : "No price spikes in the last 13 weeks";
  $("spikes-sub").textContent = `Products whose pharmacy cost rose ${pr.spike_pct}% or more in 13 weeks (ignoring items under 5¢ a unit). Click for details.`;
  const cols = (key, label) => [
    { label: "Product", html: (r) => `<b>${esc(r.description)}</b>${r.classification === "B" ? ' <span class="badge gen">brand</span>' : ""}` },
    { label: "Now", key: "price", num: true, fmt: f.usd },
    { label, key, num: true, fmt: (v) => f.pct(v, true), cls: (r) => (r[key] > 0 ? "pos" : "neg") },
  ];
  if (pr.spikes.length) table($("table-spikes"), cols("pct_13w", "13 weeks"), pr.spikes.slice(0, 12), (r) => openDrug(r.generic_key));
  else $("table-spikes").innerHTML = `<p class="sub">Nothing crossed the ${pr.spike_pct}% line this quarter. This list updates with every weekly file.</p>`;
  const moves = (k) => table($("table-moves"), cols("pct_52w", "52 weeks"), (k === "up" ? pr.biggest_up_52w : pr.biggest_down_52w).slice(0, 10), (r) => openDrug(r.generic_key));
  moves("up");
  $("moves-switch").addEventListener("click", (e) => {
    if (!e.target.dataset.k) return;
    $("moves-switch").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.target)); moves(e.target.dataset.k);
  });
}

// ------------------------------------------------------------------ shortages
function shortages(sh) {
  $("shortages-title").textContent = `${f.n(sh.count_current)} medicines in short supply right now`;
  $("shortages-lede").innerHTML = `The FDA keeps a list of drugs in shortage, updated daily.${sh.median_weeks_current != null ? ` The typical current shortage has lasted <b>${f.n(sh.median_weeks_current)} weeks</b>.` : ""}${sh.count_discontinue ? ` Another <b>${f.n(sh.count_discontinue)}</b> ${sh.count_discontinue === 1 ? "is" : "are"} flagged as being discontinued.` : ""}`;
  const es = sh.event_study, ev = sh.events || [];
  if (es.median_excess_pct != null) {
    const clear = es.ci[0] > 0 || es.ci[1] < 0;
    $("event-sub").innerHTML = `For ${es.events} shortages, the change in generic pharmacy prices from ${sh.event_window_weeks} weeks before posting to ${sh.event_window_weeks} weeks after, compared with all other generics over the same weeks. Median <b>${f.pct(es.median_excess_pct, true, 1)}</b> (95% interval ${f.pct(es.ci[0], true, 1)} to ${f.pct(es.ci[1], true, 1)})${clear ? "." : ", so no clear effect overall."}`;
    const el = $("chart-event"), W = el.clientWidth || 520;
    const clamp = (v) => Math.max(-80, Math.min(300, v));
    el.replaceChildren(Plot.plot({
      width: W, height: 260, marginLeft: 40, style: plotStyle(), x: { label: "price change vs other generics (%) →", grid: true }, y: { axis: null, domain: [-1, 1] },
      marks: [
        Plot.rectX([es], { x1: (d) => clamp(d.ci[0]), x2: (d) => clamp(d.ci[1]), y1: -0.9, y2: 0.9, fill: css("--s1"), fillOpacity: 0.12 }),
        Plot.ruleX([0], { stroke: css("--axis") }),
        Plot.dot(ev, Plot.dodgeY({ x: (d) => clamp(d.excess_pct), r: 4, fill: (d) => (d.excess_pct > 0 ? css("--up") : css("--down")), fillOpacity: 0.85, anchor: "middle", tip: true,
          title: (d) => `${d.display_name ?? d.generic_key}\nposted ${f.date(d.posted)}\n${f.pct(d.excess_pct, true, 1)} vs other generics` })),
        Plot.ruleX([es.median_excess_pct], { stroke: css("--ink"), strokeWidth: 2, strokeDasharray: "4 3" }),
      ],
    }));
  } else {
    $("event-sub").textContent = `Not enough shortages with ${sh.event_window_weeks} weeks of pharmacy prices on both sides yet (${es.events} so far). This fills in as the price history grows.`;
  }
  $("current-sub").textContent = "Click a medicine for its prices and details.";
  $("list-shortages").innerHTML = sh.current.sort((a, b) => (a.first_posted < b.first_posted ? 1 : -1)).map((s) =>
    `<div class="item" data-k="${esc(s.generic_key)}"><b>${esc(s.display_name || s.generic_key)}</b><span>Since ${f.date(s.first_posted)} · ${esc(s.dosage_forms || "")}${s.reasons ? ` · ${esc(s.reasons.split("; ")[0])}` : ""}</span></div>`).join("");
  $("list-shortages").addEventListener("click", (e) => openDrug(e.target.closest(".item")?.dataset.k));
}

// ------------------------------------------------------------------ negotiated
function negotiated(ng) {
  const years = Object.keys(ng.by_year).sort();
  $("negotiated-lede").innerHTML = years.map((y) => { const b = ng.by_year[y];
    return `From <b>${y}</b>: <b>${b.drugs}</b> drugs that cost Medicare Part D <b>${f.money(b.gross_cost)}</b> in ${b.cost_year}, a median <b>${f.pct(b.median_discount)}</b> below list price.`; }).join(" ");
  $("neg-switch").innerHTML = years.map((y, i) => `<button data-y="${y}" class="${i === 0 ? "on" : ""}">Prices from ${y}</button>`).join("");
  const show = (y) => {
    const rows = ng.drugs.filter((d) => String(d.price_year) === y).sort((a, b) => b.list_price_30day - a.list_price_30day);
    $("neg-sub").textContent = `Source: CMS. List price is the ${rows[0]?.list_price_year} list price for a 30-day supply. Log scale. Click a drug for details.`;
    const el = $("chart-negotiated"), W = el.clientWidth || 900;
    const long = rows.flatMap((d) => [{ ...d, who: "List price", v: d.list_price_30day }, { ...d, who: "Negotiated", v: d.negotiated_price_30day }]);
    el.replaceChildren(Plot.plot({
      width: W, height: 40 + rows.length * 28, marginLeft: Math.min(220, W * 0.36), marginRight: 60, style: plotStyle(),
      x: { type: "log", label: "price for a 30-day supply ($, log scale)", grid: true, tickFormat: (v) => f.usd(v),
        ticks: [10, 30, 100, 300, 1000, 3000, 10000, 30000].filter((t) => t >= Math.min(...rows.map((r) => r.negotiated_price_30day)) / 1.5 && t <= Math.max(...rows.map((r) => r.list_price_30day)) * 1.5) }, y: { label: null, domain: rows.map((d) => d.drug_name) },
      marks: [
        Plot.link(rows, { y1: "drug_name", y2: "drug_name", x1: "negotiated_price_30day", x2: "list_price_30day", stroke: css("--axis"), strokeWidth: 2 }),
        Plot.dot(long, { y: "drug_name", x: "v", r: 5.5, fill: (d) => (d.who === "List price" ? css("--s3") : css("--s1")), stroke: css("--surface"), strokeWidth: 1.5, tip: true,
          title: (d) => `${d.drug_name} (${d.conditions})\n${d.who}: ${f.usd(d.v)}\n${d.discount_pct}% lower`, }),
        Plot.text(rows, { y: "drug_name", x: "list_price_30day", text: (d) => `−${d.discount_pct}%`, dx: 12, textAnchor: "start", fill: css("--ink-2"), fontSize: 11 }),
      ],
    }));
    el.insertAdjacentHTML("afterbegin", legend([[css("--s3"), "List price"], [css("--s1"), "Negotiated price"]]));
    el.querySelectorAll("[aria-label='y-axis tick label'] text, g[aria-label='y-axis tick label'] text").forEach((t) => {
      t.style.cursor = "pointer"; t.addEventListener("click", () => { const r = rows.find((x) => x.drug_name === t.textContent); openDrug(r?.medicare_key || r?.generic_key); });
    });
  };
  show(years[0]);
  $("neg-switch").addEventListener("click", (e) => {
    if (!e.target.dataset.y) return;
    $("neg-switch").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.target)); show(e.target.dataset.y);
  });
}

// ------------------------------------------------------------------ states
function states(st) {
  const nj = st.geos["New Jersey"], ny = st.geos["New York"], us = st.geos["United States"];
  if (!nj && !ny) { $("states").hidden = true; return; }
  $("states-lede").innerHTML = `Medicare Part D drug costs by state, ${st.year} (the newest year CMS has published for states).`;
  $("state-tiles").innerHTML = [
    nj && tile("New Jersey", f.money(nj.total_cost, true), `GLP-1 share ${f.pct(nj.glp1_share, false, 1)}`),
    ny && tile("New York", f.money(ny.total_cost, true), `GLP-1 share ${f.pct(ny.glp1_share, false, 1)}`),
    us && tile("United States", f.money(us.total_cost, true), `GLP-1 share ${f.pct(us.glp1_share, false, 1)}`),
  ].filter(Boolean).join("");
  const box = $("state-charts");
  box.innerHTML = [["New Jersey", nj], ["New York", ny]].filter(([, g]) => g).map(([name], i) =>
    `<div class="card"><h2>${name}: top 10 drugs by cost</h2><p class="sub">Click a bar for details.</p><div id="state-${i}"></div></div>`).join("");
  [["New Jersey", nj], ["New York", ny]].filter(([, g]) => g).forEach(([name, g], i) => {
    const el = $(`state-${i}`), W = el.clientWidth || 520, top = g.top.slice(0, 10);
    el.replaceChildren(Plot.plot({
      width: W, height: 330, marginLeft: Math.min(190, W * 0.38), marginRight: 54, style: plotStyle(),
      x: { label: null, grid: true, tickFormat: (v) => f.money(v, true) }, y: { label: null, domain: top.map((d) => d.display_name) },
      marks: [Plot.barX(top, { y: "display_name", x: "drug_cost", fill: css("--s1"), rx: 3, tip: true,
          title: (d) => `${d.display_name}\n${esc(d.brand_names || "")}\n${f.money(d.drug_cost)} · ${f.n(d.beneficiaries)} people\n${f.usd(d.cost_per_beneficiary)} per person` }),
        Plot.text(top, { y: "display_name", x: "drug_cost", text: (d) => f.money(d.drug_cost, true), dx: 6, textAnchor: "start", fill: css("--ink-2"), fontSize: 11 }), Plot.ruleX([0])],
    }));
    el.querySelectorAll("rect").forEach((r, j) => { r.style.cursor = "pointer"; r.addEventListener("click", () => openDrug(top[j]?.generic_key)); });
  });
}

// ------------------------------------------------------------------ method
function method(ov, q) {
  table($("sources"), [
    { label: "Source", key: "s" }, { label: "Covers", key: "c" }, { label: "Publisher updates", key: "u" }, { label: "Latest here", key: "l" },
  ], [
    { s: "Medicaid NADAC", c: "What pharmacies pay per unit", u: "weekly", l: f.date(ov.nadac_as_of) },
    { s: "openFDA drug shortages", c: "Current and resolved shortages", u: "daily", l: f.date(ov.shortages_updated) },
    { s: "CMS Part D spending by drug", c: "National spending, 5 years", u: "yearly", l: `${ov.medicare_from}–${ov.medicare_to}` },
    { s: "CMS Part D by geography", c: "Spending by state", u: "yearly", l: String(ov.state_year) },
    { s: "CMS negotiated prices", c: "Maximum fair prices", u: "each negotiation cycle", l: `${f.n(ov.negotiated_drugs)} drugs` },
  ]);
  table($("table-quality"), [{ label: "Source", key: "source" }, { label: "Outcome", key: "outcome" }, { label: "Rows", key: "n", num: true, fmt: f.n }], q);
  $("foot").innerHTML = `Built by <a href="https://www.linkedin.com/in/krishnapatel711/" target="_blank" rel="noopener">Krishna Patel</a> · Data: CMS, Medicaid.gov, openFDA (public domain) · Site rebuilt ${f.date(ov.built_at?.slice(0, 10))} · Not affiliated with any government agency. Not medical advice.`;
}

function navHighlight() {
  const links = [...document.querySelectorAll("#tabs a")];
  const obs = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) links.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#${e.target.id}`)); }), { rootMargin: "-40% 0px -55% 0px" });
  document.querySelectorAll("section[id]").forEach((s) => obs.observe(s));
}

// ------------------------------------------------------------------ boot
const names = ["overview", "findings", "spending", "generics", "prices", "shortages", "negotiated", "states", "quality", "hero_lines", "drugs/index"];
Promise.all(names.map(load)).then(([ov, fi, sp, ge, pr, sh, ng, st, q, hl, idx]) => {
  run(() => hero(ov, idx, sp, pr, sh));
  run(() => { lookup = setupLookup({ index: idx, base: BASE, fmt: f, onOpen: (el) => { countUp(el); } }); });
  run(() => heroLines($("hero-lines"), hl));
  run(() => spending(sp));
  run(() => generics(sp, ge));
  run(() => prices(pr));
  run(() => shortages(sh));
  run(() => negotiated(ng));
  run(() => states(st));
  run(() => method(ov, q));
  run(() => countUp());
  run(() => reveal());
  run(() => progress());
  navHighlight();
}).catch((e) => {
  document.getElementById("app").insertAdjacentHTML("afterbegin", `<div class="banner">Could not load data: ${esc(e.message)}</div>`);
  console.error(e);
});
