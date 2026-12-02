// Shared helpers: menu, saved inputs, formatting, API calls and small SVG charts.

const CT = (() => {
  const INPUTS_KEY = "cba.inputs";
  const RESULT_KEY = "cba.result";

  const EXAMPLE = {
    monthly_income: 1000, aid_refund: 800, semester_months: 4, starting_cash: 0,
    rent: 0, tuition: 0, transportation: 280.5, food: 822.5, free_spending: 100,
  };

  const CATEGORY_COLORS = {
    rent: "var(--s1)", tuition: "var(--s2)", transportation: "var(--s3)",
    food: "var(--s4)", personal: "var(--s5)", savings: "var(--s6)",
  };
  const CATEGORY_NAMES = {
    rent: "Rent", tuition: "Tuition", transportation: "Transportation",
    food: "Food", personal: "Free spending", savings: "Savings",
  };
  const STRATEGY_COLORS = { ga: "var(--s1)", rl: "var(--s2)", fixed: "var(--s3)" };

  // ---------- storage ----------
  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
  }

  // ---------- formatting ----------
  const money = (v, digits = 2) =>
    (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const money0 = (v) => money(v, 0);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const catName = (c) => CATEGORY_NAMES[c] || c.charAt(0).toUpperCase() + c.slice(1);
  const catColor = (c) => CATEGORY_COLORS[c] || "var(--s7)";

  function survivalStatus(pct) {
    if (pct >= 90) return { cls: "good", text: "Safe", color: "var(--good)" };
    if (pct >= 70) return { cls: "warn", text: "At risk", color: "var(--warn)" };
    return { cls: "critical", text: "High risk", color: "var(--critical)" };
  }

  async function api(path, body, method) {
    const res = await fetch(path, {
      method: method || (body ? "POST" : "GET"),
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error("Server error " + res.status);
    return res.json();
  }

  // ---------- menu ----------
  function initMenu() {
    const button = document.getElementById("menu-button");
    const menu = document.getElementById("menu");
    if (!button) return;
    const close = () => { menu.classList.remove("open"); button.setAttribute("aria-expanded", "false"); };
    button.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = !menu.classList.contains("open");
      menu.classList.toggle("open", open);
      button.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (e) => { if (!menu.contains(e.target)) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  }

  // ---------- tooltip ----------
  let tip;
  function showTip(evt, html) {
    if (!tip) { tip = document.createElement("div"); tip.className = "tooltip"; document.body.appendChild(tip); }
    tip.innerHTML = html;
    tip.style.display = "block";
    const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = evt.clientX + pad, y = evt.clientY - h - pad;
    if (x + w > window.innerWidth - 8) x = evt.clientX - w - pad;
    if (y < 8) y = evt.clientY + pad;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  function hideTip() { if (tip) tip.style.display = "none"; }
  const tipRow = (color, label, value) => `<div class="row"><i style="background:${color}"></i>${esc(label)}: <b style="display:inline;margin:0">${value}</b></div>`;

  // ---------- charts ----------
  const NS = "http://www.w3.org/2000/svg";
  function el(tag, attrs, parent) {
    const node = document.createElementNS(NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }
  function legend(container, series, box) {
    if (series.length < 2) return;
    const div = document.createElement("div");
    div.className = "legend";
    div.innerHTML = series.map((s) => `<span><i class="${box ? "box" : ""}" style="background:${s.dash ? `repeating-linear-gradient(90deg, ${s.color} 0 5px, transparent 5px 8px)` : s.color}"></i>${esc(s.name)}</span>`).join("");
    container.appendChild(div);
  }
  function dataTable(container, labels, series, fmt) {
    const d = document.createElement("details");
    d.className = "table-toggle";
    d.innerHTML = `<summary>Show as table</summary><table><thead><tr><th></th>${series.map((s) => `<th class="r">${esc(s.name)}</th>`).join("")}</tr></thead><tbody>${labels
      .map((l, i) => `<tr><td>${esc(l)}</td>${series.map((s) => `<td class="r">${fmt(s.values[i])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    container.appendChild(d);
  }

  // Draws on resize too.
  const registry = new Map();
  function register(container, draw) {
    registry.set(container, draw);
    draw();
  }
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => registry.forEach((draw, c) => (document.body.contains(c) ? draw() : registry.delete(c))), 150);
  });

  function frame(container, height, maxValue, fmt, opts = {}) {
    container.innerHTML = "";
    container.classList.add("chart");
    const width = Math.max(280, container.clientWidth || 600);
    const m = { top: 14, right: opts.right || 16, bottom: 28, left: 56 };
    const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, height, role: "img", "aria-label": opts.title || "chart" });
    const plotW = width - m.left - m.right, plotH = height - m.top - m.bottom;
    const max = niceMax(maxValue);
    const y = (v) => m.top + plotH - (v / max) * plotH;
    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i;
      el("line", { x1: m.left, x2: m.left + plotW, y1: y(v), y2: y(v), stroke: i === 0 ? "var(--axis)" : "var(--grid)", "stroke-width": 1 }, svg);
      const t = el("text", { x: m.left - 8, y: y(v) + 4, "text-anchor": "end" }, svg);
      t.textContent = fmt(v);
    }
    container.appendChild(svg);
    return { svg, m, plotW, plotH, y, width, height };
  }

  // Line chart. series: [{name, color, values}]
  function lineChart(container, cfg) {
    register(container, () => {
      const fmt = cfg.format || money0;
      const maxV = Math.max(1, ...cfg.series.flatMap((s) => s.values));
      const direct = cfg.series.length <= 4;
      const f = frame(container, cfg.height || 240, maxV, fmt, { right: direct ? 120 : 16, title: cfg.title });
      const n = cfg.labels.length;
      const x = (i) => f.m.left + (n === 1 ? f.plotW / 2 : (i / (n - 1)) * f.plotW);
      const step = Math.max(1, Math.ceil(n / Math.floor(f.plotW / 56)));
      cfg.labels.forEach((l, i) => {
        if (i % step && i !== n - 1) return;
        if (i === n - 1 && i % step && (n - 1) % step < step / 2) return;
        const t = el("text", { x: x(i), y: f.height - 8, "text-anchor": "middle" }, f.svg);
        t.textContent = l;
      });
      const ends = [];
      cfg.series.forEach((s) => {
        const d = s.values.map((v, i) => `${i ? "L" : "M"}${x(i)},${f.y(v)}`).join("");
        el("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": s.dash || "" }, f.svg);
        if (n <= 20) s.values.forEach((v, i) => el("circle", { cx: x(i), cy: f.y(v), r: 4, fill: s.color, stroke: "var(--surface)", "stroke-width": 2 }, f.svg));
        ends.push({ y: f.y(s.values[n - 1]), s });
      });
      if (direct) {
        ends.sort((a, b) => a.y - b.y);
        for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
        ends.forEach((e) => {
          const t = el("text", { x: x(n - 1) + 10, y: e.y + 4, class: "direct" }, f.svg);
          t.textContent = e.s.name;
        });
      }
      const cross = el("line", { y1: f.m.top, y2: f.m.top + f.plotH, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden" }, f.svg);
      const hit = el("rect", { x: f.m.left, y: f.m.top, width: f.plotW, height: f.plotH, fill: "transparent" }, f.svg);
      hit.addEventListener("mousemove", (evt) => {
        const box = f.svg.getBoundingClientRect();
        const px = ((evt.clientX - box.left) / box.width) * f.width;
        const i = Math.max(0, Math.min(n - 1, Math.round(((px - f.m.left) / f.plotW) * (n - 1))));
        cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
        showTip(evt, `<b>${esc(cfg.labels[i])}</b>` + cfg.series.map((s) => tipRow(s.color, s.name, fmt(s.values[i]))).join(""));
      });
      hit.addEventListener("mouseleave", () => { cross.setAttribute("visibility", "hidden"); hideTip(); });
      legend(container, cfg.series);
      dataTable(container, cfg.labels, cfg.series, fmt);
    });
  }

  // Grouped vertical bar chart. series: [{name, color, values}]
  function barChart(container, cfg) {
    register(container, () => {
      const fmt = cfg.format || money0;
      const maxV = Math.max(1, ...cfg.series.flatMap((s) => s.values));
      const f = frame(container, cfg.height || 220, maxV, fmt, { title: cfg.title });
      const n = cfg.labels.length, k = cfg.series.length;
      const band = f.plotW / n;
      const groupW = Math.min(band * 0.72, 28 * k + 2 * (k - 1));
      const barW = (groupW - 2 * (k - 1)) / k;
      const step = Math.max(1, Math.ceil(n / Math.floor(f.plotW / 60)));
      cfg.labels.forEach((l, i) => {
        if (i % step) return;
        const t = el("text", { x: f.m.left + band * (i + 0.5), y: f.height - 8, "text-anchor": "middle" }, f.svg);
        t.textContent = cfg.shortLabels ? cfg.shortLabels[i] : l;
      });
      cfg.labels.forEach((l, i) => {
        const gx = f.m.left + band * i + (band - groupW) / 2;
        cfg.series.forEach((s, j) => {
          const v = s.values[i] || 0;
          const bx = gx + j * (barW + 2), top = f.y(v), base = f.y(0), h = base - top;
          if (h > 0.5) {
            const r = Math.min(4, h, barW / 2);
            el("path", { d: `M${bx},${base}V${top + r}Q${bx},${top} ${bx + r},${top}H${bx + barW - r}Q${bx + barW},${top} ${bx + barW},${top + r}V${base}Z`, fill: s.color }, f.svg);
          }
        });
        const hit = el("rect", { x: f.m.left + band * i, y: f.m.top, width: band, height: f.plotH, fill: "transparent" }, f.svg);
        hit.addEventListener("mousemove", (evt) => showTip(evt, `<b>${esc(l)}</b>` + cfg.series.map((s) => tipRow(s.color, s.name, cfg.tipFormat ? cfg.tipFormat(s.values[i]) : fmt(s.values[i]))).join("")));
        hit.addEventListener("mouseleave", hideTip);
      });
      legend(container, cfg.series, true);
      dataTable(container, cfg.labels, cfg.series, cfg.tipFormat || fmt);
    });
  }

  // Horizontal split bar for a monthly budget.
  function splitBar(container, allocations) {
    const total = allocations.reduce((a, b) => a + b.amount, 0) || 1;
    container.innerHTML = `<div class="split">${allocations
      .filter((a) => a.amount > 0.004)
      .map((a) => `<div data-c="${a.category}" data-v="${a.amount}" style="flex:${a.amount} 1 0;background:${catColor(a.category)}"></div>`)
      .join("")}</div>`;
    container.querySelectorAll(".split > div").forEach((d) => {
      d.addEventListener("mousemove", (evt) => showTip(evt, `<b>${esc(catName(d.dataset.c))}</b>${money(+d.dataset.v)} a month · ${((+d.dataset.v / total) * 100).toFixed(1)}%`));
      d.addEventListener("mouseleave", hideTip);
    });
  }

  function saveInputs(v) { write(INPUTS_KEY, v); }
  function loadInputs() { return read(INPUTS_KEY); }
  function saveResult(v) { write(RESULT_KEY, v); }
  function loadResult() { return read(RESULT_KEY); }

  function budgetSummary(inputs) {
    const aid = inputs.aid_refund / inputs.semester_months;
    const fixed = ["rent", "tuition", "transportation"].filter((k) => inputs[k] > 0).map((k) => `${catName(k)} ${money(inputs[k])}`);
    return `${money(inputs.monthly_income + aid)}/month (${money(inputs.monthly_income)} wages + ${money(aid)} aid) · ${inputs.semester_months}-month semester · ` +
      `${fixed.length ? fixed.join(", ") + " · " : ""}Food ${money(inputs.food)} · Free spending up to ${money(inputs.free_spending)}`;
  }

  document.addEventListener("DOMContentLoaded", initMenu);

  return {
    EXAMPLE, STRATEGY_COLORS, money, money0, esc, catName, catColor, survivalStatus, api,
    lineChart, barChart, splitBar, showTip, hideTip, saveInputs, loadInputs, saveResult, loadResult, budgetSummary,
  };
})();
