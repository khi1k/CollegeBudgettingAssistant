# Feeds the student's real spending from the Monthly Tracker back into Q-learning.
# 1. Learns the student's own surprise-bill odds and costs and how much of the planned savings they really save.
# 2. Retrains the Q-learning agent on practice semesters that use those numbers
#    (same method as train_agent in reinforcement_learning.py).
# 3. Replays the real logged months as extra training so the agent learns from what actually happened.

import json
import os
import threading
import time
import uuid
from collections import defaultdict
from random import Random

import reinforcement_learning as rl
from analysis import STRATEGY_LABELS, clean_inputs, monte_carlo, money, train, _number
from data_models import BudgetPlan

DATA_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "tracker.json")
SPEND_CATEGORIES = ["rent", "tuition", "transportation",
                    "other_essentials", "food", "personal"]
PRIOR_MONTHS = 4      # how many "default" months the student's own data is blended with
REPLAY_ROUNDS = 25    # how many times each real month is replayed during training
_lock = threading.Lock()


# ---------- Storage (a JSON file next to the app) ----------

def load_entries():
    if not os.path.exists(DATA_FILE):
        return []
    with open(DATA_FILE, encoding="utf-8") as handle:
        try:
            return json.load(handle)
        except json.JSONDecodeError:
            return []


def _save(entries):
    os.makedirs(os.path.dirname(DATA_FILE), exist_ok=True)
    with open(DATA_FILE, "w", encoding="utf-8") as handle:
        json.dump(entries, handle, indent=2)


def clean_entry(raw):
    raw = raw or {}
    spent = raw.get("spent") or {}
    return {
        "month": int(min(6, max(1, _number(raw.get("month"), 1)))),
        "income": round(max(0.0, _number(raw.get("income"))), 2),
        "spent": {cat: round(max(0.0, _number(spent.get(cat))), 2) for cat in SPEND_CATEGORIES},
        "saved": round(_number(raw.get("saved")), 2),
        "emergency": round(max(0.0, _number(raw.get("emergency"))), 2),
        "note": str(raw.get("note") or "")[:120],
    }


# Adds a month, replacing any earlier log for the same month.
def save_entry(raw):
    entry = clean_entry(raw)
    with _lock:
        entries = [e for e in load_entries() if e["month"] != entry["month"]]
        entry["id"] = uuid.uuid4().hex[:8]
        entry["logged_at"] = time.strftime("%Y-%m-%d")
        entries.append(entry)
        entries.sort(key=lambda e: e["month"])
        _save(entries)
    return entries


def delete_entry(entry_id):
    with _lock:
        entries = [e for e in load_entries() if e.get("id") != entry_id]
        _save(entries)
    return entries


def clear_entries():
    with _lock:
        _save([])
    return []


# ---------- Learning from the logs ----------

def habits(entries, plan, profile):
    months = len(entries)
    with_bill = [e["emergency"] for e in entries if e["emergency"] > 0]
    chance = (len(with_bill) + PRIOR_MONTHS * rl.EMERGENCY_CHANCE) / (months + PRIOR_MONTHS)
    cost = (sum(with_bill) + 2 * rl.EMERGENCY_COST) / (len(with_bill) + 2)

    planned_saving = plan.allocations["savings"]
    if planned_saving > 0:
        ratios = [min(1.5, max(0.0, e["saved"] / planned_saving)) for e in entries]
        adherence = sum(ratios) / len(ratios)
    else:
        adherence = 1.0

    variance = {}
    for cat in SPEND_CATEGORIES:
        planned = plan.allocations.get(cat, 0.0)
        actual = sum(e["spent"].get(cat, 0) for e in entries) / months
        variance[cat] = {"planned": round(planned, 2), "actual": round(actual, 2), "difference": round(actual - planned, 2)}

    return {
        "months_logged": months,
        "emergency_chance": round(chance * 100, 1),
        "emergency_cost": round(cost, 2),
        "adherence": round(adherence * 100, 1),
        "variance": variance,
        "raw_chance": chance,
        "raw_adherence": adherence,
    }


# Same practice loop as rl.train_agent, but with the student's own odds, bill size and saving habits.
def train_personal_agent(profile, plans, chance, cost, adherence, episodes=8000, seed=441):
    rng = Random(seed)
    q_values = defaultdict(lambda: [0.0] * len(plans))
    actions = range(len(plans))
    learning_rate, discount, exploration = 0.1, 0.95, 0.2

    for _ in range(episodes):
        balance = rng.choice((profile.starting_cash, rl.reserve_goal(profile)))
        for month in range(1, profile.semester_months + 1):
            scores = q_values[rl.state_for(month, balance)]
            action = rng.choice(actions) if rng.random() < exploration else scores.index(max(scores))
            emergency = cost if rng.random() < chance else 0
            plan = plans[action]
            balance += plan.allocations["savings"] * adherence
            shortfall = max(0, emergency - balance)
            balance = max(0, balance - emergency)
            reward = rl.calculate_reward(
                profile, plan.allocations["personal"],
                shortfall, balance, month
            )
            
            target = reward
            
            if month < profile.semester_months:
                target += discount * max(
                    q_values[rl.state_for(month + 1, balance)]
                )
            scores[action] += learning_rate * (target - scores[action])
    return q_values


