(() => {
  const { money, money0, esc, survivalStatus } = CT;
  const inputs = CT.loadInputs();
  if (!inputs) { document.getElementById("need-run").hidden = false; return; }

  const months = inputs.semester_months;
  document.getElementById("sim").hidden = false;
  const line = document.getElementById("budget-line");
  line.hidden = false;
  line.innerHTML = `Testing your budget: ${esc(CT.budgetSummary(inputs))}. <a href="/">Change it on the Dashboard</a>.`;

  const eventsBox = document.getElementById("events");
  const monthOptions = (sel) => Array.from({ length: months }, (_, i) => `<option value="${i + 1}" ${i + 1 === sel ? "selected" : ""}>${i + 1}</option>`).join("");

  function addEvent(label = "", amount = "", month = 1) {
    const row = document.createElement("div");
    row.className = "event-row";
    row.innerHTML = `
      <select aria-label="Month">${monthOptions(Math.min(months, month))}</select>
      <input type="text" aria-label="What happened" placeholder="e.g. Car repair" value="${esc(label)}">
      <div class="money"><input type="number" aria-label="Cost" min="0" step="10" value="${amount}"></div>
      <button type="button" class="icon-btn" aria-label="Remove">×</button>`;
    row.querySelector("button").addEventListener("click", () => row.remove());
    eventsBox.appendChild(row);
  }
  document.getElementById("add-event").addEventListener("click", () => addEvent());
  document.querySelectorAll(".chip").forEach((c) =>
    c.addEventListener("click", () => addEvent(c.dataset.label, c.dataset.amount, +c.dataset.month)));
  addEvent("Car repair", 600, 2);

  document.getElementById("loss-start").innerHTML = monthOptions(1);
  const bind = (id, out) => {
    const el = document.getElementById(id);
    el.addEventListener("input", () => { document.getElementById(out).textContent = el.value; });
  };
  bind("loss", "loss-out"); bind("r-chance", "chance-out"); bind("r-var", "var-out");

  const resultsBox = document.getElementById("sim-results");
  const button = document.getElementById("simulate");
  let lastData = null, tab = "ga";

  document.getElementById("scenario").addEventListener("submit", async (e) => {
    e.preventDefault();
    const events = [...eventsBox.children].map((row) => ({
      month: +row.querySelector("select").value,
      label: row.querySelector('input[type="text"]').value,
      amount: parseFloat(row.querySelector('input[type="number"]').value) || 0,
    }));
    const payload = {
      inputs, events,
      income_loss: { percent: +document.getElementById("loss").value, start_month: +document.getElementById("loss-start").value },
      random: {
        cost: parseFloat(document.getElementById("r-cost").value) || 0,
        chance: +document.getElementById("r-chance").value,
        variation: +document.getElementById("r-var").value,
      },
    };
    button.disabled = true;
    button.innerHTML = '<span class="spinner"></span> Simulating…';
    try {
      lastData = await CT.api("/api/emergency", payload);
      render(lastData);
    } catch (err) {
      resultsBox.innerHTML = `<div class="alert critical">Simulation failed: ${esc(err.message)}</div>`;
    } finally {
      button.disabled = false;
      button.textContent = "Run simulation";
    }
  });

  function render(d) {
    if (!d.feasible) {
      resultsBox.innerHTML = `<div class="alert critical">${esc(d.message)}. Fix your budget on the <a href="/">Dashboard</a> first.</div>`;
      return;
    }
    const keys = ["ga", "rl", "fixed"];
    const labels = Array.from({ length: d.months }, (_, i) => `Month ${i + 1}`);
    const lost = d.income_factors.some((f) => f < 1);

    const tiles = keys.map((k) => {
      const r = d.results[k], sc = r.scripted, mc = r.monte_carlo, st = survivalStatus(mc.survival);
      return `<div class="card stat">
        <div class="label"><span class="swatch" style="background:${CT.STRATEGY_COLORS[k]}"></span>${esc(r.label)}</div>
        <div class="value" style="font-size:1.6rem">${money0(sc.unpaid_total)}<small>unpaid</small></div>
        <div class="sub">Planned scenario: ${money0(sc.ending_balance)} saved at the end</div>
        <div class="sub" style="margin-top:6px">Random test: <strong>${mc.survival}%</strong> survival <span class="status ${st.cls}">${st.text}</span></div>
        <div class="meter"><div style="width:${mc.survival}%;background:${st.color}"></div></div>
      </div>`;
    }).join("");

    resultsBox.innerHTML = `
      <div class="grid-3">${tiles}</div>
      <div class="card" style="margin-top:16px">
        <div class="card-head"><div><h3>Planned scenario: savings balance</h3>
          <p>${d.events.length ? d.events.map((e) => `${esc(e.label)} ${money0(e.amount)} (month ${e.month})`).join(" · ") : "No planned emergencies"}${lost ? ` · wages down ${Math.round((1 - d.income_factors[d.months - 1]) * 100)}% from month ${d.income_factors.findIndex((f) => f < 1) + 1}` : ""}</p></div></div>
        <div id="balance-chart"></div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Month by month</h3><p>What each plan does in your planned scenario</p></div>
          <div class="tabs" role="tablist">${keys.map((k) => `<button type="button" data-k="${k}" class="${k === tab ? "on" : ""}">${esc(d.results[k].label)}</button>`).join("")}</div></div>
        <div id="month-table"></div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Random emergencies: savings at the end</h3>
          <p>1,500 semesters with a ${money0(d.random.cost)} bill${d.random.variation ? ` (±${d.random.variation}%)` : ""} at a ${d.random.chance}% chance each month${lost ? ", plus your income loss" : ""}. Genetic algorithm plan.</p></div></div>
        <div id="mc-hist"></div>
        <table style="margin-top:8px">
          <thead><tr><th>Strategy</th><th class="r">Survival</th><th class="r">Avg unpaid</th><th class="r">Worst 5% savings</th><th class="r">Median savings</th><th class="r">Best 5% savings</th></tr></thead>
          <tbody>${keys.map((k) => { const m = d.results[k].monte_carlo; return `<tr><td><span class="swatch" style="background:${CT.STRATEGY_COLORS[k]}"></span>${esc(d.results[k].label)}</td><td class="r">${m.survival}%</td><td class="r">${money(m.avg_unpaid)}</td><td class="r">${money(m.p5_ending)}</td><td class="r">${money(m.median_ending)}</td><td class="r">${money(m.p95_ending)}</td></tr>`; }).join("")}</tbody>
        </table>
      </div>`;

    CT.lineChart(document.getElementById("balance-chart"), {
      labels: ["Start", ...labels],
      series: keys.map((k) => ({
        name: d.results[k].label, color: CT.STRATEGY_COLORS[k], dash: k === "rl" ? "6 4" : "",
        values: [inputs.starting_cash, ...d.results[k].scripted.months.map((m) => m.balance)],
      })),
      title: "Savings balance in the planned scenario",
    });
    const hist = d.results.ga.monte_carlo.histogram;
    CT.barChart(document.getElementById("mc-hist"), {
      labels: hist.map((b) => `${money0(b.from)}–${money0(b.to)}`),
      shortLabels: hist.map((b) => money0(b.from)),
      series: [{ name: "Semesters", color: "var(--s1)", values: hist.map((b) => b.count) }],
      format: (v) => Math.round(v).toLocaleString(), height: 180, title: "Distribution of ending savings",
    });
    renderTable(d);
    resultsBox.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
      tab = b.dataset.k;
      resultsBox.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
      renderTable(d);
    }));
  }

  function renderTable(d) {
    const rows = d.results[tab].scripted.months;
    document.getElementById("month-table").innerHTML = `<table>
      <thead><tr><th>Month</th><th class="r">Emergency</th><th class="r">Wages lost</th><th class="r">Saved</th><th class="r">Free spending</th><th class="r">Savings left</th><th class="r">Unpaid</th></tr></thead>
      <tbody>${rows.map((m) => `<tr><td>${m.month}</td><td class="r">${money(m.bill)}</td><td class="r">${money(m.income_loss)}</td><td class="r">${money(m.saved)}</td><td class="r">${money(m.personal)}</td><td class="r">${money(m.balance)}</td><td class="r ${m.unpaid > 0 ? "over" : ""}">${money(m.unpaid)}</td></tr>`).join("")}</tbody>
    </table>`;
  }
})();
