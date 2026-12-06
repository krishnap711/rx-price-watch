import "@fontsource-variable/fraunces/full.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./style.css";
import * as Plot from "@observablehq/plot";
import { setupLookup } from "./lookup.js";
import { heroLines, spendingStory, countUp, reveal, progress, animateSplit } from "./motion.js";

const BASE = "./data/";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const narrow = (W) => W < 560;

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
  // exact dollars and cents for prices set by law ($231, $237.25)
  exact: (x) => (x == null || !isFinite(x) ? "–" : "$" + x.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: 2 })),
  pct: (x, sign = false, d = 0) => {
    if (x == null || !isFinite(x)) return "–";
    const r = Number(x.toFixed(d)) || 0;   // a change that rounds to zero shows as 0%, never -0%
    return `${sign && r > 0 ? "+" : ""}${r.toFixed(d)}%`;
  },
  x: (r) => (r == null ? "–" : r >= 10 ? `${Math.round(r)}× the price` : `${r.toFixed(1)}× the price`),
  date: (s, o = { month: "short", day: "numeric", year: "numeric" }) => (s ? new Date(`${String(s).slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", o) : "–"),
};
const plotStyle = () => ({ background: "transparent", color: css("--ink-2"), fontFamily: "IBM Plex Mono, monospace", fontSize: "11.5px", overflow: "visible" });
const tile = (k, v, n = "", cls = "") => `<div class="tile ${cls}"><div class="k">${k}</div><div class="v">${v}</div><div class="n">${n}</div></div>`;
const stat = (id, big, small) => { $(id).innerHTML = `<b>${big}</b><span>${small}</span>`; };
const legend = (items) => `<div class="legend">${items.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join("")}</div>`;
function table(el, cols, rows, onClick) {
  // a row opens a medicine only when that medicine is in the directory
  const can = (r) => onClick && (!r.generic_key || !lookup || lookup.has(r.generic_key));
  el.innerHTML = `<table><thead><tr>${cols.map((c) => `<th class="${c.num ? "num" : ""} ${c.hideSm ? "hide-sm" : ""}">${c.label}</th>`).join("")}</tr></thead><tbody>${rows
    .map((r, i) => `<tr class="${can(r) ? "click" : ""}" data-i="${i}" ${can(r) ? 'tabindex="0"' : ""}>${cols.map((c) => `<td class="${c.num ? "num" : ""} ${c.hideSm ? "hide-sm" : ""} ${c.cls ? c.cls(r) : ""}">${c.html ? c.html(r) : esc(c.fmt ? c.fmt(r[c.key]) : r[c.key])}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
  if (onClick) el.querySelectorAll("tr.click").forEach((tr) => {
    const go = () => onClick(rows[+tr.dataset.i]);
    tr.addEventListener("click", go);
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  });
}
const load = (n) => fetch(`${BASE}${n}.json`).then((r) => { if (!r.ok) throw new Error(`${n}.json: ${r.status}`); return r.json(); });
const run = (fn) => { try { fn(); } catch (e) { console.error(e); } };

// charts are redrawn when the available width changes (rotation, resizing)
const charts = [];
const chart = (fn) => { charts.push(fn); run(fn); };
let lastW = window.innerWidth;
window.addEventListener("resize", () => {
  clearTimeout(chart.t);
  chart.t = setTimeout(() => { if (Math.abs(window.innerWidth - lastW) > 30) { lastW = window.innerWidth; charts.forEach(run); } }, 200);
});
// a dot plot with long row names: names on the axis when there's room, above each row when narrow
function rowLabels(rows, key, W) {
  return narrow(W) ? [Plot.text(rows, { y: key, text: key, frameAnchor: "left", dy: -15, textAnchor: "start", fill: css("--ink"), fontSize: 11.5 })] : [];
}

let lookup;
const openDrug = (key) => key && lookup?.open(key);

// ------------------------------------------------------------------ hero + Rx label
function hero(ov, idx, sp, pr, sh, hl) {
  if (ov.is_sample_data) $("sample-banner").hidden = false;
  $("lede").innerHTML = `Search <b>${f.n(idx.length)}</b> medicines to see what pharmacies pay this week, whether one is in shortage,
    what Medicare spends on it, and whether a cheaper generic or a new negotiated price exists.`;
  const popular = idx.filter((d) => d.sp).slice(0, 6);
  const shortage = idx.find((d) => d.sh === "Current" && !popular.includes(d));
  $("chips").innerHTML = [...popular, shortage].filter(Boolean)
    .map((d) => `<button type="button" data-k="${esc(d.k)}">${esc((d.b || d.n).split("; ")[0])}</button>`).join("");
  $("chips").addEventListener("click", (e) => openDrug(e.target.closest("button")?.dataset.k));
  $("rx-date").textContent = `Pharmacy prices as of ${f.date(ov.nadac_as_of)}`;
  const lines = [
    ["Products priced", f.n(ov.nadac_products_now)],
    ["Medicines in shortage", f.n(sh.count_current), sh.count_current ? "hot" : ""],
    [`Price spikes ≥${pr.spike_pct}%, 13 wks`, f.n(pr.spike_count), pr.spike_count ? "hot" : ""],
    ["Median price change, 1 yr", f.pct(pr.median_change_52w, true, 1)],
    [`Medicare Part D, ${ov.medicare_to}`, f.money(ov.medicare_spending_latest, true)],
    ["GLP-1 share of that", f.pct(sp.glp1_share_last, false, 1)],
  ];
  $("rx-lines").innerHTML = lines.map(([k, v, c = ""]) => `<div><dt>${k}</dt><dd class="${c}">${v}</dd></div>`).join("");
  if (hl?.lines?.length) $("rx-cap").textContent = `${f.n(hl.lines.length)} real price paths · ${hl.months[0]} → ${hl.months[hl.months.length - 1]}`;
  $("hero-note").textContent = `Refreshed twice a day · Medicare ${ov.medicare_from}–${ov.medicare_to} · FDA list updated ${f.date(ov.shortages_updated)}`;
  $("side-fresh").textContent = `Data as of ${f.date(ov.nadac_as_of)}`;
  $("browse-link").innerHTML = `<span aria-hidden="true">A–Z</span> Not sure how it's spelled? Browse all ${f.n(idx.length)} medicines`;
  $("browse-link").addEventListener("click", () => lookup?.browse());
}

// ------------------------------------------------------------------ 01 spending
function spending(sp) {
  const last = sp.by_year[sp.by_year.length - 1], first = sp.by_year[0];
  $("spending-title").textContent = `Medicare's ${f.money(last.spending)} prescription drug bill`;
  $("spending-lede").innerHTML = `Medicare Part D pays for prescriptions for older and disabled Americans. Scroll to see how its spending changed from ${sp.y0} to ${sp.y1}, and why.`;
  const ch = 100 * (last.spending / first.spending - 1);
  stat("spending-stat", f.pct(ch, true), `change in Part D spending, ${sp.y0}–${sp.y1}`);
  spendingStory($("spending-story"), sp, f.money);
  const steps = [["Start", first.spending, "total"], ["More prescriptions", sp.volume_effect], ["Price per unit", sp.price_effect],
    ["New drugs", sp.new_drugs_effect], ["Drugs that left", sp.gone_drugs_effect], ["End", last.spending, "total"]]
    .filter(([, v, kind]) => kind === "total" || Math.abs(v) > 0); // a step with nothing in it is left out
  let acc = 0;
  const bars = steps.map(([label, v, kind]) => {
    if (kind === "total") { acc = v; return { label, y1: 0, y2: v, v, kind }; }
    const b = { label, y1: acc, y2: acc + v, v, kind: v >= 0 ? "up" : "down" }; acc += v; return b;
  }).map((b, i) => ({ ...b, label: i === 0 ? `${sp.y0}` : i === steps.length - 1 ? `${sp.y1}` : b.label }));
  $("waterfall-sub").textContent = `From ${f.money(first.spending)} in ${sp.y0} to ${f.money(last.spending)} in ${sp.y1}. For drugs sold in both years, the change splits exactly into more units and a different price per unit.`;
  chart(() => {
    const el = $("chart-waterfall"), W = el.clientWidth || 520, c = { total: css("--s1"), up: css("--up"), down: css("--down") };
    const short = { "More prescriptions": "Volume", "Price per unit": "Price", "New drugs": "New", "Drugs that left": "Left" };
    el.replaceChildren(Plot.plot({
      width: W, height: narrow(W) ? 260 : 300, marginLeft: 48, marginBottom: 30, style: plotStyle(),
      x: { label: null, domain: bars.map((b) => b.label), tickFormat: (d) => (narrow(W) ? short[d] ?? d : d) },
      y: { label: null, grid: true, tickFormat: (v) => f.money(v, true), ticks: 5 },
      marks: [
        Plot.barY(bars, { x: "label", y1: "y1", y2: "y2", fill: (d) => c[d.kind], rx: 3, tip: true, title: (d) => `${d.label}\n${d.kind === "total" ? "" : d.v >= 0 ? "+" : ""}${f.money(d.v)}` }),
        Plot.text(bars, { x: "label", y: (d) => Math.max(d.y1, d.y2), text: (d) => (d.kind === "total" ? f.money(d.v, true) : `${d.v >= 0 ? "+" : ""}${f.money(d.v, true)}`), dy: -8, fill: css("--ink"), fontSize: narrow(W) ? 9.5 : 11 }),
        Plot.ruleY([0]),
      ],
    }));
  });
  $("drivers-sub").textContent = `The ${Math.min(10, sp.top_drivers.length)} biggest increases account for ${f.pct(sp.top10_share_of_growth)} of the total change. Tap a row for details.`;
  table($("table-drivers"), [
    { label: "Medicine", html: (r) => `<b>${esc(r.display_name)}</b><br><span style="color:var(--ink-2);font-size:12px">${esc((r.brand_names || "").split("; ").slice(0, 3).join(", "))}</span>` },
    { label: `Change`, key: "spending_change", num: true, fmt: (v) => f.money(v, true), cls: (r) => (r.spending_change > 0 ? "pos" : "neg") },
    { label: "Volume", key: "volume_effect", num: true, hideSm: true, fmt: (v) => (v == null ? "new" : f.money(v, true)) },
    { label: "Price", key: "price_effect", num: true, hideSm: true, fmt: (v) => (v == null ? "–" : f.money(v, true)) },
  ], sp.top_drivers.slice(0, 10), (r) => openDrug(r.generic_key));
}

// ------------------------------------------------------------------ 02 brand vs generic
function generics(sp, ge) {
  const gc = sp.generic_claims_share, gs = sp.generic_spending_share;
  stat("generics-stat", f.pct(gc), `of prescriptions are generics, but only ${f.pct(gs)} of spending (${sp.y1})`);
  $("split").innerHTML = `
    <div class="row"><div class="lab">Prescriptions ${sp.y1}</div><div class="bar"><div class="g" data-w="${gc}%">${gc > 18 ? `Generic ${f.pct(gc)}` : ""}</div><div class="b" data-w="${100 - gc}%">${100 - gc > 18 ? `Brand ${f.pct(100 - gc)}` : ""}</div></div></div>
    <div class="row"><div class="lab">Spending ${sp.y1}</div><div class="bar"><div class="g" data-w="${gs}%">${gs > 18 ? `Generic ${f.pct(gs)}` : ""}</div><div class="b" data-w="${100 - gs}%">${100 - gs > 18 ? `Brand ${f.pct(100 - gs)}` : ""}</div></div></div>
    <p>Generics filled <b>${f.pct(gc)}</b> of Medicare Part D prescriptions in ${sp.y1} but took only <b>${f.pct(gs)}</b> of the money.</p>`;
  animateSplit($("split"));
  const top = ge.gap_top.slice(0, 12);
  $("gap-sub").textContent = ge.gap_products
    ? `${f.n(ge.gap_products)} brand products have a generic equivalent priced in the same weekly file. Median gap: ${f.x(ge.gap_median_ratio)}. Log scale, per unit.`
    : "No brand products with a priced generic equivalent in the latest file.";
  if (top.length) chart(() => {
    const el = $("chart-gap"), W = el.clientWidth || 520, nw = narrow(W);
    const long = top.flatMap((d) => [{ ...d, who: "Brand", v: d.brand_price }, { ...d, who: "Generic", v: d.generic_price }]);
    el.replaceChildren(Plot.plot({
      width: W, height: 40 + top.length * (nw ? 44 : 26), marginLeft: nw ? 10 : Math.min(230, W * 0.45), marginTop: nw ? 22 : 10, style: plotStyle(),
      x: { type: "log", label: "pharmacy cost per unit ($, log scale)", grid: true, tickFormat: (v) => f.usd(v), ticks: nw ? 3 : 5 },
      y: { label: null, domain: top.map((d) => d.description), axis: nw ? null : "left" },
      marks: [
        ...rowLabels(top, "description", W),
        Plot.link(top, { y1: "description", y2: "description", x1: "generic_price", x2: "brand_price", stroke: css("--axis"), strokeWidth: 2 }),
        Plot.dot(long, { y: "description", x: "v", fill: (d) => (d.who === "Brand" ? css("--s2") : css("--s1")), r: 5, stroke: css("--surface"), strokeWidth: 1.5, tip: true,
          title: (d) => `${d.description}\n${d.who}: ${f.usd(d.v)} per unit\n${f.x(d.price_ratio)}` }),
      ],
    }));
    el.insertAdjacentHTML("afterbegin", legend([[css("--s1"), "Generic equivalent"], [css("--s2"), "Brand"]]));
  });
  $("savings-sub").innerHTML = ge.savings_year
    ? `In ${ge.savings_year}, Medicare spent <b>${f.money(ge.brand_spending_with_generic)}</b> on brand versions of medicines that also sell as generics. At the generics' average price per unit, the same units would have cost about <b>${f.money(ge.savings_total)}</b> less. That is a rough estimate: strengths and forms can differ, and some patients need the brand.`
    : "Not enough brand and generic pairs in the data.";
  table($("table-savings"), [
    { label: "Medicine", html: (r) => `<b>${esc(r.display_name)}</b><br><span style="color:var(--ink-2);font-size:12px">${esc((r.brand_names || "").split("; ").slice(0, 2).join(", "))}</span>` },
    { label: "Brand spend", key: "brand_spending", num: true, fmt: (v) => f.money(v, true) },
    { label: "If generic", key: "savings_if_generic", num: true, fmt: (v) => `−${f.money(v, true)}`, cls: () => "neg" },
  ], ge.savings_top.slice(0, 10), (r) => openDrug(r.generic_key));
}

// ------------------------------------------------------------------ 03 prices
function prices(pr) {
  $("prices-lede").innerHTML = `Every week Medicaid surveys what retail pharmacies pay for <b>${f.n(pr.products_priced)}</b> drug products. Latest file: <b>${f.date(pr.as_of)}</b>.`;
  stat("prices-stat", f.pct(pr.median_change_52w, true, 1), "median change in pharmacy cost per product, past 52 weeks");
  $("price-tiles").innerHTML = [
    tile("Got pricier, 1 yr", f.pct(pr.share_up_52w), "of products (≥5¢ a unit)", "up"),
    tile("Got cheaper, 1 yr", f.pct(pr.share_down_52w), "of products", "down"),
    tile(`Spikes ≥${pr.spike_pct}%`, f.n(pr.spike_count), "in the last 13 weeks", pr.spike_count ? "up" : ""),
    tile("Products priced", f.n(pr.products_priced), `as of ${f.date(pr.as_of, { month: "short", day: "numeric" })}`),
  ].join("");
  // each month's value is its last weekly price, so it is drawn at the end of that month
  const monthEnd = (m) => { const d = new Date(`${m}T12:00:00`); return new Date(d.getFullYear(), d.getMonth() + 1, 0, 12); };
  const idx = pr.index.map((d) => ({ ...d, date: monthEnd(d.month), kind: d.classification === "G" ? "Generic" : "Brand" }));
  const ch = pr.index_change;
  const c12 = pr.index_change_12m || {};
  // Changes to how CMS runs the NADAC survey, which moved generic rates on their own (Medicaid.gov)
  const notes = [
    ["2024-04-17", "CMS changed the NADAC method and surveyed more pharmacies; generic rates fell"],
    ["2024-11-20", "A large pharmacy chain joined the survey; generic rates fell again"],
    ["2024-12-18", "CMS began averaging generic rates over 3 months to calm the swings"],
  ].map(([d, t]) => ({ date: new Date(`${d}T12:00:00`), d, t })).filter((n) => n.d >= pr.index_from && n.d <= pr.as_of);
  $("index-sub").textContent = `Chained index of what pharmacies pay, ${f.date(pr.index_from, { month: "short", year: "numeric" })} = 100. Generics ${f.pct(ch.G, true, 1)}, brands ${f.pct(ch.B, true, 1)} since then${c12.G != null ? `; over the last 12 months, generics ${f.pct(c12.G, true, 1)} and brands ${f.pct(c12.B, true, 1)}` : ""}. Each month compares the same products with the month before.${notes.length ? " Numbered lines mark survey changes that moved rates by themselves." : ""}`;
  // numbers for the dashed lines; lines closer than `days` share one label ("2, 3")
  const markers = (list, days) => list.reduce((out, n, i) => {
    const last = out[out.length - 1];
    if (last && (n.date - last.date) / 864e5 < days) last.label += `, ${i + 1}`;
    else out.push({ date: n.date, label: String(i + 1) });
    return out;
  }, []);
  chart(() => {
    const el = $("chart-index"), W = el.clientWidth || 900, nw = narrow(W);
    el.replaceChildren(Plot.plot({
      width: W, height: nw ? 240 : 300, marginLeft: 40, marginRight: nw ? 10 : 90, style: plotStyle(), x: { label: null, ticks: nw ? 4 : 8 }, y: { label: null, grid: true },
      color: { domain: ["Generic", "Brand"], range: [css("--s1"), css("--s2")] },
      marks: [Plot.ruleY([100], { stroke: css("--axis") }),
        Plot.ruleX(notes, { x: "date", stroke: css("--ink-2"), strokeDasharray: "3 3", strokeOpacity: 0.6 }),
        Plot.text(markers(notes, nw ? 75 : 25), { x: "date", frameAnchor: "top", text: "label", dy: 2, dx: 9, fill: css("--ink-2"), fontSize: 11, fontWeight: 600 }),
        Plot.line(idx, { x: "date", y: "index_value", stroke: "kind", strokeWidth: 2.2 }),
        nw ? null : Plot.text(idx, Plot.selectLast({ x: "date", y: "index_value", z: "kind", text: (d) => `${d.kind} ${d.index_value.toFixed(1)}`, dx: 6, textAnchor: "start", fill: "kind", fontSize: 11 })),
        Plot.tip(idx, Plot.pointerX({ x: "date", y: "index_value", stroke: "kind", title: (d) => `${f.date(d.month, { month: "short", year: "numeric" })}\n${d.kind}: ${d.index_value.toFixed(1)}${d.products ? `\n${f.n(d.products)} products` : " (base month)"}` }))],
    }));
    el.insertAdjacentHTML("afterbegin", legend([[css("--s1"), `Generic products${nw ? ` ${f.pct(ch.G, true, 1)}` : ""}`], [css("--s2"), `Brand products${nw ? ` ${f.pct(ch.B, true, 1)}` : ""}`]]));
    if (notes.length) el.insertAdjacentHTML("beforeend", `<ol class="chart-notes">${notes.map((n) => `<li><b>${f.date(n.d, { month: "short", year: "numeric" })}</b> ${n.t}</li>`).join("")}</ol>`);
  });
  $("spikes-title").textContent = pr.spike_count ? `${f.n(pr.spike_count)} price spikes in the last 13 weeks` : "No price spikes in the last 13 weeks";
  $("spikes-sub").textContent = `Products whose pharmacy cost rose ${pr.spike_pct}% or more in 13 weeks (ignoring items under 5¢ a unit). Tap for details.`;
  const cols = (key, label) => [
    { label: "Product", html: (r) => `<b>${esc(r.description)}</b>${r.classification === "B" ? ' <span class="badge gen">brand</span>' : ""}${r.is_otc ? ' <span class="badge">OTC</span>' : ""}` },
    { label: "Now", key: "price", num: true, fmt: f.usd },
    { label, key, num: true, fmt: (v) => f.pct(v, true), cls: (r) => (r[key] > 0 ? "pos" : "neg") },
  ];
  if (pr.spikes.length) table($("table-spikes"), cols("pct_13w", "13 wks"), pr.spikes.slice(0, 12), (r) => openDrug(r.generic_key));
  else $("table-spikes").innerHTML = `<p class="sub">Nothing crossed the ${pr.spike_pct}% line this quarter. This list updates with every weekly file.</p>`;
  const moves = (k) => table($("table-moves"), cols("pct_52w", "52 wks"), (k === "up" ? pr.biggest_up_52w : pr.biggest_down_52w).slice(0, 10), (r) => openDrug(r.generic_key));
  moves("up");
  $("moves-switch").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    $("moves-switch").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); moves(b.dataset.k);
  });
}

