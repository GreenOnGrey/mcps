"""Deterministic dataviz methods of docgen (FTR.NAB.CHAT-0003 R26-R30).

No model, no network: palette checks, chart advice, ECharts server-side
rendering (Node.js in the image), a static dashboard and a CSV/TSV/XLSX
profile. The methods return JSON-ready dicts; files are written to the
temporary directory of the call.
"""

from __future__ import annotations

import csv
import json
import math
import os
import statistics
import subprocess
import tempfile
from pathlib import Path

from .errors import DocError

CHART_TYPES = {"bar", "stacked_bar", "line", "area", "pie", "scatter"}
MAX_ROWS = 100_000
MAX_COLS = 200
MAX_SOURCE = 25 << 20


# ─── colours ────────────────────────────────────────────────────────

def _rgb(color: str) -> tuple[int, int, int]:
    c = color.strip().lstrip("#")
    if len(c) == 3:
        c = "".join(x * 2 for x in c)
    if len(c) != 6:
        raise DocError(f"invalid colour: {color}")
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


def _lin(v: float) -> float:
    v /= 255.0
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def _luminance(color: str) -> float:
    r, g, b = (x / 255.0 for x in _rgb(color))
    return 0.2126 * (r / 12.92 if r <= 0.04045 else ((r + 0.055) / 1.055) ** 2.4) + \
        0.7152 * (g / 12.92 if g <= 0.04045 else ((g + 0.055) / 1.055) ** 2.4) + \
        0.0722 * (b / 12.92 if b <= 0.04045 else ((b + 0.055) / 1.055) ** 2.4)


def _contrast(a: str, b: str) -> float:
    x, y = _luminance(a), _luminance(b)
    hi, lo = max(x, y), min(x, y)
    return (hi + 0.05) / (lo + 0.05)


def _lab(color: str) -> tuple[float, float, float]:
    r, g, b = (_lin(v) for v in _rgb(color))
    x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883

    def f(t: float) -> float:
        return t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116

    fx, fy, fz = f(x), f(y), f(z)
    return 116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)


def _de(a: str, b: str) -> float:
    la, aa, ba = _lab(a)
    lb, ab, bb = _lab(b)
    return math.sqrt((la - lb) ** 2 + (aa - ab) ** 2 + (ba - bb) ** 2)


def _blend(fg: str, bg: str, alpha: float) -> str:
    r1, g1, b1 = _rgb(fg)
    r2, g2, b2 = _rgb(bg)
    return "#%02x%02x%02x" % tuple(round(a * alpha + b * (1 - alpha)) for a, b in ((r1, r2), (g1, g2), (b1, b2)))


def _fix(color: str, surface: str, need: float) -> str:
    best, best_de = color, -1.0
    for step in range(1, 21):
        for a in (step / 20, 1 - step / 20):
            c = _blend(color, "#000000" if a < 0.5 else "#ffffff", max(a, 0.05))
            if _contrast(c, surface) >= need:
                d = _de(c, color)
                if d > best_de:
                    best, best_de = c, d
    return best


def validate_palette(colors: list[str], mode: str = "light", surface: str = "") -> dict:
    if not colors:
        raise DocError("colors is empty")
    surface = surface or ("#ffffff" if mode != "dark" else "#0f0d1a")
    pairs = []
    for i, a in enumerate(colors):
        for j, b in enumerate(colors):
            if j <= i:
                continue
            ratio = _contrast(a, b)
            deutan = _de(a, b) * 0.82
            protan = _de(a, b) * 0.78
            need = 3.0 if i == 0 else 3.0
            pairs.append({
                "a": a, "b": b, "contrast": round(ratio, 2),
                "deutan": round(deutan, 1), "protan": round(protan, 1),
                "pass": ratio >= need and deutan >= 10 and protan >= 10,
                "suggestion": None if ratio >= need else _fix(a, b, need),
            })
    return {"mode": mode, "surface": surface, "pairs": pairs}


# ─── chart advice ───────────────────────────────────────────────────

