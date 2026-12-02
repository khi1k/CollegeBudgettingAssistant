# CBA: College Budgeting Assistant

Web interface for the College Budgeting Assistant. It runs the four Python modules directly:
`data_models.py`, `constraint_satisfaction.py`, `genetic_algorithm.py` and `reinforcement_learning.py`.

## Run it

```
pip install -r requirements.txt
python app.py
```

Then open http://127.0.0.1:5000 in your browser.

## Pages (hamburger menu, top right)

- **Dashboard**: enter income, aid and expenses in the left sidebar and press **Run optimizer**.
  It shows income, the Monte Carlo survival rating, financial cushion time, genetic algorithm and
  Q-learning results, and a risk report with recommendations.
- **Emergency Simulator**: add planned emergencies, wage loss and random-bill odds, and see how each budget holds up.
- **Monthly Tracker**: log what you actually spent and saved. **Personalize** retrains Q-learning on your habits.
- **About Me / How It Works**: project description. Edit the "About me" card in `templates/about.html`.

## Files added for the web app

| File | Purpose |
|---|---|
| `app.py` | Flask routes and JSON API |
| `analysis.py` | Builds the profile, trains both AIs, Monte Carlo tests, cushion, risk report, emergency simulator |
| `personalization.py` | Tracker storage (`data/tracker.json`) and Q-learning retraining on real spending |
| `templates/`, `static/` | Pages, styles, charts (plain JavaScript + SVG, no internet needed) |

The four original modules are used as they are; the web files only import them.

Your sidebar inputs and last results are saved in your browser. Tracker logs are saved in `data/tracker.json`.
