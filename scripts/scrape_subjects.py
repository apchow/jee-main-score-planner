#!/usr/bin/env python3
"""Import PW's exact indicative 2026 January 21 subject threshold rows.

Only the two published shifts and six exact percentile tiers are included.
These are unofficial subject-wise estimates, not candidate observations or
official NTA conversions. No values are inferred for other shifts.
"""
from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
SOURCE = "https://www.pw.live/news/jee-mains-marks-vs-percentile-2026-subject-wise"
HEADER = [
    "year", "session", "exam_date", "shift", "score_type", "raw_marks",
    "percentile", "source", "source_quality", "scoring_scheme_id",
    "observation_kind",
]
# Subject -> percentile -> (January 21 Shift 1, January 21 Shift 2).
TABLES = {
    "physics": {
        99: (70, 74), 98: (62, 67), 97: (58, 63),
        96: (53, 58), 95: (49, 54), 90: (37, 39),
    },
    "chemistry": {
        99: (63, 66), 98: (59, 60), 97: (52, 54),
        96: (50, 51), 95: (47, 46), 90: (37, 36),
    },
    "mathematics": {
        99: (48, 47), 98: (40, 36), 97: (36, 32),
        96: (33, 28), 95: (30, 24), 90: (22, 18),
    },
}
SHIFTS = [("2026-01-21-S1", 0), ("2026-01-21-S2", 1)]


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


def coverage(rows: list[list[object]]) -> dict[str, dict[str, object]]:
    result: dict[str, dict[str, object]] = {}
    for row in rows:
        key = f"{row[0]}-{row[1]}-{row[4]}"
        entry = result.setdefault(key, {"shifts": set(), "observations": 0, "percentile_min": 100, "percentile_max": 0})
        entry["shifts"].add(row[3])  # type: ignore[union-attr]
        entry["observations"] = int(entry["observations"]) + 1
        entry["percentile_min"] = min(float(entry["percentile_min"]), float(row[6]))
        entry["percentile_max"] = max(float(entry["percentile_max"]), float(row[6]))
    for entry in result.values():
        entry["shifts"] = len(entry["shifts"])  # type: ignore[arg-type]
    return result


def main() -> None:
    rows: list[list[object]] = []
    for score_type, table in TABLES.items():
        for percentile, marks in table.items():
            for shift, index in SHIFTS:
                rows.append([
                    2026, "January", "2026-01-21", shift, score_type, marks[index], percentile,
                    SOURCE, "unofficial", "jee_main_paper1_subject_v1", "unofficial_estimate",
                ])
    if len(rows) != 36 or len({(row[4], row[3]) for row in rows}) != 6:
        raise ValueError("Unexpected subject coverage")

    write_rows(DATA / "real-observations-subjects-raw.csv", rows)
    write_rows(DATA / "real-observations-subjects.csv", rows)

    existing_raw = read_rows(DATA / "real-observations-historical-raw.csv")
    existing_filtered = read_rows(DATA / "real-observations-historical.csv")
    new_rows = [[str(value) for value in row] for row in rows]
    combined_raw = existing_raw + new_rows
    combined_filtered = existing_filtered + new_rows
    write_rows(DATA / "real-observations-subjects-combined-raw.csv", combined_raw)
    write_rows(DATA / "real-observations-subjects-combined.csv", combined_filtered)

    old_manifest = json.loads((DATA / "source-manifest-historical.json").read_text(encoding="utf-8"))
    manifest = {
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
        "dataset": "Unofficial historical thresholds from 2020 January, 2023 January, 2025, and 2026, plus limited 2026 January 21 subject-wise estimates; not candidate-level observations or official NTA curves",
        "raw_rows": len(combined_raw),
        "rows": len(combined_filtered),
        "exclusion_row_basis": "source_file and physical row; header is row 1",
        "exclusions": list(old_manifest.get("exclusions", [])),
        "coverage": coverage(combined_filtered),
        "sources": list(old_manifest.get("sources", [])) + [
            {
                "url": SOURCE,
                "coverage": "2026 January 21 Shift 1 and Shift 2; Physics, Chemistry, and Mathematics; six exact percentile tiers per subject/shift",
                "quality": "third-party indicative subject-wise estimates; unofficial; limited to two shifts",
            }
        ],
        "subject_limitations": "Subject rows cover only 2026 January 21 S1/S2 and percentiles 90–99. They do not cover other shifts or years. Subject percentiles must never be averaged to estimate total percentile.",
        "excluded": list(old_manifest.get("excluded", [])) + [
            "No subject-wise values are inferred for shifts or years absent from the PW table",
        ],
    }
    (DATA / "source-manifest-subjects.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "subject_rows": len(rows),
        "combined_raw_rows": len(combined_raw),
        "combined_rows": len(combined_filtered),
        "coverage": manifest["coverage"],
    }, indent=2))


if __name__ == "__main__":
    main()
