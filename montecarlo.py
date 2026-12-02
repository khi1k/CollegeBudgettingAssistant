#montecarlo is used for advanced risk analysis, as well as  monte carlo simulations

import statistics
from random import Random
from data_models import UserProfile, BudgetPlan
from reinforcement_learning import apply_month

#Simulation of real world emergencies with their corresponding costs and chances of occuring
MINOR_EMERGENCY_CHANCE = 0.15
MINOR_EMERGENCY_COST = 50.0

MODERATE_EMERGENCY_CHANCE = 0.10
MODERATE_EMERGENCY_COST = 150.0

MAJOR_EMERGENCY_CHANCE = 0.03
MAJOR_EMERGENCY_COST = 500.0



#Calculates how many months a user can survive if their stream of income comes to a stop (assuming student actually follows the strict budget)
def calculate_time_to_broke(budget, user_profile):
    initial_cash_pool = user_profile.starting_cash + user_profile.lump_sum_aid

    #only will take money from places that arent the savings, since those are the last resort
    savings_amt = budget.allocations.get("savings", 0.0)
    monthly_outflow = budget.total_allocated - savings_amt

    if monthly_outflow <= 0:
        return float('inf')

    months = initial_cash_pool / monthly_outflow
    return round(months, 2)



#Generates a limited list of random emergencies so they can be used to test the GA and RL algorithms using the same scenarios for both for fairness
def generate_scenarios(profile, num_scenarios, seed=2026):
    rng = Random(seed)
    scenarios = []

    for _ in range(num_scenarios):
        semester_bills = []
        for _ in range(profile.semester_months):
            roll = rng.random()

            #major emergency rng
            if roll < MAJOR_EMERGENCY_CHANCE:
                semester_bills.append(MAJOR_EMERGENCY_COST)
            #moderate emergency rng
            elif roll < (MAJOR_EMERGENCY_CHANCE + MODERATE_EMERGENCY_CHANCE):
                semester_bills.append(MODERATE_EMERGENCY_COST)
            #minor emergency rng
            elif roll < (MAJOR_EMERGENCY_CHANCE + MODERATE_EMERGENCY_CHANCE + MINOR_EMERGENCY_CHANCE):
                semester_bills.append(MINOR_EMERGENCY_COST)
            else:
                semester_bills.append(0.0)

        scenarios.append(semester_bills)
    return scenarios





#runs a semester simulation for a given strat, will return the final balance, total unpaid bills, and the month the budget fails if applicable
def _run_single_semester(strategy_func, profile, bills, what_if_shock):
    balance = profile.starting_cash
    semester_shortfall = 0.0
    failed_month = None

    for month, emergency in enumerate(bills, start=1):
        plan = strategy_func(month, balance)
        if what_if_shock and what_if_shock.get("month") == month:
            emergency += what_if_shock.get("amount", 0.0)
        balance, shortfall = apply_month(balance, plan, emergency)

        if shortfall > 0 and failed_month is None:
            failed_month = month


        semester_shortfall += shortfall

    return {
        "final_balance": balance,
        "total_shortfall": semester_shortfall,
        "failed_month": failed_month
    }


#Runs a strategy across all available scenarios and groups the data
def simulate_strategy(strategy_func, profile, scenarios, what_if_shock=None):
    survived_count = 0
    all_shortfalls = []
    all_final_balances = []
    failure_months = []
    for bills in scenarios:
        result = _run_single_semester(strategy_func, profile, bills, what_if_shock)

        if result["total_shortfall"] == 0:
            survived_count += 1

        all_shortfalls.append(result["total_shortfall"])
        all_final_balances.append(result["final_balance"])



        if result["failed_month"]:
            failure_months.append(result["failed_month"])

    num_sims = len(scenarios)

    survival_rate = (survived_count / num_sims) * 100
    avg_savings = statistics.mean(all_final_balances) if all_final_balances else 0.0
    worst_case = min(all_final_balances) if all_final_balances else 0.0
    best_case = max(all_final_balances) if all_final_balances else 0.0

    #finds month with the most failures
    most_dangerous_month = None
    if failure_months:
        most_dangerous_month = max(set(failure_months), key=failure_months.count)

    return {
        "survival_rate": round(survival_rate, 2),
        "avg_shortfall": round(statistics.mean(all_shortfalls), 2),
        "avg_savings_left": round(avg_savings, 2),
        "worst_case_savings": round(worst_case, 2),
        "best_case_savings": round(best_case, 2),
        "most_dangerous_month": most_dangerous_month
    }


#generates a natural language explanation of WHY the AI recommends a certain budget.
#Helps with one of our goals of "Show the reasoning behind budget suggestions, building trust with users"
def generate_risk_report(results, recommended_monthly_savings):
    survival = results["survival_rate"]
    worst_case = results["worst_case_savings"]
    dangerous_month = results["most_dangerous_month"]
    report = ""

    #Analysis
    if survival >= 95.0:
        report += f"Excellent, This budget survives {survival}% of simulated semesters"
    elif survival >= 80.0:
        report += f"Moderate Risk -  This budget survives {survival}% of simulated semesters"
    else:
        report += f"High Risk -  This budget only survives {survival}% of simulated semesters"

    #Worst Case scenario Analysis
    if worst_case < 0:
        report += f"In the worst-case scenario, you would end the semester with a ${abs(worst_case):.2f} shortfall "

    #Dangerous Month of failure Analysis
    if dangerous_month:
        report += f"Month {dangerous_month} is historically the most dangerous month for your budget "

    #Final reccomendations
    if survival < 90.0:
        report += f"\n\nRecommendation -  The AI suggests increasing your monthly savings by ${recommended_monthly_savings:.2f} to build a stronger emergency buffer and push your survival rate above 95%"
    else:
        report += f"\n\nRecommendation -  Your budget is highly resilient. You are safe to continue saving ${recommended_monthly_savings:.2f} per month"

    return report