// ------------------------------------------------------------------ 04 shortages
function shortages(sh) {
  $("shortages-title").textContent = `${f.n(sh.count_current)} medicine${sh.count_current === 1 ? "" : "s"} in short supply right now`;
  $("shortages-lede").innerHTML = `The FDA keeps a list of drugs in shortage, updated daily.${sh.count_discontinue ? ` Another <b>${f.n(sh.count_discontinue)}</b> ${sh.count_discontinue === 1 ? "medicine is" : "medicines are"} listed as being discontinued by at least one maker.` : ""}`;
  if (sh.median_weeks_current != null) stat("shortages-stat", sh.median_weeks_current >= 104 ? `${(sh.median_weeks_current / 52).toFixed(1)} yrs` : `${f.n(sh.median_weeks_current)} wks`, "how long the typical current shortage has lasted");
  $("current-sub").textContent = "Swipe or scroll sideways; tap one for its prices.";
  $("list-shortages").innerHTML = [...sh.current].sort((a, b) => (a.first_posted < b.first_posted ? 1 : -1)).map((s) =>
    `<button type="button" class="item" data-k="${esc(s.generic_key)}"><span class="since">Since ${f.date(s.first_posted)}</span><b>${esc(s.display_name || s.generic_key)}</b><span>${esc(s.dosage_forms || "")}${s.reasons ? ` · ${esc(s.reasons.split("; ")[0])}` : ""}</span></button>`).join("");
  $("list-shortages").addEventListener("click", (e) => openDrug(e.target.closest(".item")?.dataset.k));
  const es = sh.event_study, ev = sh.events || [];
  if (es.median_excess_pct != null) {
    const clear = es.ci[0] > 0 || es.ci[1] < 0;
    $("event-sub").innerHTML = `For ${es.events} shortages, the change in generic pharmacy prices from ${sh.event_window_weeks} weeks before posting to ${sh.event_window_weeks} weeks after, compared with all other generics over the same weeks. Median <b>${f.pct(es.median_excess_pct, true, 1)}</b> (95% interval ${f.pct(es.ci[0], true, 1)} to ${f.pct(es.ci[1], true, 1)})${clear ? "." : ", so no clear effect overall."}`;
    chart(() => {
      const el = $("chart-event"), W = el.clientWidth || 520;
      // axis spans the middle 90% of shortages (and the interval); the few beyond sit at the edge
      const vals = ev.map((d) => d.excess_pct).sort((a, b) => a - b);
      const q = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))];
      const lo = Math.min(q(0.05), es.ci[0], 0), hi = Math.max(q(0.95), es.ci[1], 0), pad = 0.08 * (hi - lo || 1);
      const clamp = (v) => Math.max(lo - pad, Math.min(hi + pad, v));
      const edge = vals.filter((v) => v < lo - pad || v > hi + pad).length;
      el.replaceChildren(Plot.plot({
        width: W, height: 240, marginLeft: 20, marginRight: 20, style: plotStyle(), x: { label: narrow(W) ? "vs other generics (%) →" : `price change vs other generics (%)${edge ? ` · ${edge} outlier${edge === 1 ? "" : "s"} pinned to the edge` : ""} →`, grid: true, ticks: narrow(W) ? 4 : 8, domain: [lo - pad, hi + pad] }, y: { axis: null, domain: [-1, 1] },
        marks: [
          Plot.rectX([es], { x1: (d) => clamp(d.ci[0]), x2: (d) => clamp(d.ci[1]), y1: -0.9, y2: 0.9, fill: css("--s1"), fillOpacity: 0.12 }),
          Plot.ruleX([0], { stroke: css("--axis") }),
          Plot.dot(ev, Plot.dodgeY({ x: (d) => clamp(d.excess_pct), r: 4, fill: (d) => (d.excess_pct > 0 ? css("--up") : css("--down")), fillOpacity: 0.85, anchor: "middle", tip: true,
            title: (d) => `${d.display_name ?? d.generic_key}\nposted ${f.date(d.posted)}\n${f.pct(d.excess_pct, true, 1)} vs other generics` })),
          Plot.ruleX([es.median_excess_pct], { stroke: css("--ink"), strokeWidth: 2, strokeDasharray: "4 3" }),
        ],
      }));
      if (narrow(W) && edge) el.insertAdjacentHTML("beforeend", `<p class="sub">${edge} outlier${edge === 1 ? "" : "s"} pinned to the edge.</p>`);
    });
  } else {
    $("event-sub").textContent = `Not enough shortages with ${sh.event_window_weeks} weeks of pharmacy prices on both sides yet (${es.events} so far). This fills in as the price history grows.`;
  }
}