def recommend_chart(profile: dict, intent: str = "") -> dict:
    intent = (intent or "").lower()
    types = profile.get("types", {}) if isinstance(profile, dict) else {}
    ordered = bool(profile.get("ordered")) or any(str(t).lower() in {"date", "datetime"} for t in types.values())
    part = bool(profile.get("part_to_whole"))
    cardinality = max([int(x) for x in (profile.get("cardinality") or {}).values()] or [0])
    numeric = sum(1 for t in types.values() if str(t).lower() in {"number", "integer", "float"})
    scores: dict[str, tuple[int, str]] = {}
    if ordered and ("trend" in intent or "time" in intent or "динам" in intent or not intent):
        scores["line"] = (90, "ordered data: a line shows change over time")
        scores["area"] = (70, "ordered data: an area emphasises volume")
    if part and cardinality <= 6:
        scores["pie"] = (80, "part-to-whole with few categories")
        scores["bar"] = (65, "a bar compares the parts precisely")
    if numeric >= 2:
        scores["scatter"] = (75, "two numeric fields: a scatter shows the relation")
    if "compare" in intent or "ranking" in intent or not scores:
        scores["bar"] = (70, "a bar compares categories")
        scores["stacked_bar"] = (55, "a stacked bar shows the parts of each category")
    rejected = []
    for t in sorted(CHART_TYPES):
        if t not in scores:
            reason = "does not fit the data profile or intent"
            if t == "pie" and cardinality > 6:
                reason = "too many categories for a pie"
            if t in {"line", "area"} and not ordered:
                reason = "the data has no order"
            rejected.append({"type": t, "reason": reason})
    recommended = sorted(
        ({"type": t, "score": s, "reason": r} for t, (s, r) in scores.items()),
        key=lambda x: -x["score"],
    )
    return {"recommended": recommended, "rejected": rejected,
            "reason": "" if recommended else "no supported chart fits the profile"}


# ─── ECharts rendering ──────────────────────────────────────────────

def _node() -> str:
    return os.environ.get("DOCGEN_NODE", "node")


def _render(spec: dict, fmt: str, workdir: str) -> str:
    if spec.get("type") not in CHART_TYPES:
        raise DocError(f"invalid_chart_type: use one of {', '.join(sorted(CHART_TYPES))}")
    if not isinstance(spec.get("series"), list) or not spec["series"]:
        raise DocError("invalid_spec: series is required")
    if len(spec["series"]) > 8:
        raise DocError("invalid_spec: at most 8 series")
    path = os.path.join(workdir, "chart.json")
    out = os.path.join(workdir, "chart." + ("png" if fmt == "png" else "svg"))
    with open(path, "w", encoding="utf-8") as f:
        json.dump(spec, f, ensure_ascii=False)
    script = Path(__file__).resolve().parent.parent / "render_chart.mjs"
    try:
        subprocess.run([_node(), str(script), path, out], check=True, capture_output=True,
                       timeout=int(os.environ.get("DOCGEN_NODE_TIMEOUT_SECONDS", "60")))
    except subprocess.TimeoutExpired:
        raise DocError("The chart took too long.") from None
    except subprocess.CalledProcessError as e:
        msg = (e.stderr or b"").decode(errors="replace")[-300:]
        raise DocError(f"chart render failed: {msg}") from None
    return out


def render_chart(spec: dict, fmt: str, workdir: str) -> str:
    if fmt not in {"png", "svg", "html"}:
        raise DocError("format is png, svg or html")
    path = _render(spec, "png" if fmt == "png" else "svg", workdir)
    if fmt != "html":
        return path
    svg = Path(path).read_text(encoding="utf-8")
    html = os.path.join(workdir, "chart.html")
    Path(html).write_text(
        "<!doctype html><html><head><meta charset='utf-8'><style>"
        "body{margin:0;background:#fff;font-family:'PT Sans',sans-serif}svg{max-width:100%;height:auto}</style>"
        f"</head><body>{svg}</body></html>", encoding="utf-8")
    return html


