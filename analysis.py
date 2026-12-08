# Turns the four budgeting modules into results the web pages can show:
# builds the student's profile, runs the genetic algorithm and Q-learning,
# runs Monte Carlo tests, works out the financial cushion and writes the risk report.

from functools import lru_cache
from random import Random

import genetic_algorithm as ga
import reinforcement_learning as rl
from constraint_satisfaction import generate_feasible_seed
from data_models import UserProfile

CATEGORY_ORDER = ["rent", "tuition", "transportation", "other_essentials", "food", "personal", "savings"]
MONTE_CARLO_RUNS = 2000
STRATEGY_LABELS = {"ga": "Genetic algorithm", "rl": "Q-learning", "fixed": "Fixed $50 savings"}


# ---------- Inputs ----------

def _number(value, default=0.0):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if number == number and number not in (float("inf"), float("-inf")) else default


# Cleans the form values: no negative money, semester between 2 and 6 months.
def clean_inputs(raw):
    raw = raw or {}
    inputs = {
        key: round(max(0.0, _number(raw.get(key))), 2)
        for key in ("monthly_income", "aid_refund", "starting_cash", "rent", "tuition",
            "transportation", "other_essentials", "food", "free_spending")
    }
    inputs["semester_months"] = int(min(6, max(2, round(_number(raw.get("semester_months"), 4)))))
    return inputs


# Builds the UserProfile the four modules work with.
# Rent, tuition and transportation are fixed bills. Food is a minimum. Free spending is a maximum.
def build_profile(inputs):
    fixed = {cat: inputs[cat] for cat in ("rent", "tuition", "transportation", "other_essentials") if inputs[cat] > 0}
    lifestyle = {"personal": {"max": inputs["free_spending"]}}
    if inputs["food"] > 0:
        lifestyle["food"] = {"min": inputs["food"]}
    return UserProfile(
        monthly_income=inputs["monthly_income"],
        lump_sum_aid=inputs["aid_refund"],
        semester_months=inputs["semester_months"],
        starting_cash=inputs["starting_cash"],
        fixed_expenses=fixed,
        lifestyle_rules=lifestyle,
    )


def essential_costs(profile):
    food = profile.lifestyle_rules.get("food", {}).get("min", 0.0)
    return sum(profile.fixed_expenses.values()) + food


def _key(inputs):
    return tuple(sorted(inputs.items()))


# ---------- Training (cached so other pages can reuse it) ----------

class Trained:
    def __init__(self, profile, best_plan, history, plans, q_values, fixed_plan):
        self.profile = profile
        self.best_plan = best_plan
        self.history = history
        self.plans = plans
        self.q_values = q_values
        self.fixed_plan = fixed_plan

    def strategies(self):
        return {
            "ga": lambda month, balance: self.best_plan,
            "rl": lambda month, balance: rl.recommended_plan(self.q_values, self.plans, month, balance),
            "fixed": lambda month, balance: self.fixed_plan,
        }


@lru_cache(maxsize=32)
def _train(key):
    inputs = dict(key)
    profile = build_profile(inputs)
    generate_feasible_seed(profile)  # raises ValueError when the rules can't be met
    best_plan, history = ga.evolve(profile, report_every=0)
    plans = rl.budget_options(profile)
    q_values = rl.train_agent(profile, plans)
    fixed_plan = min(plans, key=lambda plan: abs(plan.allocations["savings"] - 50))
    return Trained(profile, best_plan, history, plans, q_values, fixed_plan)


def train(inputs):
    return _train(_key(inputs))


# ---------- Simulation ----------

# Plays out a semester. Works like apply_month in reinforcement_learning.py,
# plus an optional income loss: missing wages come out of savings first.
def simulate(choose, profile, emergencies, income_factors=None):
    balance = profile.starting_cash
    months = []
    for month, emergency in enumerate(emergencies, start=1):
        start_balance = balance
        plan = choose(month, balance)
        factor = 1.0 if income_factors is None else income_factors[month - 1]
        income_loss = profile.monthly_income * (1 - factor)
        balance += plan.allocations["savings"] - income_loss - emergency
        shortfall = max(0.0, -balance)
        balance = max(0.0, balance)
        months.append({
            "month": month,
            "start_balance": round(start_balance, 2),
            "saved": round(plan.allocations["savings"], 2),
            "personal": round(plan.allocations.get("personal", 0), 2),
            "income_loss": round(income_loss, 2),
            "bill": round(emergency, 2),
            "balance": round(balance, 2),
            "unpaid": round(shortfall, 2),
        })
    return {
        "months": months,
        "ending_balance": round(balance, 2),
        "unpaid_total": round(sum(m["unpaid"] for m in months), 2),
        "personal_total": round(sum(m["personal"] for m in months), 2),
    }