// ------------------------------------------------------------------ 05 negotiated
function negotiated(ng) {
  const priced = ng.drugs.filter((d) => d.first_price != null);
  const years = Object.keys(ng.by_year).filter((y) => ng.by_year[y].drugs).sort();
  if (!years.length) { $("negotiated").hidden = true; return; }
  const day = (d) => f.date(d, { month: "short", day: "numeric", year: "numeric" });
  $("negotiated-lede").innerHTML = years.map((y) => { const b = ng.by_year[y];
    return `From <b>${y}</b>: <b>${b.drugs}</b> drug${b.drugs === 1 ? "" : "s"}${b.part_b ? ` (${b.part_b} also given in doctors' offices under Part B)` : ""}${b.gross_cost ? ` that cost Medicare <b>${f.money(b.gross_cost)}</b> in ${b.cost_year}` : ""}${b.median_discount != null ? `, a median <b>${f.pct(b.median_discount)}</b> below list price` : ""}.`; }).join(" ");
  const disc = priced.map((d) => d.discount_pct).filter((v) => v != null).sort((a, b) => a - b);
  if (disc.length) stat("negotiated-stat", `−${f.pct(disc[Math.floor((disc.length - 1) / 2)])}`, `median discount off list price across ${disc.length} drugs`);
  $("neg-switch").innerHTML = years.map((y, i) => `<button type="button" data-y="${y}" class="${i === 0 ? "on" : ""}">Prices from ${y}</button>`).join("");
  let current = years[0];
  const show = () => {
    const rows = priced.filter((d) => String(d.price_year) === current).sort((a, b) => (b.list_price_30day ?? b.first_price) - (a.list_price_30day ?? a.first_price));
    const listYear = rows.find((r) => r.list_price_year)?.list_price_year;
    $("neg-sub").textContent = `Source: CMS. 30-day supply. Negotiated price when it starts on ${day(ng.by_year[current].starts_on)}${listYear ? `; list price is the ${listYear} list price` : ""}. Log scale. Tap a drug for details.`;
    const el = $("chart-negotiated"), W = el.clientWidth || 900, nw = narrow(W);
    const long = rows.flatMap((d) => [d.list_price_30day ? { ...d, who: "List price", v: d.list_price_30day } : null, { ...d, who: "Negotiated", v: d.first_price }].filter(Boolean));
    const lo = Math.min(...rows.map((r) => r.first_price)), hi = Math.max(...rows.map((r) => r.list_price_30day ?? r.first_price));
    const note = (d) => [d.discount_pct != null ? `−${d.discount_pct}%` : "", d.ends_on && !nw ? `ends ${f.date(d.ends_on, { month: "short", year: "numeric" })}` : ""].filter(Boolean).join(" · ");
    el.replaceChildren(Plot.plot({
      width: W, height: 40 + rows.length * (nw ? 44 : 28), marginLeft: nw ? 10 : Math.min(220, W * 0.36), marginRight: nw ? 60 : 130, marginTop: nw ? 22 : 10, style: plotStyle(),
      x: { type: "log", label: null, grid: true, tickFormat: (v) => f.usd(v),
        ticks: [10, 30, 100, 300, 1000, 3000, 10000, 30000].filter((t) => t >= lo / 1.5 && t <= hi * 1.5 && (!nw || [10, 100, 1000, 10000].includes(t))) },
      y: { label: null, domain: rows.map((d) => d.display_name), axis: nw ? null : "left" },
      marks: [
        ...rowLabels(rows, "display_name", W),
        Plot.link(rows.filter((d) => d.list_price_30day), { y1: "display_name", y2: "display_name", x1: "first_price", x2: "list_price_30day", stroke: css("--axis"), strokeWidth: 2 }),
        Plot.dot(long, { y: "display_name", x: "v", r: 5.5, fill: (d) => (d.who === "List price" ? css("--s3") : css("--s1")), stroke: css("--surface"), strokeWidth: 1.5, tip: true,
          title: (d) => `${d.display_name}${d.conditions ? ` (${d.conditions})` : ""}\n${d.who}: ${f.usd(d.v)}${d.discount_pct != null ? `\n${d.discount_pct}% lower` : ""}${d.ends_on ? `\nNegotiated price ends ${day(d.ends_on)} (${d.end_reason})` : ""}` }),
        Plot.text(rows, { y: "display_name", x: (d) => d.list_price_30day ?? d.first_price, text: note, dx: 10, textAnchor: "start", fill: css("--ink-2"), fontSize: 11 }),
      ],
    }));
    el.insertAdjacentHTML("afterbegin", legend([[css("--s3"), "List price"], [css("--s1"), "Negotiated price"]]));
    el.querySelectorAll("circle, text").forEach((t) => {
      const r = rows.find((x) => x.display_name === t.textContent);
      if (r) { t.style.cursor = "pointer"; t.addEventListener("click", () => openDrug(r.medicare_key)); }
    });
  };
  chart(show);
  $("neg-switch").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    $("neg-switch").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); current = b.dataset.y; show();
  });

  // changes CMS has made since announcing the prices, all read from CMS's data file
  const items = [];
  const raised = priced.filter((d) => d.latest_price && d.first_price && d.latest_price > d.first_price + 0.005 && !d.ends_on);
  if (raised.length) {
    const top = raised.sort((a, b) => b.latest_price / b.first_price - a.latest_price / a.first_price)[0];
    items.push(`<b>Inflation adjustments.</b> ${raised.length} negotiated price${raised.length === 1 ? " rises" : "s rise"} each January with inflation, for example ${esc(top.display_name)}: ${f.exact(top.first_price)} when it starts, ${f.exact(top.latest_price)} from ${day(top.latest_price_from)}.`);
  }
  // drugs leaving the program, grouped by the day their negotiated price stops
  const leaving = {};
  for (const d of priced.filter((x) => x.end_reason === "left the program")) (leaving[d.ends_on] ??= []).push(d);
  const ends = Object.keys(leaving).sort();
  if (ends.length) items.push(`<b>Leaving the program</b>, usually because a generic or biosimilar arrives: ${ends.map((e) =>
    `${leaving[e].map((d) => esc(d.display_name.replace(/; /g, " / "))).join(", ")} (negotiated price ${e < (ng.built_on || "") ? "ended" : "ends"} ${day(e)})`).join("; ")}.`);
  for (const d of priced.filter((x) => x.end_reason === "renegotiated")) {
    const next = priced.find((x) => x.medicare_key === d.medicare_key && x.price_year > d.price_year);
    items.push(`<b>${esc(d.display_name)}</b> was renegotiated: ${f.exact(d.first_price)} until ${day(d.ends_on)}${next ? `, then ${f.exact(next.first_price)} from ${day(next.starts_on)}` : ""}.`);
  }
  const none = ng.drugs.filter((x) => x.status === "not negotiated");
  if (none.length) items.push(`<b>Selected but no price set:</b> ${none.map((d) => `${esc(d.display_name.replace(/; /g, " / "))} (${d.price_year})`).join(", ")}. ${none.length === 1 ? "It" : "They"} left the program before negotiation ended.`);
  if (items.length) {
    $("neg-changes-card").hidden = false;
    $("neg-changes-sub").textContent = `From CMS's negotiated-price data file${ng.cms_as_of ? `, last updated ${day(ng.cms_as_of)}` : ""}. Checked twice a day.`;
    $("neg-changes").innerHTML = items.map((t) => `<li>${t}</li>`).join("");
  }
}

