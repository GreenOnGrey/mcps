// render_chart.mjs <spec.json> <out.svg|png>
// ECharts server-side SVG and PNG (resvg-js) for the dataviz methods of
// docgen (FTR.NAB.CHAT-0003 R28). The server passes a validated spec; no
// network, no browser.

import fs from "node:fs";
import * as echarts from "echarts";
import { Resvg } from "@resvg/resvg-js";

const [, , specPath, outPath] = process.argv;
if (!specPath || !outPath) {
  console.error("usage: render_chart.mjs <spec.json> <out.svg|png>");
  process.exit(2);
}
const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
const png = outPath.toLowerCase().endsWith(".png");
const palette = Array.isArray(spec.palette) && spec.palette.length
  ? spec.palette
  : ["#6d4aff", "#12a876", "#c8333f", "#b87400", "#3aa0d8", "#8a5cf6"];
const style = spec.style && typeof spec.style === "object" ? spec.style : {};
const font = String(spec.font_family || style.font_family || "PT Sans");
const type = String(spec.type || "bar");
const isPie = type === "pie";
const isScatter = type === "scatter";
const isCandlestick = type === "candlestick";
const isWaterfall = type === "waterfall";
const isKpi = type === "kpi";
const isPercentStacked = type === "percent_stacked_bar";
const isBarFamily = ["bar", "stacked_bar", "percent_stacked_bar"].includes(type);
const isArea = type === "area" || type === "stacked_area";
const isLineLike = type === "line" || isArea;
const isStacked = ["stacked_bar", "percent_stacked_bar", "stacked_area"].includes(type);
const isStackedBar = type === "stacked_bar" || isPercentStacked;
const isHorizontal = spec.orientation === "horizontal" && isBarFamily;
const titleAlign = ["left", "center", "right"].includes(spec.title_align) ? spec.title_align : "center";
const colors = {
  background: style.background || "#ffffff",
  title: style.title_color || "#1b1830",
  subtitle: style.subtitle_color || "#6b6780",
  text: style.text_color || "#55506e",
  axis: style.axis_color || "#55506e",
  grid: style.grid_color || "#e1dfea",
  label: style.label_color || "#1b1830",
};

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function fmtNum(v) {
  const n = num(v);
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
}
function textWidth(text, size) {
  return String(text ?? "").length * size * 0.62;
}
function axisConf(v) {
  if (typeof v === "string") return { name: v };
  return v && typeof v === "object" ? v : {};
}
function legendConf() {
  const raw = spec.legend;
  if (raw === false || raw === "none" || (raw && raw.position === "none")) return null;
  const obj = raw && typeof raw === "object" ? raw : {};
  const names = isPie ? (spec.labels || []) : (spec.series || []).map((s, i) => s.name || `Series ${i + 1}`);
  const defShow = isPie || names.length > 1;
  const show = raw === true ? true : (obj.show === undefined ? defShow : Boolean(obj.show));
  if (!show || !names.length) return null;
  return {
    position: obj.position || style.legend_position || "bottom",
    align: obj.align || "center",
    names,
  };
}