def random_emergencies(rng, months, cost, chance, variation=0.0):
    bills = []
    for _ in range(months):
        if rng.random() < chance:
            spread = cost * variation
            bills.append(max(0.0, rng.uniform(cost - spread, cost + spread)))
        else:
            bills.append(0.0)
    return bills


def _percentile(sorted_values, fraction):
    if not sorted_values:
        return 0.0
    index = min(len(sorted_values) - 1, max(0, int(round(fraction * (len(sorted_values) - 1)))))
    return sorted_values[index]


def histogram(values, bins=12):
    if not values:
        return []
    low, high = min(values), max(values)
    if high - low < 1:
        return [{"from": round(low, 2), "to": round(high, 2), "count": len(values)}]
    width = (high - low) / bins
    counts = [0] * bins
    for value in values:
        counts[min(bins - 1, int((value - low) / width))] += 1
    return [{"from": round(low + i * width, 2), "to": round(low + (i + 1) * width, 2), "count": c}
            for i, c in enumerate(counts)]


# Runs many random semesters. Survival = share of semesters with no unpaid bills.
def monte_carlo(choose, profile, runs=MONTE_CARLO_RUNS, cost=rl.EMERGENCY_COST,
                chance=rl.EMERGENCY_CHANCE, variation=0.0, income_factors=None, seed=7):
    rng = Random(seed)
    endings, unpaid, worst = [], [], None
    survived = 0
    for _ in range(runs):
        bills = random_emergencies(rng, profile.semester_months, cost, chance, variation)
        result = simulate(choose, profile, bills, income_factors)
        endings.append(result["ending_balance"])
        unpaid.append(result["unpaid_total"])
        if result["unpaid_total"] <= 0.005:
            survived += 1
        if worst is None or (result["unpaid_total"], -result["ending_balance"]) > (worst["unpaid_total"], -worst["ending_balance"]):
            worst = result
    endings_sorted = sorted(endings)
    return {
        "runs": runs,
        "survival": round(100 * survived / runs, 1),
        "avg_unpaid": round(sum(unpaid) / runs, 2),
        "avg_ending": round(sum(endings) / runs, 2),
        "p5_ending": round(_percentile(endings_sorted, 0.05), 2),
        "median_ending": round(_percentile(endings_sorted, 0.5), 2),
        "p95_ending": round(_percentile(endings_sorted, 0.95), 2),
        "histogram": histogram(endings),
        "worst": worst,
    }


def expected_score(choose, profile):
    scenarios = ga.make_scenarios(profile, ga.TEST_SCENARIOS, seed=2026)
    return round(sum(ga.semester_score(choose, profile, s) for s in scenarios) / len(scenarios), 2)


def sample_bills(months):
    return [rl.EMERGENCY_COST if month % 2 == 0 else 0 for month in range(1, months + 1)]


def ordered_allocations(plan):
    keys = [c for c in CATEGORY_ORDER if c in plan.allocations]
    keys += [c for c in plan.allocations if c not in keys]
    return [{"category": c, "amount": round(plan.allocations[c], 2)} for c in keys]


def money(value):
    return f"${value:,.2f}"


# ---------- The main optimizer ----------