// ------------------------------------------------------------------ 06 states
function states(st) {
  const nj = st.geos["New Jersey"], ny = st.geos["New York"], us = st.geos["United States"];
  if (!nj && !ny) { $("states").hidden = true; return; }
  $("states-lede").innerHTML = `Medicare Part D drug costs by state, ${st.year} (the newest year CMS has published for states).`;
  if (nj && ny) stat("states-stat", f.money(nj.total_cost + ny.total_cost, true), `Medicare Part D drug costs in NJ and NY combined, ${st.year}`);
  $("state-tiles").innerHTML = [
    nj && tile("New Jersey", f.money(nj.total_cost, true), `GLP-1 share ${f.pct(nj.glp1_share, false, 1)}`),
    ny && tile("New York", f.money(ny.total_cost, true), `GLP-1 share ${f.pct(ny.glp1_share, false, 1)}`),
    us && tile("United States", f.money(us.total_cost, true), `GLP-1 share ${f.pct(us.glp1_share, false, 1)}`),
  ].filter(Boolean).join("");
  const geos = [["New Jersey", nj], ["New York", ny]].filter(([, g]) => g);
  $("state-charts").innerHTML = geos.map(([name], i) => `<div class="card"><h3>${name}: top 10 drugs by cost</h3><p class="sub">Tap a bar for details.</p><div id="state-${i}"></div></div>`).join("");
  geos.forEach(([, g], i) => chart(() => {
    const el = $(`state-${i}`), W = el.clientWidth || 520, nw = narrow(W), top = g.top.slice(0, 10);
    el.replaceChildren(Plot.plot({
      width: W, height: nw ? 40 + top.length * 44 : 330, marginLeft: nw ? 10 : Math.min(190, W * 0.38), marginRight: 54, marginTop: nw ? 22 : 10, style: plotStyle(),
      x: { label: null, grid: true, tickFormat: (v) => f.money(v, true), ticks: nw ? 3 : 5 }, y: { label: null, domain: top.map((d) => d.display_name), axis: nw ? null : "left" },
      marks: [
        ...rowLabels(top, "display_name", W),
        Plot.barX(top, { y: "display_name", x: "drug_cost", fill: css("--s1"), rx: 3, insetTop: nw ? 16 : 3, insetBottom: nw ? 4 : 3, tip: true,
          title: (d) => `${d.display_name}\n${d.brand_names || ""}\n${f.money(d.drug_cost)} · ${f.n(d.beneficiaries)} people\n${f.usd(d.cost_per_beneficiary)} per person` }),
        Plot.text(top, { y: "display_name", x: "drug_cost", text: (d) => f.money(d.drug_cost, true), dx: 6, dy: nw ? 6 : 0, textAnchor: "start", fill: css("--ink-2"), fontSize: 11 }), Plot.ruleX([0])],
    }));
    el.querySelectorAll("rect").forEach((r, j) => { r.style.cursor = "pointer"; r.addEventListener("click", () => openDrug(top[j]?.generic_key)); });
  }));
}