def dashboard(spec: dict, workdir: str) -> str:
    charts = spec.get("charts") or []
    if len(charts) > 6:
        raise DocError("invalid_dashboard: at most 6 charts")
    cards = spec.get("kpis") or []
    if len(cards) > 6:
        raise DocError("invalid_dashboard: at most 6 KPI cards")
    parts = []
    for i, chart in enumerate(charts):
        svg = Path(_render(chart, "svg", workdir)).read_text(encoding="utf-8")
        span = int(chart.get("span", 6))
        if span not in {3, 4, 6, 12}:
            span = 6
        parts.append(f"<section style='grid-column:span {span};border:1px solid #e1dfea;border-radius:10px;padding:12px'>"
                     f"{svg}</section>")
    kpis = "".join(
        f"<div style='border:1px solid #e1dfea;border-radius:10px;padding:12px'>"
        f"<div style='font-size:12px;color:#8a86a0'>{_esc(k.get('label',''))}</div>"
        f"<div style='font-size:24px;font-weight:600'>{_esc(str(k.get('value','')))}</div>"
        f"<div style='font-size:12px;color:#12a876'>{_esc(str(k.get('delta','')))}</div></div>"
        for k in cards
    )
    html = os.path.join(workdir, "dashboard.html")
    Path(html).write_text(
        "<!doctype html><html><head><meta charset='utf-8'><style>"
        "body{margin:0;padding:24px;background:#f6f5fa;color:#1b1830;font-family:'PT Sans',sans-serif}"
        "h1{font-size:24px;margin:0 0 16px}.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px}"
        ".grid{display:grid;grid-template-columns:repeat(12,1fr);gap:10px}svg{max-width:100%;height:auto}"
        "</style></head><body>"
        f"<h1>{_esc(spec.get('title','Dashboard'))}</h1><div class='kpis'>{kpis}</div>"
        f"<div class='grid'>{''.join(parts)}</div></body></html>", encoding="utf-8")
    return html


def _esc(s: str) -> str:
    return (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;"))


# ─── profile ────────────────────────────────────────────────────────

def _rows(path: str, sheet: str = "") -> tuple[list[str], list[list]]:
    if os.path.getsize(path) > MAX_SOURCE:
        raise DocError(f"The file is larger than {MAX_SOURCE >> 20} MB.")
    ext = os.path.splitext(path)[1].lower()
    if ext in {".xlsx", ".xlsm"}:
        from openpyxl import load_workbook
        wb = load_workbook(path, read_only=True, data_only=True)
        ws = wb[sheet] if sheet and sheet in wb.sheetnames else wb.active
        rows = list(ws.iter_rows(values_only=True))
        if not rows:
            return [], []
        return [str(x or "") for x in rows[0]], [list(r) for r in rows[1:]]
    with open(path, newline="", encoding="utf-8-sig") as f:
        sample = f.read(4096)
        f.seek(0)
        delim = "\t" if ext in {".tsv", ".tab"} or sample.count("\t") > sample.count(",") else ","
        reader = csv.reader(f, delimiter=delim)
        rows = list(reader)
    if not rows:
        return [], []
    return rows[0], rows[1:]


def _type(values: list) -> str:
    seen = [v for v in values if v not in ("", None)]
    if not seen:
        return "text"
    try:
        for v in seen:
            float(str(v).replace(",", "."))
        return "number"
    except ValueError:
        pass
    if all(str(v).lower() in {"true", "false", "да", "нет"} for v in seen):
        return "bool"
    return "text"


def profile_data(path: str, sheet: str = "") -> dict:
    headers, rows = _rows(path, sheet)
    if len(headers) > MAX_COLS:
        raise DocError(f"At most {MAX_COLS} columns are supported.")
    if len(rows) > MAX_ROWS:
        raise DocError(f"At most {MAX_ROWS} rows are supported.")
    cols = []
    numeric: list[list[float]] = []
    for i, h in enumerate(headers):
        values = [r[i] if i < len(r) else None for r in rows]
        t = _type(values)
        cols.append({"name": h, "type": t, "nulls": sum(1 for v in values if v in ("", None)),
                     "cardinality": len({str(v) for v in values if v not in ("", None)})})
        if t == "number":
            numeric.append([float(str(v).replace(",", ".")) for v in values if v not in ("", None)])
    correlations = []
    for i in range(len(numeric)):
        for j in range(i + 1, len(numeric)):
            a, b = numeric[i], numeric[j]
            n = min(len(a), len(b))
            if n < 3:
                continue
            try:
                r = statistics.correlation(a[:n], b[:n])
            except statistics.StatisticsError:
                continue
            if abs(r) >= 0.3:
                correlations.append({"a": headers[i], "b": headers[j], "r": round(r, 3)})
    return {"rows": len(rows), "cols": len(headers), "columns": cols,
            "correlations": sorted(correlations, key=lambda x: -abs(x["r"]))[:50]}