def optimize(raw_inputs):
    inputs = clean_inputs(raw_inputs)
    profile = build_profile(inputs)
    essentials = essential_costs(profile)
    available = profile.total_available_monthly_cash
    summary = {
        "monthly_income": inputs["monthly_income"],
        "aid_per_month": round(profile.monthly_aid_disbursement, 2),
        "total_monthly": round(available, 2),
        "semester_total": round(available * profile.semester_months, 2),
        "essentials": round(essentials, 2),
        "leftover": round(available - essentials, 2),
        "semester_months": profile.semester_months,
        "starting_cash": inputs["starting_cash"],
    }

    try:
        trained = train(inputs)
    except ValueError as error:
        short = max(0.0, essentials - available)
        return {
            "feasible": False,
            "inputs": inputs,
            "summary": summary,
            "message": str(error),
            "shortfall_per_month": round(short, 2),
            "recommendations": [
                f"Your bills and food minimum cost {money(essentials)} a month but you have {money(available)}. "
                f"Close a gap of {money(short)} a month by earning more, lowering fixed costs or asking the aid office about extra aid.",
                "Lower the food budget only if the new amount is realistic for you.",
            ],
        }

    strategies = trained.strategies()
    results = {}
    bills = sample_bills(profile.semester_months)
    for name, choose in strategies.items():
        results[name] = {
            "label": STRATEGY_LABELS[name],
            "score": expected_score(choose, profile),
            "monte_carlo": monte_carlo(choose, profile),
            "sample_run": simulate(choose, profile, bills),
        }

    best_name = "ga" if results["ga"]["score"] >= results["rl"]["score"] else "rl"
    best_mc = results[best_name]["monte_carlo"]

    cushion_now = inputs["starting_cash"] / essentials if essentials else None
    cushion_end = best_mc["median_ending"] / essentials if essentials else None

    rl_policy = rl_policy_table(trained)

    data = {
        "feasible": True,
        "inputs": inputs,
        "summary": summary,
        "sample_bills": bills,
        "ga": {
            "allocations": ordered_allocations(trained.best_plan),
            "history": [round(h, 2) for h in trained.history],
            **results["ga"],
        },
        "rl": {
            "options": [ordered_allocations(p) for p in trained.plans],
            "policy": rl_policy,
            **results["rl"],
        },
        "fixed": results["fixed"],
        "recommended": best_name,
        "stats": {
            "survival": best_mc["survival"],
            "survival_strategy": STRATEGY_LABELS[best_name],
            "cushion_months_end": None if cushion_end is None else round(cushion_end, 2),
            "cushion_months_now": None if cushion_now is None else round(cushion_now, 2),
            "median_ending": best_mc["median_ending"],
        },
    }
    data["report"] = build_report(trained, data)
    return data


# Shows which plan Q-learning picks in month 1 at different savings balances.
def rl_policy_table(trained):
    rows = []
    # Q-learning practised starting with your current savings or with the full emergency goal,
    # so those are the two balances it has reliable month-1 scores for.
    for balance in sorted({trained.profile.starting_cash, rl.reserve_goal(trained.profile)}):
        plan = rl.recommended_plan(trained.q_values, trained.plans, 1, balance)
        rows.append({"balance": balance, "saved": round(plan.allocations["savings"], 2),
                     "personal": round(plan.allocations.get("personal", 0), 2)})
    return rows


# ---------- Risk report and recommendations ----------