# Replays the months the student actually lived through as extra Q-learning updates.
def replay_real_months(q_values, plans, profile, entries):
    transitions = []
    balance = profile.starting_cash
    for entry in entries:
        state = rl.state_for(entry["month"], balance)
        action = min(range(len(plans)), key=lambda i: abs(plans[i].allocations["savings"] - entry["saved"]))
        balance += entry["saved"]
        shortfall = max(0, entry["emergency"] - balance)
        balance = max(0, balance - entry["emergency"])
        reward = rl.calculate_reward(
            profile, entry["spent"].get("personal", 0),
            shortfall, balance, entry["month"]
        )
        last = entry["month"] >= profile.semester_months
        transitions.append((state, action, reward, entry["month"], balance, last))

    for _ in range(REPLAY_ROUNDS):
        for state, action, reward, month, next_balance, last in transitions:
            target = reward
            
            if not last:
                target += 0.95 * max(
                    q_values[rl.state_for(month + 1, next_balance)]
                )
            scores = q_values[state]
            scores[action] += 0.3 * (target - scores[action])
    return balance


def personalize(payload):
    inputs = clean_inputs(payload.get("inputs"))
    try:
        trained = train(inputs)
    except ValueError as error:
        return {"ok": False, "message": str(error)}
    profile = trained.profile
    entries = [e for e in load_entries() if e["month"] <= profile.semester_months]
    if not entries:
        return {"ok": False, "message": "Log at least one month of spending first."}

    found = habits(entries, trained.best_plan, profile)
    chance, adherence = found.pop("raw_chance"), found.pop("raw_adherence")
    cost = found["emergency_cost"]

    q_personal = train_personal_agent(profile, trained.plans, chance, cost, adherence)
    balance = replay_real_months(q_personal, trained.plans, profile, entries)
    finished = entries[-1]["month"] >= profile.semester_months
    next_month = 1 if finished else entries[-1]["month"] + 1

    def as_lived(choose):
        def wrapped(month, bal):
            plan = choose(month, bal)
            allocations = plan.allocations.copy()
            kept = allocations["savings"] * adherence
            allocations["personal"] = allocations.get("personal", 0) + allocations["savings"] - kept
            allocations["savings"] = kept
            return BudgetPlan(allocations)
        return wrapped

    default_choose = lambda m, b: rl.recommended_plan(trained.q_values, trained.plans, m, b)
    personal_choose = lambda m, b: rl.recommended_plan(q_personal, trained.plans, m, b)
    default_mc = monte_carlo(as_lived(default_choose), profile, runs=1500, cost=cost, chance=chance, seed=5)
    personal_mc = monte_carlo(as_lived(personal_choose), profile, runs=1500, cost=cost, chance=chance, seed=5)

    before = default_choose(next_month, balance)
    after = personal_choose(next_month, balance)

    notes = [
        f"You logged {len(entries)} month{'s' if len(entries) != 1 else ''}. Your surprise-bill chance is now "
        f"estimated at {found['emergency_chance']}% a month (default {int(rl.EMERGENCY_CHANCE * 100)}%) with an "
        f"average bill of {money(cost)} (default {money(rl.EMERGENCY_COST)}).",
        f"You saved {found['adherence']}% of what the plan asked for, so the retrained agent expects that "
        f"much of each savings deposit to actually reach your account.",
    ]
    over = [(cat, v["difference"]) for cat, v in found["variance"].items() if v["difference"] > 5]
    if over:
        notes.append("You spent more than planned on " +
                     ", ".join(f"{cat} (+{money(diff)}/month)" for cat, diff in over) + ".")
    if after.allocations["savings"] > before.allocations["savings"]:
        notes.append(f"Based on your habits the agent now recommends saving more next month: "
                     f"{money(after.allocations['savings'])} instead of {money(before.allocations['savings'])}.")
    elif after.allocations["savings"] < before.allocations["savings"]:
        notes.append(f"Your real months went better than expected, so the agent now lets you spend more next month: "
                     f"{money(after.allocations['personal'])} instead of {money(before.allocations['personal'])}.")
    else:
        if after.allocations["savings"] >= max(p.allocations["savings"] for p in trained.plans):
            notes.append("The recommendation stays the same: the agent already suggests saving as much as possible, "
                         "and your habits give it no reason to relax that.")
        else:
            notes.append("Your habits don't change the best choice for next month, so the recommendation stays the same.")

    return {
        "ok": True,
        "habits": found,
        "current_balance": round(balance, 2),
        "next_month": next_month,
        "semester_finished": finished,
        "before": {"saved": round(before.allocations["savings"], 2), "personal": round(before.allocations["personal"], 2),
                   "survival": default_mc["survival"], "median_ending": default_mc["median_ending"]},
        "after": {"saved": round(after.allocations["savings"], 2), "personal": round(after.allocations["personal"], 2),
                  "survival": personal_mc["survival"], "median_ending": personal_mc["median_ending"]},
        "notes": notes,
        "label": STRATEGY_LABELS["rl"],
    }