// ------------------------------------------------------------------ 07 method
function method(ov, q) {
  table($("sources"), [
    { label: "Source", key: "s" }, { label: "Covers", key: "c", hideSm: true }, { label: "Updates", key: "u" }, { label: "Latest here", key: "l" },
  ], [
    { s: "Medicaid NADAC", c: "What pharmacies pay per unit", u: "weekly", l: f.date(ov.nadac_as_of) },
    { s: "openFDA drug shortages", c: "Current and resolved shortages", u: "daily", l: f.date(ov.shortages_updated) },
    { s: "CMS Part D spending by drug", c: `National spending, ${ov.medicare_to - ov.medicare_from + 1} years`, u: "yearly", l: `${ov.medicare_from}–${ov.medicare_to}` },
    { s: "CMS Part D by geography", c: "Spending by state", u: "yearly", l: String(ov.state_year) },
    { s: "CMS negotiated prices", c: "Maximum fair prices", u: "as CMS updates", l: `${f.n(ov.negotiated_drugs)} drugs` },
  ]);
  table($("table-quality"), [{ label: "Source", key: "source" }, { label: "Outcome", key: "outcome" }, { label: "Rows", key: "n", num: true, fmt: f.n }], q);
  $("foot").innerHTML = `Built by <a href="https://www.linkedin.com/in/krishnapatel711/" target="_blank" rel="noopener">Krishna Patel</a> · Data: CMS, Medicaid.gov, openFDA (public domain) · Site rebuilt ${f.date(ov.built_at)} · Not affiliated with any government agency. Not medical advice.`;
}

