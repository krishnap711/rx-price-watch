// Motion: the animated price-path background, the scroll-driven spending story, counters,
// reveal-on-scroll and the progress bar. Decoration only; with prefers-reduced-motion
// everything settles into a still frame.
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

// ------------------------------------------------------------------ hero: real price paths
// Each line is one pharmacy product's price over the period, divided by its first price.
// Lines that end higher are drawn warm, lower ones teal. A sweep draws them in, then single
// lines light up one after another.
export function heroLines(canvas, data) {
  const lines = data?.lines || [];
  if (!lines.length) return;
  const ctx = canvas.getContext("2d");
  const n = lines[0].length;
  let W = 0, H = 0, paths = [];
  const color = (end, a) => (end > 1.02 ? `rgba(255,128,104,${a})` : end < 0.98 ? `rgba(94,224,201,${a})` : `rgba(200,220,215,${a})`);

  function layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const x0 = 6, x1 = W - 6, mid = H * 0.5, span = H * 0.42 / Math.log(3);
    paths = lines.map((l) => ({
      end: l[l.length - 1],
      pts: l.map((v, i) => [x0 + (i / (n - 1)) * (x1 - x0), mid - Math.max(-1.6, Math.min(1.6, Math.log(v))) * span]),
    }));
  }
  function drawAll(upTo, alpha) {
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 1;
    for (const p of paths) {
      ctx.strokeStyle = color(p.end, alpha);
      ctx.beginPath();
      const last = Math.max(0, Math.min(n - 1, Math.floor(upTo)));
      p.pts.slice(0, last + 1).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (last < n - 1) {
        const f = upTo - last, [ax, ay] = p.pts[last], [bx, by] = p.pts[last + 1];
        ctx.lineTo(ax + (bx - ax) * f, ay + (by - ay) * f);
      }
      ctx.stroke();
    }
  }
  function highlight(p, t) {
    ctx.save();
    ctx.lineWidth = 2; ctx.shadowBlur = 12; ctx.shadowColor = color(p.end, 0.9);
    ctx.strokeStyle = color(p.end, 0.85 * Math.sin(Math.PI * t));
    ctx.beginPath(); p.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    ctx.restore();
  }
  layout();
  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { layout(); drawAll(n, 0.16); }, 150); });
  if (reduced()) { drawAll(n, 0.16); return; }

  let start = performance.now(), running = true, current = null, hStart = 0;
  const SWEEP = 3200;
  function frame(now) {
    if (!running) return;
    const t = Math.max(0, Math.min(1, (now - start) / SWEEP));
    drawAll((1 - (1 - t) ** 3) * (n - 1), 0.16);
    if (t >= 1) {
      if (!current || now - hStart > 2200) { current = paths[Math.floor(Math.random() * paths.length)]; hStart = now; }
      highlight(current, (now - hStart) / 2200);
    }
    requestAnimationFrame(frame);
  }
  new IntersectionObserver(([e]) => {
    const was = running; running = e.isIntersecting;
    if (running && !was) requestAnimationFrame(frame);
  }).observe(canvas);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ spending story (scroll)
