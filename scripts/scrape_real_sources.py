#!/usr/bin/env python3
"""Refresh the small, traceable real-data snapshot used by the planner.

This is a manual research/import utility, not a runtime scraper. It reads only
aggregate published tables and never collects candidate identifiers. Review the
source terms and validate the generated CSV before publishing a new version.
"""
from __future__ import annotations

import csv
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
HEADER = [
    "year", "session", "exam_date", "shift", "score_type", "raw_marks",
    "percentile", "source", "source_quality", "scoring_scheme_id",
    "observation_kind",
]
VEDANTU_2025 = "https://www.vedantu.com/jee-main/jee-main-marks-vs-percentile-2025"
PW_2026_JAN = "https://www.pw.live/news/jee-mains-marks-vs-percentile-2026-subject-wise"
JEEPREDICTOR_2026_APR = "https://jeepredictor.in/articles/jee-mains-marks-vs-percentile-vs-rank-2026"


class TableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.tables: list[list[list[str]]] = []
        self.table: list[list[str]] | None = None
        self.row: list[str] | None = None
        self.cell: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "table":
            self.table = []
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.cell = []

    def handle_data(self, data: str) -> None:
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag in ("td", "th") and self.cell is not None and self.row is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None and self.table is not None:
            if self.row:
                self.table.append(self.row)
            self.row = None
        elif tag == "table" and self.table is not None:
            self.tables.append(self.table)
            self.table = None


def fetch_tables(url: str) -> list[list[list[str]]]:
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; JEEPlannerResearch/1.0)"})
    with urllib.request.urlopen(request, timeout=45) as response:
        text = response.read().decode("utf-8", "replace")
    parser = TableParser()
    parser.feed(text)
    return parser.tables


def number(value: str) -> float | None:
    value = value.replace(",", "").strip()
    if not re.fullmatch(r"-?\d+(?:\.\d+)?", value):
        return None
    return float(value)


def find_table(tables: list[list[list[str]]], required: list[str]) -> list[list[str]]:
    for table in tables:
        if table and all(item in table[0] for item in required):
            return table
    raise ValueError(f"Could not find table with header containing {required}")


def shift_parts(label: str, year: int, month: int) -> tuple[str, str]:
    match = re.fullmatch(r"(\d{1,2})\s*S([12])", label.replace(" ", ""), re.I)
    if not match:
        raise ValueError(f"Unsupported shift label: {label}")
    day, shift = int(match.group(1)), int(match.group(2))
    return f"{year}-{month:02d}-{day:02d}", f"{year}-{month:02d}-{day:02d}-S{shift}"


def matrix_observations(
    table: list[list[str]], year: int, month: int, session: str, source: str,
) -> list[list[str | int | float]]:
    rows: list[list[str | int | float]] = []
    header = table[0]
    for row in table[1:]:
        if len(row) != len(header):
            continue
        percentile = number(row[0])
        if percentile is None:
            continue
        for index, label in enumerate(header[1:], start=1):
            marks = number(row[index])
            if marks is None or not marks.is_integer():
                continue
            exam_date, shift = shift_parts(label, year, month)
            rows.append([
                year, session, exam_date, shift, "total", int(marks), percentile,
                source, "unofficial", "jee_main_paper1_total_v1", "unofficial_estimate",
            ])
    return rows


def pw_january_observations(table: list[list[str]]) -> list[list[str | int | float]]:
    rows: list[list[str | int | float]] = []
    header = table[0]
    percentiles = [number(re.search(r"\d+(?:\.\d+)?", cell).group(0)) if re.search(r"\d+(?:\.\d+)?", cell) else None for cell in header[2:]]
    for row in table[1:]:
        if len(row) < 6:
            continue
        date_match = re.fullmatch(r"January\s+(\d{1,2})", row[0], re.I)
        shift_match = re.fullmatch(r"Shift\s+([12])", row[1], re.I)
        if not date_match or not shift_match:
            continue
        day, shift_number = int(date_match.group(1)), int(shift_match.group(1))
        exam_date = f"2026-01-{day:02d}"
        shift = f"{exam_date}-S{shift_number}"
        for offset, percentile in enumerate(percentiles, start=2):
            if percentile is None:
                continue
            marks = number(row[offset])
            # Range-valued cells are deliberately not converted to midpoints.
            if marks is None or not marks.is_integer():
                continue
            rows.append([
                2026, "January", exam_date, shift, "total", int(marks), percentile,
                PW_2026_JAN, "unofficial", "jee_main_paper1_total_v1", "unofficial_estimate",
            ])
    return rows


