# CBA: web interface for the College Budgeting Assistant.
# Run:  python app.py   then open http://127.0.0.1:5000

from flask import Flask, jsonify, render_template, request

import analysis
import personalization

app = Flask(__name__)

PAGES = [
    ("dashboard", "/", "Dashboard"),
    ("emergency", "/emergency", "Emergency Simulator"),
    ("tracker", "/tracker", "Monthly Tracker"),
    ("about", "/about", "About Me / How It Works"),
]


def page(template, active):
    return render_template(template, pages=PAGES, active=active)


@app.route("/")
def dashboard():
    return page("dashboard.html", "dashboard")


@app.route("/emergency")
def emergency():
    return page("emergency.html", "emergency")


@app.route("/tracker")
def tracker():
    return page("tracker.html", "tracker")


@app.route("/about")
def about():
    return page("about.html", "about")


@app.post("/api/optimize")
def api_optimize():
    return jsonify(analysis.optimize(request.get_json(silent=True)))


@app.post("/api/emergency")
def api_emergency():
    return jsonify(analysis.emergency_simulation(request.get_json(silent=True) or {}))


@app.get("/api/tracker")
def api_tracker_list():
    return jsonify(personalization.load_entries())


@app.post("/api/tracker")
def api_tracker_add():
    return jsonify(personalization.save_entry(request.get_json(silent=True)))


@app.delete("/api/tracker/<entry_id>")
def api_tracker_delete(entry_id):
    return jsonify(personalization.delete_entry(entry_id))


@app.delete("/api/tracker")
def api_tracker_clear():
    return jsonify(personalization.clear_entries())


@app.post("/api/personalize")
def api_personalize():
    return jsonify(personalization.personalize(request.get_json(silent=True) or {}))


if __name__ == "__main__":
    app.run(debug=True)
