#!/usr/bin/env python3
"""
Standalone stdin->stdout wrapper for python-jobspy.
Reads a single JSON object from stdin and writes a JSON object to stdout:
{ "jobs": [ ... ] }
"""
import json
import math
import sys


def clean_val(val):
    if val is None:
        return ""
    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
        return None
    if hasattr(val, "isoformat"):
        return val.isoformat()
    s = str(val)
    if s in ("nan", "NaN", "NaT", "None"):
        return ""
    return val


def main():
    try:
        raw = sys.stdin.read()
        req = json.loads(raw or "{}")
    except Exception as exc:
        print(json.dumps({"error": f"Invalid JSON input: {exc}", "jobs": []}))
        sys.exit(1)

    site_names = req.get("site_names") or ["indeed", "glassdoor"]
    search_term = str(req.get("search_term") or "").strip()
    location = str(req.get("location") or "").strip()
    country_indeed = str(req.get("country_indeed") or "United Kingdom").strip()
    results_wanted = int(req.get("results_wanted") or 8)
    hours_old = int(req.get("hours_old") or 72)

    if not search_term:
        print(json.dumps({"error": "search_term is required", "jobs": []}))
        sys.exit(1)

    try:
        from jobspy import scrape_jobs
    except Exception as exc:
        print(json.dumps({"error": f"python-jobspy is not available: {exc}", "jobs": []}))
        sys.exit(1)

    try:
        df = scrape_jobs(
            site_name=site_names,
            search_term=search_term,
            location=location,
            results_wanted=max(1, min(results_wanted, 25)),
            hours_old=max(1, min(hours_old, 720)),
            country_indeed=country_indeed,
            linkedin_fetch_description=True,
            verbose=0,
        )
    except Exception as exc:
        print(json.dumps({"error": str(exc), "jobs": []}))
        sys.exit(0)

    records = []
    if df is not None and not df.empty:
        for _, row in df.iterrows():
            rec = {}
            for col in df.columns:
                rec[str(col)] = clean_val(row[col])
            records.append(rec)

    print(json.dumps({"jobs": records}, default=str))


if __name__ == "__main__":
    main()
