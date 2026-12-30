#!/usr/bin/env python3
"""Collect public predictor-tool tables without inventing missing observations.

The 2023 January structured transcription is checked against the Rankers PDF
 during development. Only exact numeric points are exported. Contradictory
 duplicate mark/percentile points are retained in the raw snapshot but excluded
 from the publishable snapshot. No candidate identifiers are collected.
"""
from __future__ import annotations

import csv
import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
HEADER = [
    "year", "session", "exam_date", "shift", "score_type", "raw_marks",
    "percentile", "source", "source_quality", "scoring_scheme_id",
    "observation_kind",
]
RANKERS_2023_PDF = "https://myrankers.com/wp-content/uploads/2023/02/JAN-ATTEMPT-mark-vs-percentile.pdf"
ADITYA_2023_JSON = "https://raw.githubusercontent.com/AdityaOnam/jee-percentile-predictor/main/data/percentiles/jee-main-2023-january-percentiles.json"
ADITYA_REPO = "https://github.com/AdityaOnam/jee-percentile-predictor"


def fetch_json(url: str) -> object:
    request = urllib.request.Request(url, headers={"User-Agent": "JEEPlannerResearch/1.0"})
    with urllib.request.urlopen(request, timeout=45) as response:
        return json.loads(response.read().decode("utf-8"))


def read_rows(path: Path) -> list[list[str]]:
    with path.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.reader(handle))
    if not rows or rows[0] != HEADER:
        raise ValueError(f"Unexpected CSV header in {path}")
    return rows[1:]


def write_rows(path: Path, rows: list[list[object]]) -> None:
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(HEADER)
        writer.writerows(rows)


def rows_2023() -> list[list[object]]:
    payload = fetch_json(ADITYA_2023_JSON)
    if not isinstance(payload, dict) or payload.get("year") != 2023 or payload.get("session") != "January":
        raise ValueError("Unexpected 2023 source payload")
    shifts = payload.get("shifts")
    if not isinstance(shifts, list) or len(shifts) != 12:
        raise ValueError("Expected 12 January 2023 shifts")
    rows: list[list[object]] = []
    for shift in shifts:
        date = str(shift["date"])
        session_time = str(shift["session_time"])
        if session_time not in {"Shift 1", "Shift 2"}:
            raise ValueError(f"Unsupported session time: {session_time}")
        shift_id = f"{date}-S{1 if session_time == 'Shift 1' else 2}"
        curve = shift.get("percentile_curve")
        if not isinstance(curve, list) or len(curve) != 8:
            raise ValueError(f"Expected eight points for {shift_id}")
        for point in curve:
            marks = point["raw_score"]
            percentile = point["percentile"]
            if not isinstance(marks, int) or not isinstance(percentile, (int, float)):
                raise ValueError(f"Non-numeric point for {shift_id}")
            rows.append([
                2023, "January", date, shift_id, "total", marks, percentile,
                RANKERS_2023_PDF, "unofficial", "jee_main_paper1_total_v1",
                "unofficial_estimate",
            ])
    if len(rows) != 96:
        raise ValueError(f"Expected 96 raw observations, got {len(rows)}")
    return rows


def exclude_contradictions(rows: list[list[object]]) -> tuple[list[list[object]], list[dict[str, object]]]:
    """Exclude every row involved in a conflicting duplicate mark point.

    Keeping one of two contradictory values would silently choose a curve.
    The raw file preserves all rows for manual review.
    """
    groups: dict[tuple[object, ...], list[tuple[int, list[object]]]] = {}
    for row_number, row in enumerate(rows, start=2):
        key = (row[0], row[1], row[3], row[4], row[9], row[5])
        groups.setdefault(key, []).append((row_number, row))
    excluded_rows: set[int] = set()
    exclusions: list[dict[str, object]] = []
    for key, entries in groups.items():
        percentiles = {float(entry[1][6]) for entry in entries}
        if len(entries) > 1 and len(percentiles) > 1:
            for row_number, row in entries:
                excluded_rows.add(row_number)
                exclusions.append({
                    "source_file": "real-observations-2023-raw.csv",
                    "row": row_number,
                    "reason": "Contradictory percentile for duplicate raw mark within shift; both rows excluded",
                    "year": row[0],
                    "session": row[1],
                    "shift": row[3],
                    "raw_marks": row[5],
                    "percentile": row[6],
                })
        elif len(entries) > 1:
            # The CSV validator rejects duplicate points even when identical.
            for row_number, _ in entries[1:]:
                excluded_rows.add(row_number)
                exclusions.append({
                    "source_file": "real-observations-2023-raw.csv",
                    "row": row_number,
                    "reason": "Duplicate observation excluded",
                })
    kept = [row for row_number, row in enumerate(rows, start=2) if row_number not in excluded_rows]
    return kept, exclusions


