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
const width = Number(spec.width || 1200);
const height = Number(spec.height || 720);
const palette = Array.isArray(spec.palette) && spec.palette.length ? spec.palette : ["#6d4aff", "#12a876", "#c8333f", "#b87400", "#3aa0d8", "#8a5cf6"];

function series() {
  const values = spec.series || [];
  if (spec.type === "pie") {
    return [{
      type: "pie",
      radius: ["38%", "68%"],
      data: values.map((v, i) => ({ name: (spec.labels || [])[i] || String(i + 1), value: v.values ? v.values[0] : v.value ?? 0 })),
      label: { fontFamily: "PT Sans", fontSize: 12 },
    }];
  }
  return values.map((s, i) => {
    const base = {
      name: s.name || `Series ${i + 1}`,
      data: s.values || [],
      type: spec.type === "scatter" ? "scatter" : spec.type === "line" || spec.type === "area" ? "line" : "bar",
      itemStyle: { color: s.color || palette[i % palette.length] },
      lineStyle: { width: 3, color: s.color || palette[i % palette.length] },
      symbolSize: spec.type === "scatter" ? 10 : 7,
      smooth: true,
    };
    if (spec.type === "stacked_bar") base.stack = "total";
    if (spec.type === "area") base.areaStyle = { opacity: 0.25, color: s.color || palette[i % palette.length] };
    if (spec.type !== "scatter" && spec.type !== "line" && spec.type !== "area") base.barMaxWidth = 46;
    return base;
  });
}

const option = {
  backgroundColor: "#ffffff",
  animation: false,
  color: palette,
  title: { text: spec.title || "", left: "center", textStyle: { fontFamily: "PT Sans", fontSize: 20, fontWeight: 600, color: "#1b1830" } },
  tooltip: {},
  legend: { bottom: 0, textStyle: { fontFamily: "PT Sans", fontSize: 13, color: "#55506e" } },
  grid: { left: 72, right: 30, top: spec.title ? 72 : 36, bottom: 70 },
  textStyle: { fontFamily: "PT Sans" },
  xAxis: spec.type === "scatter" ? { type: "value", name: spec.x_axis || "" } : { type: "category", data: spec.labels || [], axisLabel: { color: "#55506e" } },
  yAxis: { type: "value", name: spec.y_axis || "", axisLabel: { color: "#55506e" }, splitLine: { lineStyle: { color: "#e1dfea" } } },
  series: series(),
};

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