function sameAmount(a, b) {
  return Math.abs(a - b) <= Math.max(0.005, Math.max(Math.abs(a), Math.abs(b)) * 1e-6);
}
function buildWaterfall(labels, values, totalSpec, totalLabel, colors) {
  if (!values.length) return { labels: [], base: [], bars: [], total: null };
  const hasTotal = totalSpec !== undefined && totalSpec !== null && totalSpec !== "" && Number.isFinite(num(totalSpec));
  const totalValue = hasTotal ? num(totalSpec) : null;
  const sumBeforeLast = values.slice(0, -1).reduce((sum, v) => sum + v, 0);
  const last = values[values.length - 1];
  const lastMatchesSum = values.length >= 2 && sameAmount(last, sumBeforeLast);
  const lastIsTotal = values.length >= 3 && lastMatchesSum;
  const consumedTotal = hasTotal && lastMatchesSum && sameAmount(last, totalValue);
  const endsWithTotal = hasTotal ? consumedTotal : lastIsTotal;
  const limit = endsWithTotal ? values.length - 1 : values.length;
  const endpoint = colors[0];
  const steps = [];
  let cumulative = 0;
  for (let i = 0; i < limit; i += 1) {
    const value = values[i];
    if (i === 0) {
      steps.push({ label: labels[i] ?? "", amount: value, base: Math.min(0, value), height: Math.abs(value), color: endpoint, kind: "base" });
      cumulative = value;
      continue;
    }
    const next = cumulative + value;
    steps.push({
      label: labels[i] ?? "", amount: value, base: Math.min(cumulative, next), height: Math.abs(value),
      color: value >= 0 ? "#12a876" : "#c8333f", kind: "delta",
    });
    cumulative = next;
  }
  let total = null;
  if (hasTotal) {
    const label = consumedTotal ? (totalLabel || labels[labels.length - 1]) : (totalLabel || "Total");
    steps.push({ label: label || "Total", amount: totalValue, base: Math.min(0, totalValue), height: Math.abs(totalValue), color: endpoint, kind: "total" });
    total = totalValue;
  } else if (lastIsTotal) {
    steps.push({
      label: labels[labels.length - 1] ?? "", amount: last, base: Math.min(0, last), height: Math.abs(last),
      color: endpoint, kind: "total",
    });
    total = last;
  }
  return {
    labels: steps.map((s) => s.label),
    base: steps.map((s) => ({ value: s.base, itemStyle: { color: "transparent" } })),
    bars: steps.map((s) => ({ value: s.height, delta: s.amount, kind: s.kind, total: s.kind === "total", itemStyle: { color: s.color } })),
    total,
  };
}
const values0 = Array.isArray(spec.series) ? spec.series : [];
const labels0 = Array.isArray(spec.labels) ? spec.labels : [];
const normalize = isPercentStacked || (Boolean(spec.normalize) && type === "stacked_bar");
const totals = labels0.map((_, i) => values0.reduce((sum, s) => sum + num((s.values || [])[i]), 0));
const waterfall = isWaterfall
  ? buildWaterfall(
    labels0,
    (values0[0]?.values || []).map((v) => num(pointValue(v))),
    spec.total,
    spec.totalLabel,
    palette,
  )
  : null;
const axisLabels = waterfall ? waterfall.labels : labels0;

function pointValue(v) {
  if (v && typeof v === "object" && !Array.isArray(v)) return v.value ?? null;
  return v ?? null;
}
function pointColor(v) {
  return v && typeof v === "object" ? (v.color || v.itemStyle?.color || "") : "";
}
function rawSeries() {
  return values0.map((s, i) => ({
    name: s.name || `Series ${i + 1}`,
    color: s.color || palette[i % palette.length],
    values: Array.isArray(s.values) ? s.values : [],
  }));
}

function makeFormatter(pattern, ctx) {
  return (p) => {
    if (p && p.data && typeof p.data === "object" && p.data.label && typeof p.data.label === "string") return p.data.label;
    const val = typeof p.value === "number" || typeof p.value === "string" ? p.value : p.value?.value;
    return String(pattern || "{value}")
      .replaceAll("{value}", fmtNum(val))
      .replaceAll("{name}", p.name ?? labels0[p.dataIndex] ?? "")
      .replaceAll("{percent}", fmtNum(ctx.percent ? ctx.percent(p) : 0))
      .replaceAll("{total}", fmtNum(ctx.total ? ctx.total(p) : val));
  };
}
function axisFormatter(pattern) {
  return (v) => String(pattern || "{value}").replaceAll("{value}", typeof v === "number" ? fmtNum(v) : String(v ?? ""));
}
function contrast(hex) {
  const h = String(hex || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return "#ffffff";
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum > 0.62 ? "#1b1830" : "#ffffff";
}

function xml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function wrapText(text, size, maxWidth) {
  const maxChars = Math.max(8, Math.floor(maxWidth / (size * 0.56)));
  const out = [];
  for (const para of String(text ?? "").split("\n")) {
    let cur = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const probe = cur ? `${cur} ${word}` : word;
      if (probe.length <= maxChars) { cur = probe; continue; }
      if (cur) out.push(cur);
      cur = word;
      while (cur.length > maxChars) { out.push(cur.slice(0, maxChars)); cur = cur.slice(maxChars); }
    }
    if (cur) out.push(cur);
  }
  return out;
}