export function spendingStory(root, sp, money) {
  const years = sp.by_year;
  if (!years.length) return;
  const last = years[years.length - 1], first = years[0];
  const pct = (a, b) => (b ? Math.round(100 * (a / b - 1)) : 0);
  const part = (v, up, down) => (v >= 0 ? `<b>${money(v)}</b> came from ${up}` : `${down} took off <b>${money(-v)}</b>`);
  const steps = [
    { upTo: 0, glp: false, title: `${first.year}`, body: `Medicare Part D drug plans spent <b>${money(first.spending)}</b> on prescriptions, before manufacturer rebates.` },
    { upTo: years.length - 1, glp: false, title: `${last.year}`, body: `By ${last.year} the bill reached <b>${money(last.spending)}</b>, ${pct(last.spending, first.spending) >= 0 ? "up" : "down"} <b>${Math.abs(pct(last.spending, first.spending))}%</b> in ${last.year - first.year} years.` },
    { upTo: years.length - 1, glp: true, title: "The GLP-1 effect", body: `Ozempic, Mounjaro and other GLP-1 drugs went from <b>${sp.glp1_share_first.toFixed(1)}%</b> of spending to <b>${sp.glp1_share_last.toFixed(1)}%</b>, accounting for <b>${Math.round(sp.glp1_share_of_growth)}%</b> of all the growth.` },
    { upTo: years.length - 1, glp: false, title: "Price or volume?", body: `Of the <b>${money(sp.total_change)}</b> change, ${part(sp.volume_effect, "more prescriptions", "fewer prescriptions")}, ${part(sp.price_effect, "higher prices per unit", "lower prices per unit")}, and ${part(sp.new_drugs_effect, "drugs new to the list", "drugs new to the list")}.` },
  ];
  root.innerHTML = `
    <div><div class="story-chart card">
      <div class="big-year" id="sp-year">${first.year}</div>
      <div class="legend"><span><i style="background:var(--s1)"></i>All other drugs</span><span><i style="background:var(--s3)"></i>GLP-1 drugs</span></div>
      <svg id="sp-svg" role="img" aria-label="Medicare Part D spending by year"></svg>
    </div></div>
    <div>${steps.map((s, i) => `<div class="story-step" data-i="${i}"><div class="card"><h4>${s.title}</h4><p>${s.body}</p></div></div>`).join("")}</div>`;
  const svg = root.querySelector("#sp-svg");
  const draw = (st) => {
    const W = svg.clientWidth || 560, H = W < 480 ? 190 : 320, m = { l: W < 480 ? 44 : 56, r: 6, t: 12, b: 24 };
    const max = Math.max(...years.map((y) => y.spending)) * 1.08, bw = (W - m.l - m.r) / years.length;
    const Y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
    const ticks = [0, 0.5, 1].map((f) => max * f / 1.08);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("height", H);
    svg.innerHTML = ticks.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grid)"/>
        <text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--ink-2)" font-family="var(--mono)">${money(v, true)}</text>`).join("") +
      years.map((y, i) => {
        const x = m.l + i * bw + bw * 0.18, w = bw * 0.64, on = i <= st.upTo, g = y.glp1_spending || 0;
        const hTot = on ? (y.spending / max) * (H - m.t - m.b) : 0, hG = on ? (g / max) * (H - m.t - m.b) : 0;
        return `<rect x="${x}" width="${w}" y="${H - m.b - hTot}" height="${Math.max(0, hTot - hG - (hG ? 2 : 0))}" rx="4" fill="var(--s1)" opacity="${st.glp ? 0.35 : 1}" style="transition:all .7s"/>
          <rect x="${x}" width="${w}" y="${H - m.b - hG}" height="${hG}" rx="4" fill="var(--s3)" style="transition:all .7s"/>
          <text x="${x + w / 2}" y="${H - 8}" text-anchor="middle" font-size="11.5" fill="var(--ink-2)" font-family="var(--mono)">${y.year}</text>`;
      }).join("");
  };
  let cur = 0;
  const go = (i) => {
    cur = i; draw(steps[i]);
    root.querySelector("#sp-year").textContent = years[steps[i].upTo].year;
    root.querySelectorAll(".story-step").forEach((el) => el.classList.toggle("on", +el.dataset.i === i));
  };
  go(0);
  let rw = window.innerWidth;
  window.addEventListener("resize", () => { if (Math.abs(window.innerWidth - rw) > 30) { rw = window.innerWidth; go(cur); } });
  const obs = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && go(+e.target.dataset.i)), { rootMargin: "-45% 0px -45% 0px" });
  root.querySelectorAll(".story-step").forEach((el) => obs.observe(el));
}

// ------------------------------------------------------------------ small effects
export function countUp(scope = document) {
  const run = (el) => {
    const m = el.textContent.trim().match(/^([^\d-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/);
    if (!m || reduced()) return;
    const [, head, numStr, tail] = m, end = parseFloat(numStr.replace(/,/g, "")), dec = (numStr.split(".")[1] || "").length;
    const fmt = (x) => x.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
    const t0 = performance.now();
    const step = (now) => { const t = Math.min(1, (now - t0) / 1300); el.textContent = head + fmt(end * (1 - (1 - t) ** 4)) + tail; if (t < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  const obs = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { run(e.target); obs.unobserve(e.target); } }), { threshold: 0.6 });
  scope.querySelectorAll(".tile .v").forEach((el) => obs.observe(el));
}

export function reveal(scope = document) {
  if (reduced()) return;
  const els = scope.querySelectorAll("main .card:not(.story-chart), main .tile, main .section-title, main .lede-s, main .step");
  els.forEach((el) => {
    if (el.classList.contains("reveal")) return;
    el.classList.add("reveal");
    const sib = [...el.parentElement.children].filter((c) => c.classList.contains("reveal"));
    el.style.transitionDelay = `${Math.min(sib.indexOf(el), 5) * 70}ms`;
  });
  const obs = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); obs.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
  els.forEach((el) => obs.observe(el));
}

export function progress() {
  const bar = document.getElementById("progress");
  let ticking = false;
  const update = () => {
    const h = document.documentElement, max = h.scrollHeight - h.clientHeight;
    bar.style.transform = `scaleX(${max > 0 ? h.scrollTop / max : 0})`; ticking = false;
  };
  window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
}

export function ticker(el, items) {
  const row = items.filter(Boolean).map((t) => `<span>${t}</span>`).join("<i>/</i>");
  el.innerHTML = `<div class="ticker-track">${row}<i>/</i>${row}<i>/</i></div>`;
}

export function animateSplit(root) {
  const run = () => root.querySelectorAll(".bar div").forEach((d) => (d.style.width = d.dataset.w));
  if (reduced()) return run();
  new IntersectionObserver(([e], o) => { if (e.isIntersecting) { run(); o.disconnect(); } }, { threshold: 0.4 }).observe(root);
}