def exclude_contradictory_rows(
    rows: list[list[str | int | float]],
) -> tuple[list[list[str | int | float]], list[dict[str, object]]]:
    """Keep the first value for a duplicate raw-mark point.

    The raw snapshot retains every extracted row. A later row is excluded only
    when the same year/session/shift/score/scheme/raw-mark point has a different
    percentile; the exclusion is recorded with both physical row numbers.
    """
    seen: dict[tuple[object, ...], tuple[int, float]] = {}
    kept: list[list[str | int | float]] = []
    exclusions: list[dict[str, object]] = []
    for csv_row, row in enumerate(rows, start=2):  # header is physical row 1
        key = (row[0], row[1], row[3], row[4], row[9], row[5])
        percentile = float(row[6])
        previous = seen.get(key)
        if previous is not None:
            previous_row, previous_percentile = previous
            if previous_percentile != percentile:
                exclusions.append({
                    "row": csv_row,
                    "reason": "Contradictory percentile for duplicate raw mark within shift",
                    "kept_row": previous_row,
                    "kept_percentile": previous_percentile,
                    "excluded_percentile": percentile,
                    "year": row[0],
                    "session": row[1],
                    "shift": row[3],
                    "raw_marks": row[5],
                })
                continue
        else:
            seen[key] = (csv_row, percentile)
        kept.append(row)
    return kept, exclusions


def main() -> None:
    vedantu_tables = fetch_tables(VEDANTU_2025)
    january_2025 = find_table(vedantu_tables, ["22S1", "22S2"])
    april_2025 = find_table(vedantu_tables, ["2S1", "2S2"])
    pw_tables = fetch_tables(PW_2026_JAN)
    january_2026 = find_table(pw_tables, ["Examination Date", "99 Percentile"])
    predictor_tables = fetch_tables(JEEPREDICTOR_2026_APR)
    april_2026 = find_table(predictor_tables, ["%ile", "2 S1", "8 S2"])

    all_rows: list[list[str | int | float]] = []
    all_rows += matrix_observations(january_2025, 2025, 1, "January", VEDANTU_2025)
    all_rows += matrix_observations(april_2025, 2025, 4, "April", VEDANTU_2025)
    all_rows += pw_january_observations(january_2026)
    all_rows += matrix_observations(april_2026, 2026, 4, "April", JEEPREDICTOR_2026_APR)

    if not all_rows:
        raise RuntimeError("No observations were extracted; refusing to write an empty dataset")

    DATA.mkdir(parents=True, exist_ok=True)
    raw_output = DATA / "real-observations-raw.csv"
    with raw_output.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(HEADER)
        writer.writerows(all_rows)

    rows, exclusions = exclude_contradictory_rows(all_rows)
    if not rows:
        raise RuntimeError("All extracted rows were excluded; refusing to write an empty dataset")

    output = DATA / "real-observations.csv"
    with output.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(HEADER)
        writer.writerows(rows)

    coverage: dict[str, dict[str, object]] = {}
    for row in rows:
        year, session, shift, percentile = int(row[0]), str(row[1]), str(row[3]), float(row[6])
        key = f"{year}-{session}"
        entry = coverage.setdefault(key, {"shifts": set(), "observations": 0, "percentile_min": 100, "percentile_max": 0})
        entry["shifts"].add(shift)  # type: ignore[union-attr]
        entry["observations"] = int(entry["observations"]) + 1
        entry["percentile_min"] = min(float(entry["percentile_min"]), percentile)
        entry["percentile_max"] = max(float(entry["percentile_max"]), percentile)
    for entry in coverage.values():
        entry["shifts"] = len(entry["shifts"])  # type: ignore[arg-type]

    manifest = {
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
        "dataset": "Mixed third-party thresholds and model-based estimates; not candidate-level observations or official NTA data; usage rights and source conflicts require review",
        "raw_rows": len(all_rows),
        "rows": len(rows),
        "exclusion_row_basis": "real-observations-raw.csv physical row; header is row 1",
        "exclusions": exclusions,
        "coverage": coverage,
        "sources": [
            {"url": VEDANTU_2025, "coverage": "2025 January and April shift-wise published tables", "quality": "third-party aggregate; unofficial"},
            {"url": PW_2026_JAN, "coverage": "2026 January shift-wise published table, four percentile tiers", "quality": "third-party aggregate; unofficial"},
            {"url": JEEPREDICTOR_2026_APR, "coverage": "2026 April shift-wise published table, ten percentile tiers", "quality": "model-based estimate; unofficial; conflicting sources"},
        ],
        "excluded": [
            "Range-valued cells and summary rows; no midpoint imputation",
            "Synthetic/model-generated curves and candidate-level identifiers",
            "Conflicting 2026 values from other predictor pages were not merged into this snapshot",
            "Years without a verifiable shift-wise matched table remain uncovered",
        ],
    }
    (DATA / "source-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "output": str(output),
        "raw_output": str(raw_output),
        "raw_rows": len(all_rows),
        "rows": len(rows),
        "excluded_rows": [item["row"] for item in exclusions],
        "coverage": coverage,
    }, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Scrape failed: {error}", file=sys.stderr)
        raise
