#!/usr/bin/env python3
"""Export the verified Sri Chaitanya 2020 January shift threshold table.

The source PDF was visually checked against its text layer. It contains two
slots on each of 07, 08, and 09 January 2020. Only numeric mark rows are
imported. The separate '%' rows and blank cells are not observations and are
not converted into values. Percentile labels are source thresholds (>= except
for 100), so every row remains an unofficial aggregate estimate.
"""
from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
SOURCE = "https://static.collegedekho.com/media/django-summernote/2020-03-17/2370b54b-dc88-466f-9bb3-eac9bcfca40a.pdf"
SOURCE_SHA256 = "dd6dc0ce4a0b496b0e7d7141a1f5bbeb264162b089658708d6fba022e27be380"
HEADER = [
    "year", "session", "exam_date", "shift", "score_type", "raw_marks",
    "percentile", "source", "source_quality", "scoring_scheme_id",
    "observation_kind",
]
# Column order: 07 Jan S1, 08 Jan S1, 09 Jan S1, 07 Jan S2, 08 Jan S2, 09 Jan S2.
COLUMNS = [
    ("2020-01-07", "2020-01-07-S1"),
    ("2020-01-08", "2020-01-08-S1"),
    ("2020-01-09", "2020-01-09-S1"),
    ("2020-01-07", "2020-01-07-S2"),
    ("2020-01-08", "2020-01-08-S2"),
    ("2020-01-09", "2020-01-09-S2"),
]
# Values are marks for the source's percentile threshold rows. None is a blank
# source cell and is deliberately not imputed.
TABLE = [
    (100, [286, None, 292, None, 291, None]),
    (99, [175, 170, 180, 172, 190, 172]),
    (98, [140, 140, 142, 136, 154, 143]),
    (97, [134, 129, 124, 120, 135, 117]),
    (96, [120, 115, 115, 116, 117, 115]),
    (95, [111, 107, 102, 98, 107, 87]),
    (94, [101, 94, 97, 94, 99, 82]),
    (93, [92, 90, 86, 84, 93, 78]),
    (92, [87, 85, 80, 79, 87, 74]),
    (91, [84, 78, 72, 70, 82, 68]),
    (90, [73, 75, 67, 65, 78, 60]),
    (85, [60, 55, 56, 55, 63, 55]),
    (80, [50, 49, 43, 47, 50, 47]),
    (75, [43, 41, 40, 41, 47, 41]),
    (70, [37, 36, 35, 35, 41, 34]),
    (60, [29, 28, 28, 28, 23, 29]),
]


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
    rows_2020: list[list[object]] = []
    for percentile, values in TABLE:
        if len(values) != len(COLUMNS):
            raise ValueError(f"Wrong column count for percentile {percentile}")
        for (exam_date, shift), marks in zip(COLUMNS, values):
            if marks is None:
                continue
            rows_2020.append([
                2020, "January", exam_date, shift, "total", marks, percentile,
                SOURCE, "unofficial", "jee_main_paper1_total_v1", "unofficial_estimate",
            ])
    if len(rows_2020) != 93 or len({row[3] for row in rows_2020}) != 6:
        raise ValueError(f"Unexpected 2020 coverage: {len(rows_2020)} rows")

    write_rows(DATA / "real-observations-2020-raw.csv", rows_2020)
    write_rows(DATA / "real-observations-2020.csv", rows_2020)

    existing_raw = read_rows(DATA / "real-observations-expanded-raw.csv")
    existing_filtered = read_rows(DATA / "real-observations-expanded.csv")
    new_rows = [[str(value) for value in row] for row in rows_2020]
    combined_raw = existing_raw + new_rows
    combined_filtered = existing_filtered + new_rows
    write_rows(DATA / "real-observations-historical-raw.csv", combined_raw)
    write_rows(DATA / "real-observations-historical.csv", combined_filtered)

    old_manifest = json.loads((DATA / "source-manifest-expanded.json").read_text(encoding="utf-8"))
    manifest = {
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
        "dataset": "Unofficial historical thresholds from 2020 January, 2023 January, 2025, and 2026; mixed third-party and model-based sources; not candidate-level observations or official NTA curves",
        "raw_rows": len(combined_raw),
        "rows": len(combined_filtered),
        "exclusion_row_basis": "source_file and physical row; header is row 1",
        "exclusions": list(old_manifest.get("exclusions", [])),
        "coverage": coverage(combined_filtered),
        "sources": list(old_manifest.get("sources", [])) + [
            {
                "url": SOURCE,
                "coverage": "2020 January slot-wise table; six shifts; numeric mark thresholds from 60 through 100 percentile",
                "quality": "third-party coaching thresholds; unofficial; percentile labels are >= thresholds except 100",
                "sha256": SOURCE_SHA256,
            }
        ],
        "threshold_semantics": "The 2020 source uses >= percentile thresholds. Imported points are unofficial aggregate thresholds, not candidate-level observations; no blank or percentage-row values are imputed.",
        "excluded": [
            "Range-valued cells and summary rows; no midpoint imputation",
            "Synthetic/model-generated curves and candidate-level identifiers",
            "Contradictory duplicate mark/percentile points are excluded from the publishable snapshot",
            "2020 blank cells and separate percentage rows are excluded",
            "2016–2019, 2021–2022, 2023 April, and 2024 remain uncovered because no verifiable shift-wise matched tables were found",
            "Predictor-tool interpolations are research references, not historical observations",
        ],
    }
    (DATA / "source-manifest-historical.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "rows_2020": len(rows_2020),
        "combined_raw_rows": len(combined_raw),
        "combined_rows": len(combined_filtered),
        "coverage": manifest["coverage"],
    }, indent=2))


if __name__ == "__main__":
    main()