def build_report(trained, data):
    profile = trained.profile
    s = data["summary"]
    plan = trained.best_plan.allocations
    months = profile.semester_months
    saved = plan["savings"]
    personal = plan.get("personal", 0.0)
    free_max = profile.lifestyle_rules["personal"]["max"]
    projected = profile.starting_cash + saved * months
    ga_mc = data["ga"]["monte_carlo"]
    rl_mc = data["rl"]["monte_carlo"]
    essentials = s["essentials"]

    why = [
        f"After {money(sum(profile.fixed_expenses.values()))} in fixed bills and "
        f"{money(profile.lifestyle_rules.get('food', {}).get('min', 0))} for food, "
        f"{money(s['leftover'])} is left each month. The genetic algorithm only had to decide how to split that money.",
    ]
    if profile.starting_cash + s["leftover"] * months <= rl.reserve_goal(profile):
        why.append(
            f"Even saving every spare dollar only gets you to {money(profile.starting_cash + s['leftover'] * months)} "
            f"by the end of the semester, which is under the {money(rl.reserve_goal(profile))} emergency goal. A dollar saved "
            f"covers surprise bills and counts toward the goal, so it is worth more than a dollar spent. "
            f"That is why the plan saves {money(saved)} a month and leaves {money(personal)} for free spending."
        )
    elif personal < 0.01:
        why.append(
            f"Saving all {money(s['leftover'])} a month would build {money(projected)}, but surprise bills come out of "
            f"savings first. After typical bills you'd end the semester near {money(ga_mc['median_ending'])}, so every "
            f"dollar still helps you pay bills and reach the {money(rl.reserve_goal(profile))} goal. That is why the plan saves "
            f"{money(saved)} a month and leaves $0 for free spending."
        )
    elif personal >= free_max - 0.01:
        why.append(
            f"Your savings pass the {money(rl.reserve_goal(profile))} goal with room to spare, so the plan gives you the full "
            f"{money(free_max)} of free spending you allowed and still saves {money(saved)} a month "
            f"({money(projected)} by the end of the semester)."
        )
    else:
        why.append(
            f"The plan balances the two goals: {money(personal)} a month for free spending and {money(saved)} into "
            f"savings, which builds about {money(projected)} by the end of the semester. Spending more would leave you "
            f"short of the {money(rl.reserve_goal(profile))} goal or unable to pay surprise bills early in the semester."
        )

    policy = data["rl"]["policy"]
    low, high = policy[0], policy[-1]
    if low["saved"] == high["saved"]:
        rl_text = (f"Q-learning can only choose from {len(trained.plans)} preset plans. It settled on saving "
                   f"{money(low['saved'])} a month whatever your balance is.")
    else:
        rl_text = (f"Q-learning changes its choice as your savings grow. With $0 saved it puts {money(low['saved'])} into "
                   f"savings; with {money(high['balance'])} saved it saves {money(high['saved'])} and lets you spend "
                   f"{money(high['personal'])}.")
    why.append(rl_text)

    better = data["recommended"]
    why.append(
        f"Over 1,000 test semesters the {STRATEGY_LABELS[better].lower()} scored higher "
        f"({data[better]['score']} vs {data['rl' if better == 'ga' else 'ga']['score']}), so the dashboard stats use it."
    )

    fares = [
        f"In {ga_mc['runs']:,} random semesters (a {money(rl.EMERGENCY_COST)} surprise bill with a "
        f"{int(rl.EMERGENCY_CHANCE * 100)}% chance each month), the genetic algorithm's plan paid every bill "
        f"{ga_mc['survival']}% of the time. Q-learning's did {rl_mc['survival']}%.",
        f"Typical savings at the end of the semester: {money(ga_mc['median_ending'])}. In a bad semester (worst 5%): "
        f"{money(ga_mc['p5_ending'])}.",
    ]

    choose = trained.strategies()["ga"]
    every_month = simulate(choose, profile, [rl.EMERGENCY_COST] * months)
    early_big = simulate(choose, profile, [500] + [0] * (months - 1))
    no_wages = simulate(choose, profile, [0] * months, income_factors=[0.0] * months)
    worst_cases = [
        {"name": f"A {money(rl.EMERGENCY_COST)} bill every month", "unpaid": every_month["unpaid_total"],
         "ending": every_month["ending_balance"]},
        {"name": "A $500 bill in month 1", "unpaid": early_big["unpaid_total"], "ending": early_big["ending_balance"]},
        {"name": "You lose your job for the whole semester", "unpaid": no_wages["unpaid_total"],
         "ending": no_wages["ending_balance"]},
    ]
    if ga_mc["worst"]:
        worst_cases.insert(0, {"name": "Worst random semester found", "unpaid": ga_mc["worst"]["unpaid_total"],
                               "ending": ga_mc["worst"]["ending_balance"],
                               "bills": [m["bill"] for m in ga_mc["worst"]["months"]]})

    recs = []
    survival = data["stats"]["survival"]
    if survival < 80:
        recs.append(f"Your survival rating is {survival}%. Before spending freely, build a starter fund of "
                    f"{money(rl.EMERGENCY_COST)} so one surprise bill doesn't go unpaid.")
    if personal < 0.01 and free_max > 0:
        gap = max(0.0, (rl.reserve_goal(profile) - profile.starting_cash) / months - s["leftover"])
        if gap > 0:
            recs.append(f"The plan can't afford any free spending yet. You'd need about {money(gap)} more a month, "
                        f"from income or a lower fixed cost, to reach the {money(rl.reserve_goal(profile))} goal. Money "
                        f"beyond that would go to free spending.")
        else:
            recs.append(f"Free spending is $0 for now because surprise bills would pull your savings under the "
                        f"{money(rl.reserve_goal(profile))} goal. Once your savings pass the goal, the Q-learning plan starts "
                        f"giving you spending money.")
    if essentials > 0:
        month_target = essentials
        if data["stats"]["cushion_months_end"] is not None and data["stats"]["cushion_months_end"] < 1:
            if saved > 0:
                recs.append(f"Your cushion is under one month. One month of essentials is {money(month_target)}. "
                            f"At {money(saved)} a month that takes about "
                            f"{max(1, round((month_target - profile.starting_cash) / saved))} months of saving.")
            else:
                recs.append(f"You have no cushion. One month of essentials is {money(month_target)}.")
    if no_wages["unpaid_total"] > 0:
        recs.append(f"Losing your job would leave {money(no_wages['unpaid_total'])} unpaid over the semester. "
                    f"Know who to contact about emergency aid and short-term campus jobs before you need them.")
    if data["recommended"] == "rl":
        recs.append("Follow the Q-learning plan month by month. It saves more when your balance is low and "
                    "lets you spend more once you're safe.")
    if s["leftover"] < 0.05 * s["total_monthly"]:
        recs.append(f"Only {money(s['leftover'])} a month is left after essentials. Small price increases could "
                    f"break this budget, so check prices each month.")
    if not recs:
        recs.append("Your budget holds up well. Keep following the plan and check in each month.")
    recs.append("Log what you actually spend on the Monthly Tracker page. The AI uses it to retrain on your real habits.")

    return {"why": why, "fares": fares, "worst_cases": worst_cases, "recommendations": recs}


