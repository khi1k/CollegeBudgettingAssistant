# CollegeBudgettingAssistant - Student Financial Budgeting Assistant

CollegeTrack is a full-stack web application designed to help college students manage their finances across a semester. Unlike traditional budgeting apps that simply track past expenses, CollegeTrack uses a pipeline of Artificial Intelligence algorithms to simulate future emergencies, optimize budget plans, and adapt to a student's real-world spending habits.

The project was built as the final project requirement for CMPSC 441: Artificial Intelligence.

## Core Features

*   **Semester View:** Automatically prorates lump-sum financial aid (refunds, scholarships) across the number of months in the semester to prevent early overspending.
*   **Lifestyle Personalization:** Allows users to set hard rules (rent, tuition) and soft rules (minimum food budget, maximum fun money).
*   **AI Optimization (GA vs. RL):** Generates a mathematically optimized static budget (Genetic Algorithm) and a dynamic, adaptive budget (Q-Learning) for side-by-side comparison.
*   **Emergency Simulator:** A "What-If" tool that lets users inject custom financial shocks (e.g., a $600 car repair in Month 2) and instantly see how it affects their survival rate.
*   **Online Learning (Monthly Tracker):** Users log their actual monthly spending. The system calculates their real emergency probability and retrains the Q-Learning agent in real-time.
*   **Explainability (Risk Report):** Translates complex Monte Carlo math into plain-English recommendations (e.g., *"Month 2 is dangerous. Save $30 more to reach 99% survival."*).

## System Architecture

The backend is built in Python using Flask. It operates as a modular pipeline orchestrated by `analysis.py`:

1.  **Data Models (`data_models.py`):** Defines the shared `UserProfile` and `BudgetPlan` structures used across all algorithms.
2.  **Constraint Satisfaction (`constraint_satisfaction.py`):** Validates budgets against hard and soft rules. Generates a guaranteed-valid starting seed for the AI.
3.  **Genetic Algorithm (`genetic_algorithm.py`):** Evolves 40 budgets over 60 generations to maximize savings. Every mutated child is "repaired" to ensure it passes the CSP rules.
4.  **Reinforcement Learning (`reinforcement_learning.py`):** A Q-Learning agent trained on 8,000 simulated semesters. It learns to dynamically adjust budget plans based on the current month and savings balance.
5.  **Monte Carlo Simulation (`montecarlo.py`):** The stress tester. Runs 2,000 simulated semesters with randomized emergencies (15% minor, 10% moderate, 3% major) to calculate Survival Rates and Time-to-Broke.
6.  **Personalization (`personalization.py`):** Handles the logic for retraining the RL agent based on user inputs from the Monthly Tracker.

**Frontend:** Built with HTML, CSS, and vanilla JavaScript. The charts (line charts, bar charts, split bars) are custom-built using raw SVG generation in `static/js/common.js` without relying on heavy external libraries like Chart.js.

## File Structure

```
CollegeBudgetingAssistant/
│
├── app.py                     # Main Flask application and API routes
├── analysis.py                # Orchestrates the AI pipeline and builds the Risk Report
├── personalization.py         # Handles Online Learning retraining logic
│
├── data_models.py             # Shared data structures (UserProfile, BudgetPlan)
├── constraint_satisfaction.py # CSP validation rules
├── genetic_algorithm.py       # GA optimization logic
├── reinforcement_learning.py  # Q-Learning agent
├── montecarlo.py              # Monte Carlo stress-testing engine
│
├── static/
│   ├── css/style.css          # Main stylesheet
│   └── js/
│       ├── common.js          # Shared SVG charting and API helpers
│       ├── dashboard.js       # Logic for the main optimizer page
│       ├── emergency.js       # Logic for the emergency simulator
│       └── tracker.js         # Logic for the monthly tracker
│
├── templates/                 # Jinja2 HTML templates
│   ├── base.html              # Base layout with navigation
│   ├── dashboard.html         # Main dashboard page
│   ├── emergency.html         # Emergency simulator page
│   ├── tracker.html           # Monthly tracker page
│   └── about.html             # Project documentation page
│
└── requirements.txt           # Python dependencies
```

## Installation & Usage

1. **Clone the repository:**
   ```
   git clone https://github.com/khi1k/CollegeBudgettingAssistant.git
   cd CollegeBudgettingAssistant
   ```

2. **Create and activate a virtual environment:**
   ```
   python -m venv venv
   source venv/bin/activate  # On Windows use `venv\Scripts\activate`
   ```

3. **Install dependencies:**
   ```
   pip install -r requirements.txt
   ```

4. **Run the application:**
   ```
   python app.py
   ```

5. **View in browser:**
   Open `http://127.0.0.1:5000` in your web browser.

## Team Contributions

*   **Mekhi Saunders:** Data Models, Constraint Satisfaction Problem (CSP), Monte Carlo Simulation, Report/Slides.
*   **Michael Calle:** Genetic Algorithm, Personalization logic, UI Frontend.
*   **Earl Hibbs:** Reinforcement Learning (Q-Learning), UI Polish.