def coverage(rows: list[list[object]]) -> dict[str, dict[str, object]]:
    result: dict[str, dict[str, object]] = {}
    for row in rows:
        key = f"{row[0]}-{row[1]}"
        entry = result.setdefault(key, {"shifts": set(), "observations": 0, "percentile_min": 100, "percentile_max": 0})
        entry["shifts"].add(row[3])  # type: ignore[union-attr]
        entry["observations"] = int(entry["observations"]) + 1
        entry["percentile_min"] = min(float(entry["percentile_min"]), float(row[6]))
        entry["percentile_max"] = max(float(entry["percentile_max"]), float(row[6]))
    for entry in result.values():
        entry["shifts"] = len(entry["shifts"])  # type: ignore[arg-type]
    return result


def main() -> None:
    raw_2023 = rows_2023()
    filtered_2023, new_exclusions = exclude_contradictions(raw_2023)
    if len(filtered_2023) != 92 or len({row[3] for row in filtered_2023}) != 12:
        raise ValueError("Unexpected filtered 2023 coverage")

    existing_raw = read_rows(DATA / "real-observations-raw.csv")
    existing_filtered = read_rows(DATA / "real-observations.csv")
    expanded_raw = existing_raw + [[str(value) for value in row] for row in raw_2023]
    expanded_filtered = existing_filtered + [[str(value) for value in row] for row in filtered_2023]
    write_rows(DATA / "real-observations-2023-raw.csv", raw_2023)
    write_rows(DATA / "real-observations-2023.csv", filtered_2023)
    write_rows(DATA / "real-observations-expanded-raw.csv", expanded_raw)
    write_rows(DATA / "real-observations-expanded.csv", expanded_filtered)

    old_manifest = json.loads((DATA / "source-manifest.json").read_text(encoding="utf-8"))
    old_exclusions = old_manifest.get("exclusions", [])
    for exclusion in old_exclusions:
        exclusion.setdefault("source_file", "real-observations-raw.csv")
    manifest = {
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
        "dataset": "Unofficial historical thresholds from 2023 January, 2025, and 2026; mixed third-party and model-based sources; not candidate-level observations or official NTA curves",
        "raw_rows": len(expanded_raw),
        "rows": len(expanded_filtered),
        "exclusion_row_basis": "source_file and physical row; header is row 1",
        "exclusions": list(old_exclusions) + new_exclusions,
        "coverage": coverage(expanded_filtered),
        "sources": list(old_manifest.get("sources", [])) + [
            {
                "url": RANKERS_2023_PDF,
                "coverage": "2023 January shift-wise published table, 12 shifts and eight percentile tiers",
                "quality": "third-party coaching table; unofficial",
            },
            {
                "url": ADITYA_2023_JSON,
                "coverage": "Structured transcription cross-checked against the Rankers PDF",
                "quality": "community transcription; unofficial",
            },
        ],
        "excluded": [
            "Range-valued cells and summary rows; no midpoint imputation",
            "Synthetic/model-generated curves and candidate-level identifiers",
            "Contradictory duplicate mark/percentile points are excluded from the publishable snapshot",
            "2017–2022, 2023 April, and 2024 remain uncovered because no verifiable shift-wise matched tables were found",
            "Predictor-tool interpolations are research references, not historical observations",
        ],
    }
    (DATA / "source-manifest-expanded.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    inventory = [
        {"tool": "JeePredictor 2026", "url": "https://jeepredictor.in/articles/jee-mains-marks-vs-percentile-vs-rank-2026", "finding": "April shift matrix; model-based and conflicting with other sources", "disposition": "Existing rows remain labeled unofficial; no new values merged"},
        {"tool": "GetMyUni 2022", "url": "https://www.getmyuni.com/articles/jee-main-2022-marks-vs-percentile", "finding": "National mark bins and percentile ranges, not shift-wise points", "disposition": "Rejected for shift training"},
        {"tool": "CollegeDekho 2024", "url": "https://www.collegedekho.com/news/jee-main-percentile-score-january-2024-49277/", "finding": "Expected ranges rather than exact shift-level observations", "disposition": "Rejected for shift training"},
        {"tool": "AdityaOnam predictor repository", "url": ADITYA_REPO, "finding": "2023 January transcription matches Rankers PDF; other curves include community/model estimates", "disposition": "Only cross-checked 2023 January points imported"},
        {"tool": "SrijanDS rank predictor", "url": "https://github.com/SrijanDS/rank_predictor", "finding": "301 rows explicitly described as estimates by difficulty", "disposition": "Rejected as historical observations"},
        {"tool": "Manthanshah JEE percentile", "url": "https://github.com/manthanshah2502-jpg/Jee-percentile-", "finding": "2025/2026 thresholds with linear interpolation and conflicting April values", "disposition": "Not merged"},
        {"tool": "okkaayyush 2026 predictor", "url": "https://github.com/okkaayyush/jee-main-2026-percentile-predictor", "finding": "Hardcoded base curve and shift adjustments", "disposition": "Rejected as generated data"},
        {"tool": "Ayushk4043 rank predictor", "url": "https://github.com/Ayushk4043/Jee-mains-rank-predictor", "finding": "2017/2018 marks and ranks without percentile, session, or shift fields", "disposition": "Rejected for matched-curve training"},
        {"tool": "Anshika marks-vs-percentile", "url": "https://github.com/anshika110922/JEE_MAIN_MARKS_VS_PERCENTILE", "finding": "Workbook has marks and percentile but no year, session, shift, or provenance", "disposition": "Rejected for shift training"},
        {"tool": "Vaibhav rank/percentile predictor", "url": "https://github.com/Vaibhav-801/JEE-rank-and-percentile-predictor", "finding": "Model depends on an unavailable local training CSV", "disposition": "Rejected; no raw dataset available"},
        {"tool": "Piyush percentile predictor", "url": "https://github.com/Piyush2102/PercentilePredictorJEE", "finding": "Hardcoded approximation formula", "disposition": "Rejected as generated data"},
        {"tool": "Sri Chaitanya 2020 January", "url": "https://static.collegedekho.com/media/django-summernote/2020-03-17/2370b54b-dc88-466f-9bb3-eac9bcfca40a.pdf", "finding": "Six January shifts with exact numeric mark thresholds from 60 through 100 percentile; blank cells and percentage rows excluded", "disposition": "93 unofficial threshold rows imported in published-2020-2026-v3 and later versions"},
        {"tool": "PW 2026 subject-wise", "url": "https://www.pw.live/news/jee-mains-marks-vs-percentile-2026-subject-wise", "finding": "Physics, Chemistry, and Mathematics estimates for January 21 S1/S2 at six percentile tiers", "disposition": "36 unofficial rows imported with explicit two-shift coverage in published-2020-2026-v4"},
        {"tool": "Scribd 2022 June table", "url": "https://www.scribd.com/document/617261431/JEEMAIN-2022-MARKS-VS-PERCENTILES", "finding": "Readable June Session 1 shift table, but not a January or April session", "disposition": "Not imported; session was not relabeled to fit the predictor"},
    ]
    (DATA / "predictor-source-inventory.json").write_text(json.dumps(inventory, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"raw_rows": len(expanded_raw), "rows": len(expanded_filtered), "coverage": manifest["coverage"], "new_exclusions": len(new_exclusions)}, indent=2))


if __name__ == "__main__":
    main()
