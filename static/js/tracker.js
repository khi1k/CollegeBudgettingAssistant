(() => {
  const { money, money0, esc, catName, catColor, survivalStatus } = CT;
  const inputs = CT.loadInputs();
  const result = CT.loadResult();
  if (!inputs || !result || !result.feasible) { document.getElementById("need-run").hidden = false; return; }
  document.getElementById("tracker").hidden = false;

  const months = inputs.semester_months;
  const plan = Object.fromEntries(result.ga.allocations.map((a) => [a.category, a.amount]));
  const SPEND = ["rent", "tuition", "transportation",
    "other_essentials", "food", "personal"];

  document.getElementById("plan").innerHTML = `<table><tbody>${result.ga.allocations
    .map((a) => `<tr><td><span class="swatch" style="background:${catColor(a.category)}"></span>${catName(a.category)}</td><td class="r">${money(a.amount)}</td></tr>`).join("")}</tbody></table>`;

  const form = document.getElementById("log");
  document.getElementById("spend-fields").innerHTML = SPEND.map((c) => `
    <div class="field"><label for="sp-${c}">Spent on ${catName(c).toLowerCase()} <span class="muted small">(plan ${money(plan[c] || 0)})</span></label>
    <div class="money"><input type="number" id="sp-${c}" min="0" step="0.01"></div></div>`).join("");
  document.getElementById("month").innerHTML = Array.from({ length: months }, (_, i) => `<option value="${i + 1}">Month ${i + 1}</option>`).join("");
  
  function prefill(month, entries) {
      const e = entries.find((x) => x.month === month);
  
      document.getElementById("income").value = e ? e.income : "";
  
      SPEND.forEach((c) => {
          document.getElementById("sp-" + c).value =
              e ? (e.spent[c] ?? "") : "";
      });
  
      document.getElementById("saved").value = e ? e.saved : "";
      document.getElementById("emergency").value = e ? e.emergency : "";
      document.getElementById("note").value = e ? e.note : "";
  }

  let entries = [];
  async function refresh(list) {
    entries = (list || (await CT.api("/api/tracker"))).filter((e) => e.month <= months);
    const next = Math.min(months, (entries.length ? Math.max(...entries.map((e) => e.month)) : 0) + 1);
    document.getElementById("month").value = String(next);
    prefill(next, entries);
    renderLog();
  }
  document.getElementById("month").addEventListener("change", (e) => prefill(+e.target.value, entries));

  form.addEventListener("submit", async (e) => {
      e.preventDefault();
  
      // Make sure all financial information is entered
      for (const input of form.querySelectorAll('input[type="number"]')) {
          if (input.value.trim() === "" || !input.checkValidity()) {
              alert("Please enter valid amounts for every financial field.");
              input.focus();
              return;
          }
      }
  
      const spent = {};
    SPEND.forEach((c) => { spent[c] = parseFloat(document.getElementById("sp-" + c).value) || 0; });
    const entry = {
      month: +document.getElementById("month").value,
      income: parseFloat(document.getElementById("income").value) || 0,
      spent,
      saved: parseFloat(document.getElementById("saved").value) || 0,
      emergency: parseFloat(document.getElementById("emergency").value) || 0,
      note: document.getElementById("note").value,
    };
    await refresh(await CT.api("/api/tracker", entry));
  });

  document.getElementById("clear").addEventListener("click", async () => {
    if (!entries.length) return;
    await refresh(await CT.api("/api/tracker", null, "DELETE"));
    document.getElementById("personal-results").innerHTML = '<p class="muted small" style="margin:0">Log at least one month, then press Personalize.</p>';
  });

  function cell(actual, planned, higherIsBad = true) {
    const diff = actual - planned;
    const bad = higherIsBad ? diff > 0.5 : diff < -0.5;
    const good = higherIsBad ? diff < -0.5 : diff > 0.5;
    const sign = diff > 0 ? "+" : "";
    return `<td class="r">${money(actual)}${Math.abs(diff) > 0.5 ? `<div class="small ${bad ? "over" : good ? "under" : ""}">${sign}${money(diff)}</div>` : ""}</td>`;
  }

  function renderLog() {
    const box = document.getElementById("log-table");
    const chartBox = document.getElementById("save-chart");
    if (!entries.length) {
      box.innerHTML = '<p class="muted small" style="margin:0">Nothing logged yet.</p>';
      chartBox.innerHTML = '<p class="muted small" style="margin:0">Your chart appears after the first month.</p>';
      return;
    }
    box.innerHTML = `<div style="overflow-x:auto"><table>
      <thead><tr><th>Month</th>${SPEND.map((c) => `<th class="r">${catName(c)}</th>`).join("")}<th class="r">Saved</th><th class="r">Surprise bills</th><th></th></tr></thead>
      <tbody>${entries.map((e) => `<tr>
        <td>${e.month}${e.note ? `<div class="small muted">${esc(e.note)}</div>` : ""}</td>
        ${SPEND.map((c) => cell(e.spent[c] || 0, plan[c] || 0)).join("")}
        ${cell(e.saved, plan.savings, false)}
        <td class="r">${money(e.emergency)}</td>
        <td class="r"><button class="icon-btn" data-id="${e.id}" aria-label="Delete month ${e.month}">×</button></td></tr>`).join("")}</tbody>
    </table></div>`;
    box.querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", async () => {
      await refresh(await CT.api("/api/tracker/" + b.dataset.id, null, "DELETE"));
    }));
    CT.barChart(chartBox, {
      labels: entries.map((e) => `Month ${e.month}`),
      series: [
        { name: "Planned savings", color: "var(--s1)", values: entries.map(() => plan.savings) },
        { name: "Actually saved", color: "var(--s2)", values: entries.map((e) => Math.max(0, e.saved)) },
      ],
      height: 200, title: "Planned vs actual savings",
    });
  }

  document.getElementById("personalize").addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    const out = document.getElementById("personal-results");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Retraining…';
    try {
      const r = await CT.api("/api/personalize", { inputs });
      if (!r.ok) { out.innerHTML = `<div class="alert warn" style="margin:0">${esc(r.message)}</div>`; return; }
      const h = r.habits, b = r.before, a = r.after;
      const sb = survivalStatus(b.survival), sa = survivalStatus(a.survival);
      out.innerHTML = `
        <div class="grid-3" style="gap:10px;margin-bottom:14px">
          <div class="stat"><div class="label">Surprise-bill chance</div><div class="value" style="font-size:1.5rem">${h.emergency_chance}%</div><div class="sub">per month (default 25%)</div></div>
          <div class="stat"><div class="label">Average surprise bill</div><div class="value" style="font-size:1.5rem">${money0(h.emergency_cost)}</div><div class="sub">default $150</div></div>
          <div class="stat"><div class="label">Savings follow-through</div><div class="value" style="font-size:1.5rem">${h.adherence}%</div><div class="sub">of planned savings actually saved</div></div>
        </div>
        <h3 style="font-size:.9rem;margin-bottom:8px">${r.semester_finished ? "Semester complete. Recommendation for month 1 of your next semester" : "Recommendation for month " + r.next_month} · current savings ${money(r.current_balance)}</h3>
        <div class="compare">
          <div class="card" style="padding:12px 14px">
            <div class="muted small">Before (default Q-learning)</div>
            <div class="num"><strong>Save ${money(b.saved)}</strong> · spend ${money(b.personal)}</div>
            <div class="small">Survival with your habits: <strong>${b.survival}%</strong> <span class="status ${sb.cls}">${sb.text}</span></div>
          </div>
          <div class="arrow" aria-hidden="true">→</div>
          <div class="card" style="padding:12px 14px;border-color:#9dc8f7">
            <div class="muted small">After (personalized)</div>
            <div class="num"><strong>Save ${money(a.saved)}</strong> · spend ${money(a.personal)}</div>
            <div class="small">Survival with your habits: <strong>${a.survival}%</strong> <span class="status ${sa.cls}">${sa.text}</span></div>
          </div>
        </div>
        <div class="report" style="margin-top:14px">${r.notes.map((n) => `<p>${esc(n)}</p>`).join("")}</div>`;
    } catch (err) {
      out.innerHTML = `<div class="alert critical" style="margin:0">Personalization failed: ${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
      btn.textContent = "Personalize";
    }
  });

  refresh();
})();