if (isKpi) {
  const w = Math.max(240, Math.min(1600, Number(spec.width) || 360));
  const h = Math.max(120, Math.min(1200, Number(spec.height) || 220));
  const rawValue = spec.value ?? values0[0]?.values?.[0] ?? "—";
  const value = typeof rawValue === "number" ? fmtNum(rawValue) : String(rawValue);
  const delta = spec.delta === undefined || spec.delta === null ? "" : String(spec.delta);
  const caption = String(spec.label || "");
  const heading = spec.title && spec.label ? String(spec.title) : "";
  const pad = 28, left = pad + 10, tw = w - left - pad;
  const headingLines = heading ? wrapText(heading, 13, tw) : [];
  const captionLines = caption ? wrapText(caption, 13, tw) : [];
  const vsize = value.length <= 6 ? 48 : value.length <= 10 ? 40 : value.length <= 16 ? 32 : 24;
  const deltaH = delta ? 24 : 0;
  const contentH = headingLines.length * 18 + (headingLines.length ? 8 : 0) + vsize * 1.05 + deltaH + captionLines.length * 18 + (captionLines.length ? 8 : 0);
  let cy = Math.max(22, (h - contentH) / 2);
  const parts = [];
  parts.push(`<rect x="0" y="0" width="${w}" height="${h}" rx="14" fill="${xml(colors.background)}"/>`);
  parts.push(`<rect x="0" y="0" width="7" height="${h}" rx="3" fill="${xml(palette[0])}"/>`);
  for (const line of headingLines) {
    cy += 14;
    parts.push(`<text x="${left}" y="${cy}" font-family="${xml(font)}" font-size="13" fill="${xml(colors.subtitle)}">${xml(line)}</text>`);
    cy += 4;
  }
  if (headingLines.length) cy += 8;
  cy += vsize * 0.84;
  parts.push(`<text x="${left}" y="${cy}" font-family="${xml(font)}" font-size="${vsize}" font-weight="700" fill="${xml(colors.title)}">${xml(value)}</text>`);
  cy += vsize * 0.21;
  if (delta) {
    cy += 12;
    const up = /^\s*[+]/.test(delta), down = /^\s*[−-]/.test(delta);
    const dcol = deltaColor(delta, up, down);
    parts.push(`<text x="${left}" y="${cy}" font-family="${xml(font)}" font-size="14" font-weight="600" fill="${dcol}">${xml(delta)}</text>`);
    cy += 12;
  }
  if (captionLines.length) cy += 8;
  for (const line of captionLines) {
    cy += 13;
    parts.push(`<text x="${left}" y="${cy}" font-family="${xml(font)}" font-size="13" fill="${xml(colors.text)}">${xml(line)}</text>`);
    cy += 5;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${parts.join("")}</svg>`;
  if (!png) fs.writeFileSync(outPath, svg);
  else fs.writeFileSync(outPath, new Resvg(svg, { fitTo: { mode: "width", value: w * 2 }, font: { loadSystemFonts: true } }).render().asPng());
  process.exit(0);
}
function deltaColor(delta, up, down) {
  if (up) return "#12a876";
  if (down) return "#c8333f";
  return colors.text;
}

function series() {
  if (isCandlestick) {
    return values0.map((s, i) => ({
      name: s.name || `Series ${i + 1}`,
      type: "candlestick",
      data: (Array.isArray(s.candles) ? s.candles : (s.values || [])).map((c) => Array.isArray(c)
        ? [num(c[0]), num(c[1]), num(c[2]), num(c[3])]
        : [num(c.open), num(c.close), num(c.low), num(c.high)]),
      itemStyle: { color: "#12a876", color0: "#c8333f", borderColor: "#12a876", borderColor0: "#c8333f" },
    }));
  }
  if (isWaterfall) {
    const dl = spec.data_labels && typeof spec.data_labels === "object" ? spec.data_labels : {};
    const showLabels = dl.show === true;
    const bars = waterfall.bars.map((b, i) => {
      const item = { value: b.value, itemStyle: b.itemStyle };
      if (showLabels) {
        const text = b.kind === "delta"
          ? `${b.delta > 0 ? "+" : ""}${fmtNum(b.delta)}`
          : fmtNum(b.delta);
        item.label = {
          show: true, position: dl.position && dl.position !== "auto" ? dl.position : "top",
          color: dl.color || colors.label, fontFamily: font, fontSize: num(dl.font_size) || 12,
          formatter: () => String(dl.format || "{value}").replaceAll("{value}", text)
            .replaceAll("{name}", waterfall.labels[i] || "").replaceAll("{total}", fmtNum(waterfall.total ?? 0)),
        };
      }
      return item;
    });
    return [
      { name: "__base__", type: "bar", stack: "wf", silent: true, data: waterfall.base, barMaxWidth: num(spec.bar_width) || 46, itemStyle: { color: "transparent" }, tooltip: { show: false } },
      { name: values0[0]?.name || "Change", type: "bar", stack: "wf", data: bars, barMaxWidth: num(spec.bar_width) || 46 },
    ];
  }
  if (isPie) {
    const s = values0[0] || {};
    const dl = spec.data_labels && typeof spec.data_labels === "object" ? spec.data_labels : {};
    return [{
      type: "pie",
      radius: spec.donut === false ? "68%" : ["38%", "68%"],
      data: (s.values || []).map((v, i) => ({
        name: labels0[i] || String(i + 1),
        value: pointValue(v),
        itemStyle: { color: pointColor(v) || palette[i % palette.length] },
      })),
      label: dl.show === false
        ? { show: false }
        : { show: true, fontFamily: font, fontSize: 12, color: colors.text,
            formatter: dl.format ? makeFormatter(dl.format, {}) : undefined },
    }];
  }
  if (isScatter) {
    return rawSeries().map((s) => ({
      name: s.name,
      type: "scatter",
      data: s.values,
      itemStyle: { color: s.color },
      symbolSize: spec.symbol_size || 10,
    }));
  }
  const stackedTotals = spec.total_labels;
  const totalCfg = stackedTotals && typeof stackedTotals === "object" ? stackedTotals : {};
  const showTotal = stackedTotals === true || (typeof stackedTotals === "object" && stackedTotals.show !== false);
  const totalFormat = totalCfg.format || "{total}";
  const lastNonZero = labels0.map((_, ci) => {
    for (let si = rawSeries().length - 1; si >= 0; si--) {
      const v = rawSeries()[si].values[ci];
      if (num(normalize ? v : pointValue(v)) > 0) return si;
    }
    return -1;
  });
  const decoded = rawSeries();
  const maxTotal = Math.max(1, ...totals);
  return decoded.map((s, si) => {
    const scfg = spec.series?.[si] || {};
    const dl = { ...(spec.data_labels || {}), ...(scfg.data_labels || {}) };
    const showLabels = dl.show !== false && (dl.show === true || spec.data_labels !== undefined || scfg.data_labels !== undefined);
    const minPct = num(dl.min_percent ?? 5);
    const position = dl.position || (isStackedBar ? "inside" : (isHorizontal ? "right" : "top"));
    const data = s.values.map((v, ci) => {
      const pv = pointValue(v);
      const raw = pv === null ? null : (normalize ? (num(pv) / (totals[ci] || 1)) * 100 : pv);
      const color = pointColor(v) || s.color;
      const item = { value: raw, itemStyle: { color } };
      if (v && typeof v === "object" && v.label !== undefined) item.label = { show: true, formatter: String(v.label) };
      return item;
    });
    const out = {
      name: s.name,
      data,
      type: isLineLike ? "line" : "bar",
      itemStyle: { color: s.color },
      lineStyle: { width: 3, color: s.color },
      symbolSize: 7,
      smooth: isLineLike,
    };
    if (isStacked) out.stack = "total";
    if (isArea) out.areaStyle = { opacity: 0.25, color: s.color };
    if (!isLineLike) out.barMaxWidth = num(spec.bar_width) || (isHorizontal ? 30 : 46);
    if (showLabels) {
      const inside = isStackedBar || position === "inside" || position === "center";
      const color = inside ? contrast(s.color) : colors.label;
      out.label = {
        show: true,
        position: inside ? "inside" : position,
        color,
        fontFamily: font,
        fontSize: num(dl.font_size) || 12,
        fontWeight: dl.bold ? 600 : 400,
        formatter: makeFormatter(dl.format || "{value}", {
          percent: (p) => (normalize ? num(p.value) : (totals[p.dataIndex] ? (num(p.value) / totals[p.dataIndex]) * 100 : 0)),
          total: (p) => totals[p.dataIndex],
        }),
      };
    }
    if (showTotal && isStackedBar) {
      out.label = {
        show: true,
        position: isHorizontal ? "right" : "top",
        color: totalCfg.color || colors.label,
        fontFamily: font,
        fontSize: num(totalCfg.font_size) || 12,
        fontWeight: 600,
        formatter: (p) => {
          if (p.dataIndex !== undefined && labels0.length && p.dataIndex !== findDataIndex(p)) return "";
          const ci = findDataIndex(p);
          return ci >= 0 && lastNonZero[ci] === si
            ? String(totalFormat)
              .replaceAll("{total}", fmtNum(normalize ? 100 : totals[ci]))
              .replaceAll("{value}", fmtNum(totals[ci]))
              .replaceAll("{name}", labels0[ci] || "")
            : "";
        },
      };
    }
    return out;
  });
}
function findDataIndex(p) {
  // ECharts passes dataIndex on every label params.
  return Number(p.dataIndex ?? -1);
}

const legend = legendConf();
const legendVisible = Boolean(legend);
let legendRows = 1;
if (legend) {
  const avail = Math.max(80, (Number(spec.width) || 1200) - 32);
  let cur = 0;
  legendRows = 1;
  for (const name of legend.names) {
    const w = textWidth(name, 13) + 34;
    if (cur > 0 && cur + w > avail) { legendRows++; cur = w; } else cur += w;
  }
}
const legendH = legendVisible ? legendRows * 20 + (legendRows - 1) * 4 + 8 : 0;
const hasTitle = Boolean(spec.title);
const hasSubtitle = Boolean(spec.subtitle);
const titleH = hasTitle ? 28 + (hasSubtitle ? 20 : 0) : 0;
const topLegend = legendVisible && legend.position === "top";
const bottomLegend = legendVisible && legend.position !== "top";

const xConf = axisConf(spec.x_axis ?? spec.xAxis);
const yConf = axisConf(spec.y_axis ?? spec.yAxis);
function withPercentAxis(conf) {
  const c = { ...conf };
  if (c.min === undefined) c.min = 0;
  if (c.max === undefined) c.max = 100;
  if (c.interval === undefined) c.interval = 25;
  if (c.format === undefined) c.format = "{value}%";
  return c;
}
const topBand = 12 + (hasTitle ? titleH + 8 : 0) + (topLegend ? legendH + 10 : 0) +
  ((!isHorizontal && !isPie && !isScatter && yConf.name) || (isHorizontal && yConf.name) ? 20 : 0) +
  (isScatter && yConf.name ? 18 : 0) +
  (showTotalLabels() && !isHorizontal ? 23 : 0) +
  (isWaterfall && spec.data_labels && spec.data_labels.show === true ? 18 : 0);
const bottomBand = 12 + (bottomLegend ? legendH + 8 : 0) +
  ((!isPie && ((!isHorizontal && xConf.name) || (isHorizontal && xConf.name))) ? 23 : 0) +
  (isScatter && xConf.name ? 20 : 0);
function showTotalLabels() {
  const t = spec.total_labels;
  return t === true || (t && typeof t === "object" && t.show !== false);
}

const width = Math.max(320, Math.min(2400, Number(spec.width) || 1200));
let height = Number(spec.height);
if (!height) {
  height = isHorizontal ? Math.max(320, 96 + axisLabels.length * 42 + topBand + bottomBand) : 720;
}
height = Math.max(240, Math.min(3000, height));

function valueAxis(conf, name) {
  const a = {
    type: "value",
    name: conf.name || "",
    nameLocation: "end",
    nameGap: 12,
    nameTextStyle: { color: colors.axis, fontFamily: font, fontSize: 12 },
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: colors.axis, fontFamily: font, fontSize: 11 },
    splitLine: { show: true, lineStyle: { color: colors.grid } },
  };
  if (conf.min !== undefined) a.min = conf.min;
  if (conf.max !== undefined) a.max = conf.max;
  if (conf.interval !== undefined) a.interval = conf.interval;
  if (conf.format) a.axisLabel.formatter = axisFormatter(conf.format);
  return a;
}
function categoryAxis(conf, name, labels, inverse) {
  const a = {
    type: "category",
    data: labels,
    inverse: Boolean(inverse),
    name: conf.name || "",
    nameLocation: "end",
    nameGap: 12,
    nameTextStyle: { color: colors.axis, fontFamily: font, fontSize: 12 },
    axisLine: { show: true, lineStyle: { color: colors.grid } },
    axisTick: { show: false },
    axisLabel: { color: colors.axis, fontFamily: font, fontSize: 11, hideOverlap: false },
    splitLine: { show: false },
  };
  if (conf.rotate) a.axisLabel.rotate = conf.rotate;
  if (conf.format) a.axisLabel.formatter = axisFormatter(conf.format);
  if (conf.interval !== undefined) a.axisLabel.interval = conf.interval;
  return a;
}

let xAxis, yAxis;
if (isScatter) {
  xAxis = valueAxis({ ...xConf, name: xConf.name || "" }, "x");
  xAxis.nameLocation = "middle";
  xAxis.nameGap = 28;
  yAxis = valueAxis({ ...yConf, name: yConf.name || "" }, "y");
} else if (isHorizontal) {
  xAxis = valueAxis(isPercentStacked ? withPercentAxis(xConf) : xConf, "x");
  yAxis = categoryAxis(yConf, "y", axisLabels, spec.inverse !== false);
  if (num(spec.label_width)) {
    yAxis.axisLabel.width = num(spec.label_width);
    yAxis.axisLabel.overflow = "truncate";
  }
} else {
  xAxis = categoryAxis(xConf, "x", axisLabels, spec.inverse === true);
  yAxis = valueAxis(isPercentStacked ? withPercentAxis(yConf) : yConf, "y");
  if (isCandlestick) yAxis.scale = true;
}

const grid = {
  left: 14,
  right: 14 + (isHorizontal && showTotalLabels()
    ? Math.ceil(textWidth(fmtNum(Math.max(...totals, 0)), 12)) + 14 : 0),
  top: topBand,
  bottom: bottomBand,
  containLabel: true,
};

const option = {
  backgroundColor: colors.background,
  animation: false,
  color: palette,
  textStyle: { fontFamily: font, color: colors.text },
  title: hasTitle ? {
    text: spec.title || "",
    subtext: spec.subtitle || "",
    left: titleAlign === "left" ? 16 : titleAlign === "right" ? "right" : "center",
    right: titleAlign === "right" ? 16 : undefined,
    top: 12,
    textAlign: titleAlign === "left" ? "left" : undefined,
    textStyle: { fontFamily: font, fontSize: num(style.title_size) || 20, fontWeight: 600, color: colors.title },
    subtextStyle: { fontFamily: font, fontSize: 13, color: colors.subtitle },
    itemGap: 4,
  } : undefined,
  tooltip: { show: false },
  legend: legendVisible ? {
    show: true,
    type: "plain",
    data: legend.names,
    left: legend.align === "left" ? 16 : legend.align === "right" ? "right" : "center",
    right: legend.align === "right" ? 16 : undefined,
    top: topLegend ? 12 + titleH + 8 : undefined,
    bottom: bottomLegend ? 10 : undefined,
    orient: "horizontal",
    itemWidth: 18,
    itemHeight: 8,
    itemGap: 16,
    selectedMode: false,
    textStyle: { fontFamily: font, fontSize: 13, color: colors.text },
    inactiveColor: colors.text,
    pageIconColor: colors.text,
    pageTextStyle: { color: colors.text, fontFamily: font },
  } : { show: false },
  grid: isPie ? undefined : isScatter ? { left: 20, right: 20, top: topBand + 10, bottom: bottomBand + 8, containLabel: true } : grid,
  xAxis: isPie ? undefined : xAxis,
  yAxis: isPie ? undefined : yAxis,
  series: series(),
};
if (isPie) {
  option.series[0].center = ["50%", `${Math.round(((topBand + 10) + (height - bottomBand - 10)) / 2 / height * 100)}%`];
}

const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width, height });
chart.setOption(option);
const svg = chart.renderToSVGString();
if (!png) {
  fs.writeFileSync(outPath, svg);
  process.exit(0);
}
const resvg = new Resvg(svg, { fitTo: { mode: "width", value: width * 2 }, font: { loadSystemFonts: true } });
fs.writeFileSync(outPath, resvg.render().asPng());
process.exit(0);
