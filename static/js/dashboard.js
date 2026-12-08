(() => {
  const { money, money0, esc, catName, catColor, survivalStatus } = CT;
  const form = document.getElementById("inputs");
  const runBtn = document.getElementById("run");
  const results = document.getElementById("results");
  const fields = [
    "monthly_income",
    "aid_refund",
    "starting_cash",
    "semester_months",
    "rent",
    "tuition",
    "transportation",
    "other_essentials",
    "food",
    "free_spending"
];
  const monthsOut = document.getElementById("months-out");

  function fill(values) {
    fields.forEach((f) => { form.elements[f].value = values[f] ?? 0; });
    monthsOut.textContent = form.elements.semester_months.value;
  }
  function collect() {
    const v = {};

    for (const f of fields) {
        const input = form.elements[f];
        const value = Number(input.value);

        // Input validation
        if (input.value.trim() === "" || 
            !Number.isFinite(value) || value < 0) {

            alert("Please enter a valid amount for " +
                  f.replaceAll("_", " "));

            input.focus();
            return null;
        }

        v[f] = value;
    }

    return v;
}

  form.elements.semester_months.addEventListener("input", (e) => { monthsOut.textContent = e.target.value; });
  document.getElementById("load-example").addEventListener("click", () => fill(CT.EXAMPLE));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inputs = collect();
    if (inputs === null) return;
    CT.saveInputs(inputs);
    runBtn.disabled = true;
    runBtn.innerHTML = '<span class="spinner"></span> Optimizing…';
    try {
      const data = await CT.api("/api/optimize", inputs);
      CT.saveResult(data);
      render(data);
    } catch (err) {
      results.innerHTML = `<div class="alert critical">Something went wrong: ${esc(err.message)}. Is the Flask server still running?</div>`;
    } finally {
      runBtn.disabled = false;
      runBtn.textContent = "Run optimizer";
    }
  });

  function statTile(label, valueHtml, sub, extra = "") {
    return `<div class="card stat"><div class="label">${label}</div><div class="value">${valueHtml}</div>${extra}<div class="sub">${sub}</div></div>`;
  }

  function cushionText(months) {
    if (months === null) return "—";
    if (months < 1) return `${months.toFixed(1)}<small>months (≈${Math.round(months * 30)} days)</small>`;
    return `${months.toFixed(1)}<small>months</small>`;
  }

  function render(d) {
    if (!d.feasible) {
      results.innerHTML = `
        <div class="alert critical"><strong>This budget can't be balanced.</strong> ${esc(d.message)}.</div>
        <div class="grid-3">
          ${statTile("User total income", `${money(d.summary.total_monthly)}<small>/month</small>`, `Wages ${money(d.summary.monthly_income)} + aid ${money(d.summary.aid_per_month)}`)}
          ${statTile("Essential costs", `${money(d.summary.essentials)}<small>/month</small>`, "Fixed bills plus your food budget")}
          ${statTile("Monthly gap", `${money(d.shortfall_per_month)}`, "How much more you need each month")}
        </div>
        <div class="section-title"><h2>Recommendations</h2></div>
        <div class="card"><ol class="recs">${d.recommendations.map((r) => `<li>${esc(r)}</li>`).join("")}</ol></div>`;
      return;
    }

    const s = d.summary, st = d.stats, ga = d.ga, rl = d.rl, fx = d.fixed;
    const status = survivalStatus(st.survival);
    const months = Array.from({ length: s.semester_months }, (_, i) => `Month ${i + 1}`);
    const recName = d.recommended === "ga" ? "genetic algorithm" : "Q-learning";
    const totalAlloc = ga.allocations.reduce((a, b) => a + b.amount, 0);

    const rlRun = rl.sample_run.months;
    const rlAvgSave = rlRun.reduce((a, m) => a + m.saved, 0) / rlRun.length;
    const rlAvgPersonal = rlRun.reduce((a, m) => a + m.personal, 0) / rlRun.length;
    const rlStatus = survivalStatus(rl.monte_carlo.survival);
    const gaStatus = survivalStatus(ga.monte_carlo.survival);

    results.innerHTML = `
      <div class="section-title" style="margin-top:0"><h2>Stats</h2><span>${s.semester_months}-month semester</span></div>
      <div class="grid-3">
        ${statTile("User total income", `${money(s.total_monthly)}<small>/month</small>`,
          `Wages ${money(s.monthly_income)} + financial aid ${money(s.aid_per_month)} · ${money0(s.semester_total)} this semester`)}
        ${statTile("Monte Carlo survival rating", `${st.survival}%`,
          `Share of 2,000 simulated semesters where every bill got paid, using the ${recName} plan`,
          `<span class="status ${status.cls}">${status.text}</span><div class="meter"><div style="width:${st.survival}%;background:${status.color}"></div></div>`)}
        ${statTile("Financial cushion time", cushionText(st.cushion_months_end),
          `How long your expected end-of-semester savings (${money0(st.median_ending)}) would cover ${money(s.essentials)}/month of essentials with no income. Today: ${st.cushion_months_now === null ? "—" : st.cushion_months_now.toFixed(1) + " months"}.`)}
      </div>

      <div class="section-title"><h2>AI optimization results</h2><span>Both methods split the ${money(s.leftover)} left each month after essentials</span></div>
      <div class="grid-2">
        <div class="card">
          <div class="card-head">
            <div><h3>Genetic algorithm</h3><p>One monthly plan, evolved over ${ga.history.length - 1} generations</p></div>
            ${d.recommended === "ga" ? '<span class="badge">Recommended</span>' : ""}
          </div>
          <div id="ga-split"></div>
          <table>
            <thead><tr><th>Category</th><th class="r">Per month</th><th class="r">Share</th></tr></thead>
            <tbody>${ga.allocations.map((a) => `<tr><td><span class="swatch" style="background:${catColor(a.category)}"></span>${catName(a.category)}</td><td class="r">${money(a.amount)}</td><td class="r">${((a.amount / totalAlloc) * 100).toFixed(1)}%</td></tr>`).join("")}</tbody>
          </table>
          <div class="grid-3" style="margin-top:14px;gap:10px">
            <div><div class="muted small">Monthly savings</div><strong class="num">${money(ga.allocations.find((a) => a.category === "savings").amount)}</strong></div>
            <div><div class="muted small">Monte Carlo rating</div><strong class="num">${ga.monte_carlo.survival}%</strong> <span class="status ${gaStatus.cls}">${gaStatus.text}</span></div>
            <div><div class="muted small">Score (1,000 tests)</div><strong class="num">${ga.score}</strong></div>
          </div>
          <h3 style="margin:18px 0 0;font-size:.9rem">Best score in each generation</h3>
          <div id="ga-history"></div>
        </div>

        <div class="card">
          <div class="card-head">
            <div><h3>Reinforcement learning (Q-learning)</h3><p>Picks one of ${rl.options.length} plans each month based on your savings balance</p></div>
            ${d.recommended === "rl" ? '<span class="badge">Recommended</span>' : ""}
          </div>
          <div class="grid-3" style="gap:10px;margin-bottom:12px">
            <div><div class="muted small">Avg monthly expenses</div><strong class="num">${money(s.essentials + rlAvgPersonal)}</strong></div>
            <div><div class="muted small">Avg monthly savings</div><strong class="num">${money(rlAvgSave)}</strong></div>
            <div><div class="muted small">Monte Carlo rating</div><strong class="num">${rl.monte_carlo.survival}%</strong> <span class="status ${rlStatus.cls}">${rlStatus.text}</span></div>
          </div>
          <p class="small muted" style="margin:0 0 6px">Sample semester with a ${money0(150)} surprise bill every other month:</p>
          <table>
            <thead><tr><th>Month</th><th class="r">Bill</th><th class="r">Saved</th><th class="r">Free spending</th><th class="r">Savings left</th><th class="r">Unpaid</th></tr></thead>
            <tbody>${rlRun.map((m) => `<tr><td>${m.month}</td><td class="r">${money0(m.bill)}</td><td class="r">${money(m.saved)}</td><td class="r">${money(m.personal)}</td><td class="r">${money(m.balance)}</td><td class="r ${m.unpaid > 0 ? "over" : ""}">${money(m.unpaid)}</td></tr>`).join("")}</tbody>
          </table>
          <h3 style="margin:16px 0 6px;font-size:.9rem">First-month choice by savings balance</h3>
          <table>
            <thead><tr><th>If you have saved</th><th class="r">Save</th><th class="r">Free spending</th></tr></thead>
            <tbody>${rl.policy.map((p) => `<tr><td>${money0(p.balance)}</td><td class="r">${money(p.saved)}</td><td class="r">${money(p.personal)}</td></tr>`).join("")}</tbody>
          </table>
          <div class="muted small" style="margin-top:10px">Score (1,000 tests): <strong class="num">${rl.score}</strong></div>
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <div class="card-head"><div><h3>Savings balance through the sample semester</h3><p>Bills of ${s.semester_months > 1 ? d.sample_bills.map(money0).join(", ") : ""}. Fixed $50 savings is the baseline from the Q-learning demo.</p></div></div>
        <div id="compare-chart"></div>
        <table style="margin-top:8px">
          <thead><tr><th>Strategy</th><th class="r">Score</th><th class="r">Survival</th><th class="r">Avg unpaid bills</th><th class="r">Median savings at end</th></tr></thead>
          <tbody>${[["ga", ga], ["rl", rl], ["fixed", fx]].map(([k, r]) => `<tr><td><span class="swatch" style="background:${CT.STRATEGY_COLORS[k]}"></span>${esc(r.label)}</td><td class="r">${r.score}</td><td class="r">${r.monte_carlo.survival}%</td><td class="r">${money(r.monte_carlo.avg_unpaid)}</td><td class="r">${money(r.monte_carlo.median_ending)}</td></tr>`).join("")}</tbody>
        </table>
      </div>

      <div class="section-title"><h2>Risk report / explanation</h2></div>
      <div class="card report">
        <h3>Why the AI chose this budget</h3>
        ${d.report.why.map((p) => `<p>${esc(p)}</p>`).join("")}
        <h3>How the budget holds up</h3>
        ${d.report.fares.map((p) => `<p>${esc(p)}</p>`).join("")}
        <p class="small muted" style="margin-top:10px">Savings at the end of 2,000 simulated semesters (${recName} plan)</p>
        <div id="hist"></div>
        <h3>Worst-case scenarios (genetic algorithm plan)</h3>
        <table>
          <thead><tr><th>Scenario</th><th class="r">Unpaid bills</th><th class="r">Savings left</th></tr></thead>
          <tbody>${d.report.worst_cases.map((w) => `<tr><td>${esc(w.name)}${w.bills ? `<div class="small muted">Bills: ${w.bills.map(money0).join(", ")}</div>` : ""}</td><td class="r ${w.unpaid > 0 ? "over" : "under"}">${money(w.unpaid)}</td><td class="r">${money(w.ending)}</td></tr>`).join("")}</tbody>
        </table>
        <h3>Recommendations</h3>
        <ol class="recs">${d.report.recommendations.map((r) => `<li>${esc(r)}</li>`).join("")}</ol>
        <p class="small muted" style="margin-top:12px">Test your own emergencies on the <a href="/emergency">Emergency Simulator</a>. Log real spending on the <a href="/tracker">Monthly Tracker</a>.</p>
      </div>`;

    CT.splitBar(document.getElementById("ga-split"), ga.allocations);
    CT.lineChart(document.getElementById("ga-history"), {
      labels: ga.history.map((_, i) => String(i)),
      series: [{ name: "Best score", color: "var(--s1)", values: ga.history }],
      format: (v) => v.toFixed(0), height: 150, title: "Genetic algorithm best score by generation",
    });
    CT.lineChart(document.getElementById("compare-chart"), {
      labels: ["Start", ...months],
      series: [["ga", ga], ["rl", rl], ["fixed", fx]].map(([k, r]) => ({
        name: r.label, color: CT.STRATEGY_COLORS[k], dash: k === "rl" ? "6 4" : "",
        values: [s.starting_cash, ...r.sample_run.months.map((m) => m.balance)],
      })),
      title: "Savings balance by month",
    });
    const best = d[d.recommended].monte_carlo.histogram;
    CT.barChart(document.getElementById("hist"), {
      labels: best.map((b) => `${money0(b.from)}–${money0(b.to)}`),
      shortLabels: best.map((b) => money0(b.from)),
      series: [{ name: "Semesters", color: "var(--s1)", values: best.map((b) => b.count) }],
      format: (v) => Math.round(v).toLocaleString(), height: 180, title: "Distribution of ending savings",
    });
  }

  const saved = CT.loadInputs();
  if (saved) {
    fill(saved);
  } else {
      form.elements.semester_months.value = 4;
      monthsOut.textContent = 4;
  }
  const last = CT.loadResult();
  if (saved && last && last.inputs) render(last);
})();