// ------------------------------------------------------------------ table of contents: active chapter, per-chapter progress, phone menu
function toc() {
  const links = [...document.querySelectorAll("#toc ol a")];
  const secs = links.map((a) => document.querySelector(a.getAttribute("href")));
  let ticking = false;
  const update = () => {
    const mid = window.innerHeight * 0.4;
    secs.forEach((s, i) => {
      if (!s) return;
      const r = s.getBoundingClientRect();
      const p = Math.max(0, Math.min(1, (mid - r.top) / Math.max(1, r.height)));
      links[i].style.setProperty("--p", p.toFixed(3));
      links[i].classList.toggle("active", r.top <= mid && r.bottom > mid);
    });
    ticking = false;
  };
  window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
  const btn = $("menu-btn"), nav = $("toc");
  const setOpen = (o) => { nav.classList.toggle("open", o); btn.setAttribute("aria-expanded", String(o)); document.body.classList.toggle("locked", o); btn.textContent = o ? "Close" : "Contents"; };
  btn.addEventListener("click", () => setOpen(!nav.classList.contains("open")));
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) setOpen(false); });
  nav.querySelector(".toc-search").addEventListener("click", () => setTimeout(() => $("q").focus({ preventScroll: true }), 400));
}

// ------------------------------------------------------------------ boot
const names = ["overview", "findings", "spending", "generics", "prices", "shortages", "negotiated", "states", "quality", "hero_lines", "drugs/index"];
Promise.all(names.map(load)).then(([ov, fi, sp, ge, pr, sh, ng, st, q, hl, idx]) => {
  run(() => hero(ov, idx, sp, pr, sh, hl));
  run(() => { lookup = setupLookup({ index: idx, base: BASE, fmt: f, onOpen: (el) => countUp(el) }); });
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
  run(() => toc());
}).catch((e) => {
  document.getElementById("app").insertAdjacentHTML("afterbegin", `<div class="banner">Could not load data: ${esc(e.message)}</div>`);
  console.error(e);
});