# ---------- Emergency simulator ----------

# Tests the trained plans against the emergencies the student sets up.
# Scripted events happen in set months. The random part runs a Monte Carlo test with the student's own odds.
def emergency_simulation(payload):
    inputs = clean_inputs(payload.get("inputs"))
    try:
        trained = train(inputs)
    except ValueError as error:
        return {"feasible": False, "message": str(error)}
    profile = trained.profile
    months = profile.semester_months

    bills = [0.0] * months
    events = []
    for event in payload.get("events") or []:
        month = int(min(months, max(1, _number(event.get("month"), 1))))
        amount = max(0.0, _number(event.get("amount")))
        if amount <= 0:
            continue
        bills[month - 1] += amount
        events.append({"month": month, "amount": round(amount, 2), "label": str(event.get("label") or "Emergency")[:60]})

    loss = payload.get("income_loss") or {}
    loss_percent = min(100.0, max(0.0, _number(loss.get("percent"))))
    loss_start = int(min(months, max(1, _number(loss.get("start_month"), 1))))
    factors = [1.0 if m < loss_start else 1 - loss_percent / 100 for m in range(1, months + 1)]

    random_cfg = payload.get("random") or {}
    cost = max(0.0, _number(random_cfg.get("cost"), rl.EMERGENCY_COST))
    chance = min(1.0, max(0.0, _number(random_cfg.get("chance"), rl.EMERGENCY_CHANCE * 100) / 100))
    variation = min(1.0, max(0.0, _number(random_cfg.get("variation"), 0) / 100))

    results = {}
    for name, choose in trained.strategies().items():
        scripted = simulate(choose, profile, bills, factors)
        mc = monte_carlo(choose, profile, runs=1500, cost=cost, chance=chance,
                         variation=variation, income_factors=factors, seed=11)
        results[name] = {"label": STRATEGY_LABELS[name], "scripted": scripted, "monte_carlo": mc}

    return {
        "feasible": True,
        "months": months,
        "bills": [round(b, 2) for b in bills],
        "events": events,
        "income_factors": factors,
        "monthly_income": profile.monthly_income,
        "random": {"cost": cost, "chance": round(chance * 100, 1), "variation": round(variation * 100)},
        "results": results,
    }
