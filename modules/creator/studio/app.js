const $ = (id) => document.getElementById(id);
const STORAGE_KEY = "creator.picks.v1";
const SVG_NS = "http://www.w3.org/2000/svg";

const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

let state = null;
let savedOnly = false;
let sortMode = "heat"; // "heat" | "rise" | "stay"
let briefOnly = false;
let queryFilter = "";
let chartMode = "sources";
let selectedId = "";
let picks = loadPicks();
let visibleRows = [];
let displayedHeatNum = null;
let heatAnimFrame = 0;
let toastTimer = 0;

// Spotlight 状态
let spotlightOpen = false;
let spotlightIndex = 0;
let spotlightActions = [];

// WebGL 流体目标情绪：+1 飙升冰青 | 0 平稳珠光 | -1 回落/历史暖珀
let fluidTargetMood = 0.4;

function loadPicks() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
    const valid = Object.entries(raw).filter(
      ([k, x]) => k === "douyin:" + x?.id && /^\d+$/.test(String(x?.id)) && typeof x?.heat === "string" && x.heat.length > 0,
    );
    const cleaned = Object.fromEntries(valid);
    if (valid.length !== Object.keys(raw).length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return {};
  }
}

function pickKey(x) {
  return "douyin:" + x.id;
}

function savePicks(next) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    picks = next;
    return true;
  } catch {
    showToast("浏览器无法写入本地收藏，请检查存储权限");
    return false;
  }
}

window.addEventListener("storage", (e) => {
  if (e.key === STORAGE_KEY) {
    picks = loadPicks();
    render();
  }
});

/* =========================================================
   工具函数：时间、热度数值解析、安全 DOM 创建、剪贴板
   ========================================================= */
function stampOf(at) {
  if (!at || !Number.isFinite(at)) return "历史记录";
  return state?.times?.[at] || "历史记录";
}

function shortClockOf(at) {
  if (!at || !Number.isFinite(at)) return "--:--";
  const mapped = state?.times?.[at];
  if (mapped) {
    const m = mapped.match(/(\d{2}:\d{2})/);
    if (m) return m[1];
  }
  return "历史";
}

function formatDuration(min) {
  if (!Number.isFinite(min) || min <= 0) return "首次采样";
  if (min >= 60) {
    const h = Math.floor(min / 60);
    const r = min % 60;
    return h + "小时" + (r ? r + "分" : "");
  }
  return min + "分钟";
}

function formatDurationCompact(min) {
  if (!Number.isFinite(min) || min <= 0) return "首次";
  const h = Math.floor(min / 60);
  const r = min % 60;
  if (h > 0) return `${h}h ${String(r).padStart(2, "0")}m`;
  return `${r}m`;
}

function parseHeatDisplay(heatStr) {
  const clean = String(heatStr || "").replace(/(?:热度|赞)$/, "").trim();
  const m = clean.match(/^(\d+(?:\.\d+)?)(万|亿)?$/);
  if (!m) return { numText: clean || "—", unitText: heatStr.endsWith("赞") ? "赞" : "热度", rawWan: null };
  const num = Number(m[1]);
  const unit = m[2] || "";
  const rawWan = unit === "亿" ? num * 10000 : unit === "万" ? num : num / 10000;
  const formatted = num >= 1000 ? num.toLocaleString("zh-CN", { maximumFractionDigits: 1 }) : m[1];
  return { numText: formatted, unitText: unit + (heatStr.endsWith("赞") ? "赞" : "热度"), rawWan, unit };
}

function formatHeatValue(val) {
  if (val == null || !Number.isFinite(val)) return "—";
  if (val >= 1e8) return (val / 1e8).toFixed(2).replace(/\.?0+$/, "") + "亿";
  if (val >= 1e4) {
    const wan = val / 1e4;
    return (wan >= 1000 ? wan.toLocaleString("zh-CN", { maximumFractionDigits: 1 }) : wan.toFixed(1).replace(/\.0$/, "")) + "万";
  }
  return val.toLocaleString("zh-CN");
}

function formatHeatDelta(hd) {
  if (hd == null || !Number.isFinite(hd)) return "";
  if (hd === 0) return "点赞持平";
  const abs = Math.abs(hd);
  const txt = abs >= 10000 ? (abs / 10000).toFixed(1).replace(/\.0$/, "") + "万" : abs.toLocaleString("zh-CN");
  return (hd > 0 ? "+" : "-") + txt;
}

function deltaTone(delta) {
  return delta > 0 ? "up" : delta < 0 ? "down" : "flat";
}

function deltaLabel(delta) {
  if (delta == null) return "新入榜";
  if (delta > 0) return `↑ ${delta} 位`;
  if (delta < 0) return `↓ ${-delta} 位`;
  return "持平";
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function showToast(msg) {
  const t = $("toast-pill");
  if (!t) return;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.hidden = true;
  }, 2200);
}

async function copyToClipboard(text, successMsg = "✓ 已复制到剪贴板") {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
      return;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    showToast(ok ? successMsg : "复制失败，请手动选中复制");
  } catch {
    showToast("复制失败，请手动选中复制");
  }
}

function speedLabel(x) {
  return x.speed == null ? "速度未知" : "约 " + x.speed.toLocaleString("zh-CN") + " 次/时";
}

function dateLabel(x) {
  return x.publishedDay ? x.publishedDay+"发布" : "发布时间未知";
}

function topicUrl(x) {
  if (x.video) return "https://www.douyin.com/video/" + encodeURIComponent(x.id);
  return "https://www.douyin.com/hot/" + encodeURIComponent(x.id) + "/" + encodeURIComponent(x.title);
}

function buildMarkdownBrief(x, board) {
  const old = Boolean(x.archived || board?.stale || board?.failure);
  const lines = [
    `# ${x.title}`,
    `- 样本排名： #${x.rank}${old ? "（历史快照）" : ""}`,
    `- 代表视频：${x.heat}${!old && x.delta != null ? `（近 ${formatDuration(x.minutes)} ${deltaLabel(x.delta)}${x.heatDelta ? "，" + formatHeatDelta(x.heatDelta) : ""}）` : ""}`,
    `- 采样时间：${x.peakAt ? stampOf(x.peakAt)+" 观测峰值" : old ? "历史样本" : stampOf(board.at)}`,
    `- 原作链接：${topicUrl(x)}`,
  ];
  if (x.suggestion && !old) {
    lines.push(
      "",
      `## Astra 高推理 · 拍摄建议（${x.suggestion.date}）`,
      `1. **悬念切入**：${x.suggestion.angle}`,
      `2. **半日对照实测**：${x.suggestion.demo}`,
      `3. **开拍前核实**：${x.suggestion.check}`,
    );
  }
  return lines.join("\n");
}

/* =========================================================
   物理弹簧滑块同步引擎（macOS Sliding Pill Glider）
   ========================================================= */
function syncGlider(trackEl) {
  if (!trackEl) return;
  const glider = trackEl.querySelector(".seg-glider");
  const active = trackEl.querySelector('.seg-btn[aria-pressed="true"]');
  if (!glider || !active) return;
  const left = active.offsetLeft;
  const width = active.offsetWidth;
  if (width > 0) {
    glider.style.width = `${width}px`;
    glider.style.transform = `translateX(${left - 3}px)`;
  }
}

function syncAllGliders() {
  syncGlider($("view-seg"));
  syncGlider($("chart-mode-seg"));
  syncGlider($("sort-seg"));
}

window.addEventListener("resize", () => requestAnimationFrame(syncAllGliders));

/* =========================================================
   单调三次埃尔米特样条插值（Monotone Cubic Spline -> SVG Path）
   保证平滑曲线经过每一个真实采样点且绝不越界过冲
   ========================================================= */
function monotoneSplinePath(points) {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  if (n === 2) {
    return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)} L ${points[1][0].toFixed(1)} ${points[1][1].toFixed(1)}`;
  }

  const dx = [];
  const dy = [];
  const m = [];
  for (let i = 0; i < n - 1; i++) {
    const dxi = Math.max(0.001, points[i + 1][0] - points[i][0]);
    const dyi = points[i + 1][1] - points[i][1];
    dx.push(dxi);
    dy.push(dyi);
    m.push(dyi / dxi);
  }

  const tangents = [m[0]];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents.push(0);
    } else {
      const common = dx[i - 1] + dx[i];
      tangents.push((3 * common) / ((common + dx[i]) / m[i - 1] + (common + dx[i - 1]) / m[i]));
    }
  }
  tangents.push(m[n - 2]);

  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const scale = 3 / h;
        tangents[i] = scale * a * m[i];
        tangents[i + 1] = scale * b * m[i];
      }
    }
  }

  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const step = dx[i] / 3;
    const c1x = p0[0] + step;
    const c1y = p0[1] + tangents[i] * step;
    const c2x = p1[0] - step;
    const c2y = p1[1] - tangents[i + 1] * step;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}`;
  }
  return d;
}

/* =========================================================
   列表内联迷你 Sparkline 走势图
   ========================================================= */
function buildSparkline(x) {
  const h = x.history || [];
  const w = 114;
  const height = 30;
  const svg = svgEl("svg", { viewBox: `0 0 ${w} ${height}`, "aria-hidden": "true" });

  if (h.length <= 1) {
    svg.append(
      svgEl("line", { x1: 24, y1: 15, x2: 102, y2: 15, stroke: "#cbd4e4", "stroke-width": 1.6, "stroke-dasharray": "3 3" }),
      svgEl("circle", { cx: 102, cy: 15, r: 2.8, fill: "#4658e8" }),
    );
    return svg;
  }

  const ranks = h.map((p) => p.rank);
  const low = Math.max(1, Math.min(...ranks) - 2);
  const high = Math.max(...ranks) + 2;
  const tMin = h[0].at;
  const tSpan = Math.max(1, h.at(-1).at - tMin);

  const pts = h.map((p) => [
    5 + ((w - 13) * (p.at - tMin)) / tSpan,
    4 + ((height - 8) * (p.rank - low)) / Math.max(1, high - low),
  ]);

  const tone = deltaTone(x.delta);
  const stroke = tone === "down" ? "#c96d21" : tone === "up" ? "#0e8358" : "#5e6ad2";
  const endDotColor = tone === "down" ? "#c96d21" : tone === "up" ? "#0e8358" : "#6a7486";

  svg.append(
    svgEl("path", {
      d: monotoneSplinePath(pts),
      fill: "none",
      stroke,
      "stroke-width": 2.15,
      "stroke-linecap": "round",
    }),
    svgEl("circle", {
      cx: pts.at(-1)[0].toFixed(1),
      cy: pts.at(-1)[1].toFixed(1),
      r: 2.9,
      fill: endDotColor,
    }),
  );
  return svg;
}

/* =========================================================
   主舞台右半舱：可交互双模发光曲线与磁吸毛玻璃游标
   ========================================================= */
function renderInteractiveChart(x, board) {
  const stage = $("chart-stage");
  const heading = $("chart-heading");
  const subtitle = $("chart-subtitle");
  stage.replaceChildren();

  for (const btn of $("chart-mode-seg").querySelectorAll(".seg-btn")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.chartMode === chartMode));
  }
  requestAnimationFrame(() => syncGlider($("chart-mode-seg")));

  $("chart-mode-seg").hidden = !x || !x.video;
  if (!x || !x.video || chartMode === "sources") {
    const sources = x?.sources || [];
    heading.textContent = x ? "选题来源" : "搜索范围";
    subtitle.textContent = x ? (sources.length ? sources.length+" 条视频 · "+(x.creators || "未知")+" 位作者" : "历史收藏")
      : "从抖音视频中发现 AI 选题";
    const panel = el("div", "source-panel");
    if (!sources.length) {
      const tags = el("div","query-tags");
      for (const term of board.searchTerms || []) tags.append(el("span","",term));
      panel.append(tags, el("p","chart-sub","每组最多 12 条，合并重复视频和同一事件。"));
    }
    for (const v of sources) {
      const link = el("a","source-entry");
      link.href = topicUrl({id:v.id,video:true});
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.append(el("b","",v.title+" ↗"),
        el("small","",[v.author ? "@"+v.author : "作者未知",dateLabel(v),v.likes==null?"点赞未知":v.likes.toLocaleString()+" 赞",
          v.comments!=null?v.comments+" 评论":"",v.shares!=null?v.shares+" 分享":""].filter(Boolean).join(" · ")),
        el("small","","搜索词 · "+v.keywords.join(" / ")));
      panel.append(link);
    }
    stage.append(panel);
    return;
  }

  const rawHistory = Array.isArray(x.history) ? x.history : [];
  const isHeatMode = chartMode === "heat";
  const series = isHeatMode ? rawHistory.filter((p) => p.heat != null && Number.isFinite(p.heat)) : rawHistory;

  heading.textContent = isHeatMode ? "24 小时点赞记录" : "24 小时样本排名";

  if (series.length <= 1) {
    subtitle.textContent = rawHistory.length <= 1 ? "本轮首次看到这条视频" : "有效点赞记录不足 2 个";
    const beacon = el("div", "single-point-stage");
    const ring = el("div", "radar-ring");
    ring.append(el("div", "radar-core"));
    const title = el("strong", "", `当前样本 #${String(x.rank).padStart(2, "0")} · ${x.heat}`);
    title.style.fontSize = "14px";
    const tip = el(
      "p",
      "chart-sub",
      "再次手动采集到同一视频后，这里会显示它的变化。",
    );
    tip.style.maxWidth = "340px";
    beacon.append(ring, title, tip);
    stage.append(beacon);
    return;
  }

  const first = series[0];
  const last = series.at(-1);
  const peakRank = Math.min(...rawHistory.map((p) => p.rank));
  subtitle.textContent = `${shortClockOf(first.at)} #${String(first.rank).padStart(2, "0")} → ${shortClockOf(last.at)} #${String(last.rank).padStart(2, "0")} · 峰值 #${String(peakRank).padStart(2, "0")}（${series.length} 次采集）`;

  const W = 540;
  const H = 224;
  const padL = 44;
  const padR = 16;
  const padT = 22;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const tMin = first.at;
  const tSpan = Math.max(1, last.at - tMin);

  let yToCoord;
  let yTicks = [];

  if (!isHeatMode) {
    const ranks = series.map((p) => p.rank);
    const minR = Math.max(1, Math.min(...ranks) - 2);
    const maxR = Math.max(minR + 3, Math.max(...ranks) + 2);
    yToCoord = (p) => padT + (plotH * (p.rank - minR)) / Math.max(1, maxR - minR);
    const mid1 = Math.round(minR + (maxR - minR) / 3);
    const mid2 = Math.round(minR + ((maxR - minR) * 2) / 3);
    yTicks = [...new Set([minR, mid1, mid2, maxR])].map((r) => ({
      y: padT + (plotH * (r - minR)) / Math.max(1, maxR - minR),
      label: "#" + String(r).padStart(2, "0"),
    }));
  } else {
    const heats = series.map((p) => p.heat);
    const minH = Math.min(...heats);
    const maxH = Math.max(...heats);
    const padVal = Math.max(2, (maxH - minH) * 0.18);
    const lowH = Math.max(0, minH - padVal);
    const highH = maxH + padVal;
    yToCoord = (p) => padT + plotH * (1 - (p.heat - lowH) / Math.max(1, highH - lowH));
    yTicks = [highH, lowH + ((highH - lowH) * 2) / 3, lowH + (highH - lowH) / 3, lowH].map((v) => ({
      y: padT + plotH * (1 - (v - lowH) / Math.max(1, highH - lowH)),
      label: formatHeatValue(Math.round(v)),
    }));
  }

  const pts = series.map((p) => [
    padL + (plotW * (p.at - tMin)) / tSpan,
    yToCoord(p),
  ]);

  const tone = deltaTone(x.delta);
  const strokeMain = tone === "down" ? "#c96d21" : "#4658e8";
  const strokeEnd = tone === "down" ? "#d97706" : tone === "up" ? "#0e8358" : "#4658e8";

  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, "aria-label": heading.textContent });
  const defs = svgEl("defs");

  const areaGrad = svgEl("linearGradient", { id: "studioAreaGrad", x1: "0", y1: "0", x2: "0", y2: "1" });
  areaGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": strokeMain, "stop-opacity": "0.22" }),
    svgEl("stop", { offset: "78%", "stop-color": strokeMain, "stop-opacity": "0.04" }),
    svgEl("stop", { offset: "100%", "stop-color": strokeMain, "stop-opacity": "0" }),
  );

  const lineGrad = svgEl("linearGradient", { id: "studioLineGrad", x1: "0", y1: "0", x2: "1", y2: "0" });
  lineGrad.append(
    svgEl("stop", { offset: "0%", "stop-color": tone === "down" ? "#e49b5c" : "#7787ff" }),
    svgEl("stop", { offset: "60%", "stop-color": strokeMain }),
    svgEl("stop", { offset: "100%", "stop-color": strokeEnd }),
  );

  defs.append(areaGrad, lineGrad);
  svg.append(defs);

  // Y 轴刻度与水平参考线
  const gridGroup = svgEl("g", { "font-family": "SF Mono, JetBrains Mono, monospace", "font-size": "10.5", fill: "#939eb1" });
  yTicks.forEach((tick, idx) => {
    const txt = svgEl("text", { x: "2", y: (tick.y + 3.5).toFixed(1) });
    txt.textContent = tick.label;
    const line = svgEl("line", {
      x1: padL,
      y1: tick.y.toFixed(1),
      x2: W - padR,
      y2: tick.y.toFixed(1),
      stroke: "#e4e9f3",
      ...(idx < yTicks.length - 1 ? { "stroke-dasharray": "3 4" } : {}),
    });
    gridGroup.append(txt, line);
  });
  svg.append(gridGroup);

  // 平滑曲线与渐变面积填充
  const curveD = monotoneSplinePath(pts);
  const bottomY = (padT + plotH).toFixed(1);
  const areaD = `${curveD} L ${pts.at(-1)[0].toFixed(1)} ${bottomY} L ${pts[0][0].toFixed(1)} ${bottomY} Z`;

  svg.append(svgEl("path", { d: areaD, fill: "url(#studioAreaGrad)" }));

  const scrubberLine = svgEl("line", {
    x1: pts.at(-1)[0].toFixed(1),
    y1: padT - 6,
    x2: pts.at(-1)[0].toFixed(1),
    y2: bottomY,
    stroke: strokeMain,
    "stroke-width": "1.3",
    "stroke-dasharray": "3 3",
    opacity: "0.55",
  });
  svg.append(scrubberLine);

  svg.append(
    svgEl("path", {
      d: curveD,
      fill: "none",
      stroke: "url(#studioLineGrad)",
      "stroke-width": "2.8",
      "stroke-linecap": "round",
    }),
  );

  // 采样节点
  const nodesGroup = svgEl("g", { fill: "#ffffff", stroke: strokeMain, "stroke-width": "1.9" });
  const stepSkip = pts.length > 16 ? Math.ceil(pts.length / 12) : 1;
  pts.forEach(([cx, cy], idx) => {
    if (idx !== 0 && idx !== pts.length - 1 && idx % stepSkip !== 0) return;
    nodesGroup.append(svgEl("circle", { cx: cx.toFixed(1), cy: cy.toFixed(1), r: idx === pts.length - 1 ? "3.6" : "2.8" }));
  });
  svg.append(nodesGroup);

  // 磁吸高亮光环圆点
  const activeHalo = svgEl("circle", { r: "9", fill: strokeMain, opacity: "0.16" });
  const activeDot = svgEl("circle", { r: "4.8", fill: strokeMain, stroke: "#ffffff", "stroke-width": "2.2" });
  svg.append(activeHalo, activeDot);

  // X 轴时间刻度（首、中段、尾）
  const xGroup = svgEl("g", { "font-family": "SF Mono, JetBrains Mono, monospace", "font-size": "10.5", fill: "#8b96a9" });
  const xIdxSet = [...new Set([0, Math.floor((series.length - 1) * 0.33), Math.floor((series.length - 1) * 0.66), series.length - 1])];
  xIdxSet.forEach((idx) => {
    const isLast = idx === series.length - 1;
    const tx = Math.min(W - padR - 34, Math.max(padL - 4, pts[idx][0] - 16));
    const label = svgEl("text", {
      x: tx.toFixed(1),
      y: (H - 8).toFixed(1),
      ...(isLast ? { fill: "#0d1117", "font-weight": "600" } : {}),
    });
    label.textContent = shortClockOf(series[idx].at);
    xGroup.append(label);
  });
  svg.append(xGroup);

  // 毛玻璃悬浮气泡卡
  const popover = el("div", "chart-popover");
  const popTime = el("div", "pop-time");
  const popMain = el("div", "pop-main");
  popover.append(popTime, popMain);

  function setScrubberIndex(idx) {
    const clamped = Math.max(0, Math.min(series.length - 1, idx));
    const pt = pts[clamped];
    const item = series[clamped];

    scrubberLine.setAttribute("x1", pt[0].toFixed(1));
    scrubberLine.setAttribute("x2", pt[0].toFixed(1));
    activeHalo.setAttribute("cx", pt[0].toFixed(1));
    activeHalo.setAttribute("cy", pt[1].toFixed(1));
    activeDot.setAttribute("cx", pt[0].toFixed(1));
    activeDot.setAttribute("cy", pt[1].toFixed(1));

    const isLatest = clamped === series.length - 1;
    const isPeak = item.rank === peakRank;
    popTime.textContent = `${stampOf(item.at)} 采样${isLatest ? " · 最新" : isPeak ? " · 期间峰值" : ""}`;

    popMain.replaceChildren();
    popMain.append(el("span", "", `样本 #${String(item.rank).padStart(2, "0")}`));
    if (item.heat != null) {
      const sep = el("span", "", "|");
      sep.style.color = "#cbd2e1";
      popMain.append(sep, el("span", "", formatHeatValue(item.heat)));
    }
    if (clamped > 0) {
      const diffFromStart = series[0].rank - item.rank;
      const badge = el(
        "span",
        "pop-delta " + deltaTone(diffFromStart),
        diffFromStart > 0 ? `较入榜 ↑${diffFromStart}` : diffFromStart < 0 ? `较入榜 ↓${-diffFromStart}` : "与入榜持平",
      );
      popMain.append(badge);
    }

    // 计算气泡水平偏移，防止超出卡片左右边缘
    const stageWidth = stage.clientWidth || 500;
    const ratioX = pt[0] / W;
    const popWidth = popover.offsetWidth || 195;
    const desiredLeft = ratioX * stageWidth - popWidth * 0.5;
    const safeLeft = Math.max(8, Math.min(stageWidth - popWidth - 8, desiredLeft));
    popover.style.transform = `translateX(${safeLeft.toFixed(1)}px)`;
  }

  stage.append(svg, popover);

  // 默认高亮最新采样点
  requestAnimationFrame(() => setScrubberIndex(series.length - 1));

  function handlePointer(clientX) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const dist = Math.abs(pts[i][0] - svgX);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setScrubberIndex(best);
  }

  svg.addEventListener("pointermove", (e) => handlePointer(e.clientX));
  svg.addEventListener("pointerdown", (e) => handlePointer(e.clientX));
  svg.addEventListener("pointerleave", () => setScrubberIndex(series.length - 1));
}

/* =========================================================
   46px 热度主数字平滑插值动画
   ========================================================= */
function animateHeatNumber(node, heatStr) {
  const parsed = parseHeatDisplay(heatStr);
  cancelAnimationFrame(heatAnimFrame);

  if (parsed.rawWan == null || reducedMotionQuery.matches || displayedHeatNum == null) {
    displayedHeatNum = parsed.rawWan;
    node.textContent = parsed.numText;
    return;
  }

  const targetDisplayNum = Number(String(heatStr).replace(/热度$/, "").match(/^(\d+(?:\.\d+)?)/)?.[1]);
  if (!Number.isFinite(targetDisplayNum)) {
    node.textContent = parsed.numText;
    return;
  }

  const startNum = displayedHeatNum;
  const endNum = targetDisplayNum;
  displayedHeatNum = endNum;

  if (Math.abs(endNum - startNum) < 0.05) {
    node.textContent = parsed.numText;
    return;
  }

  const hasDecimal = parsed.numText.includes(".");
  const startTime = performance.now();
  const dur = 260;

  function step(now) {
    const t = Math.min(1, (now - startTime) / dur);
    const eased = 1 - Math.pow(1 - t, 4);
    const cur = startNum + (endNum - startNum) * eased;
    if (t >= 1) {
      node.textContent = parsed.numText;
    } else {
      node.textContent = cur >= 1000
        ? cur.toLocaleString("zh-CN", { minimumFractionDigits: hasDecimal ? 1 : 0, maximumFractionDigits: hasDecimal ? 1 : 0 })
        : hasDecimal ? cur.toFixed(1) : String(Math.round(cur));
      heatAnimFrame = requestAnimationFrame(step);
    }
  }
  heatAnimFrame = requestAnimationFrame(step);
}

/* =========================================================
   主舞台左半舱 & 移动端抽屉渲染
   ========================================================= */
function buildFallbackPods(x, old) {
  if (old) {
    return [
      { title: "01 · 历史快照说明", body: "该样本为离榜快照或当前暂无最新采样，不再计算涨跌对比，仅保留作选题参考。" },
      { title: "02 · 开拍前复核", body: "建议先点开抖音原作查看最新讨论与近期新增高赞视频，确认话题是否仍有长尾热度。" },
      { title: "03 · 素材与事实校验", body: "核实话题关联模型或产品官方发布时间、实测入口及演示边界，避免引用过时传闻。" },
    ];
  }

  return [
    { title: "视频来源", body: x.author ? "@"+x.author+" · "+dateLabel(x) : dateLabel(x) },
    { title: "命中搜索词", body: x.keywords?.join(" / ") || "未知" },
    { title: "开拍前核实", body: "这是关键词候选。先查看原视频，再核对产品版本、官方来源和演示条件。" },
  ];
}

function renderHeroStage(x, idxInList, board) {
  const left = $("hero-left");
  left.replaceChildren();

  const teaser = $("mobile-hero-teaser");

  $("hero-stage").classList.toggle("no-topic", !x);
  if (!x) {
    fluidTargetMood = 0.0;
    teaser.hidden = true;
    const wrap = el("div");
    const filtered = queryFilter || briefOnly || sortMode !== "heat";
    const title = el("h1", "hero-title", savedOnly ? "收藏夹暂无符合条件的话题"
      : board.busy ? "正在查找 AI 选题" : board.failure ? "本轮搜索未完成" : board.stale ? "搜索抖音 AI 视频"
      : filtered ? "暂无符合筛选条件的话题" : `已采集 ${board.total} 条视频，暂未筛出相关选题`);
    const sub = el(
      "p",
      "pod-body",
      savedOnly ? "可在「AI 选题」中收藏感兴趣的选题。"
        : board.busy ? board.review : board.failure || board.stale ? (board.failure || "从近 7 天的搜索结果中找出值得跟进的事件，查看原视频和拍摄建议。")
        : filtered ? "可切换到互动速度，清除搜索或编导方案筛选。"
        : board.review || "当前榜单暂未匹配到 AI 话题。",
    );
    sub.style.marginTop = "10px";
    wrap.append(title, sub);
    if (!savedOnly && !board.at && !board.busy && !board.failure) {
      const start = el("button","btn-primary","开始搜索 →");
      start.type = "button";
      start.disabled = collectingNow;
      start.onclick = triggerCollectNow;
      wrap.append(start,el("p","chart-sub","首次使用请在弹出的 Edge 窗口完成抖音验证。"));
    }
    left.append(wrap);
    renderInteractiveChart(null, board);
    return;
  }

  const old = Boolean(x.archived || board?.stale || board?.failure);
  const tone = old ? "flat" : deltaTone(x.delta);
  fluidTargetMood = old ? -0.45 : tone === "up" ? 1.0 : tone === "down" ? -0.85 : 0.15;

  const h = x.history || [];
  const stayMinutes = h.length > 1 ? Math.round((h.at(-1).at - h[0].at) / 60000) : 0;
  const peakRank = h.length ? Math.min(...h.map((p) => p.rank)) : x.rank;
  const key = pickKey(x);
  const isSaved = Boolean(picks[key]);

  // 1) 顶部眉栏
  const headBlock = el("div");
  const eyebrowRow = el("div", "eyebrow-row");
  const pills = el("div", "eyebrow-pills");

  const rankBadgeText = old
    ? `历史快照 · 原榜 #${String(x.rank).padStart(2, "0")}`
    : `TOP ${String(idxInList + 1).padStart(2, "0")} · 视频样本 #${String(x.rank).padStart(2, "0")}`;
  pills.append(el("span", "pill-tag pill-rank", rankBadgeText));

  if (x.suggestion && !old) {
    pills.append(el("span", "pill-tag pill-astra", "✦ Astra 高推理 · 编导精选"));
  } else if (!old) {
    const phaseText = tone === "up" ? "▲ 势能上升期" : tone === "down" ? "▼ 排名回落期" : "● 持续观察期";
    pills.append(el("span", `pill-tag pill-phase-${tone}`, phaseText));
  }

  const fluidLabel = x.peakAt ? stampOf(x.peakAt)+" 观测峰值" : old ? "历史样本" : `${stampOf(board.at)} 采样`;
  eyebrowRow.append(pills, el("span", "astra-stamp", fluidLabel));

  const titleEl = el("h1", "hero-title", x.title);
  headBlock.append(eyebrowRow, titleEl);

  // 2) 46px 雕塑感大号热度与动量条
  const metricStrip = el("div", "hero-metric-strip");
  const heatParsed = parseHeatDisplay(x.heat);
  const heatWrap = el("div");
  const giantNum = el("span", "giant-heat");
  animateHeatNumber(giantNum, x.heat);
  const giantUnit = el("span", "giant-unit", heatParsed.unitText);
  heatWrap.append(giantNum, giantUnit);
  metricStrip.append(heatWrap);

  const hdText = !old ? formatHeatDelta(x.heatDelta) : "";
  const chipParts = [];
  if (old) chipParts.push("历史快照");
  else {
    chipParts.push(deltaLabel(x.delta));
    if (hdText && hdText !== "点赞持平") chipParts.push(`${hdText} (${formatDuration(x.minutes)})`);
    else if (x.minutes > 0) chipParts.push(`对比 ${formatDuration(x.minutes)}前`);
  }
  metricStrip.append(el("span", `momentum-chip ${tone}`, chipParts.join(" · ")));

  const subStats = el("div", "sub-stats");
  subStats.append(el("b","",speedLabel(x)), el("span","",dateLabel(x)));
  if (x.author) subStats.append(el("span","", "@"+x.author));
  metricStrip.append(subStats);

  // 3) 3 枚横向 macOS Bento 灵感舱
  const podsGrid = el("div", "bento-pods");
  const podItems =
    x.suggestion && !old
      ? [
          { title: "✦ 悬念切入", num: "01", body: x.suggestion.angle, accent: true },
          { title: "✦ 半日对照实测", num: "02", body: x.suggestion.demo, accent: true },
          { title: "✦ 开拍前核实", num: "03", body: x.suggestion.check, accent: true },
        ]
      : buildFallbackPods(x, old).map((p, i) => ({ title: p.title, num: `0${i + 1}`, body: p.body, accent: false }));

  for (const item of podItems) {
    const pod = el("div", "bento-pod");
    const pHead = el("div", "pod-head" + (item.accent ? "" : " neutral"));
    pHead.append(el("span", "", item.title));
    const copyPodBtn = el("button", "pod-copy-btn", "复制");
    copyPodBtn.type = "button";
    copyPodBtn.title = "单独复制此条内容";
    copyPodBtn.onclick = () => copyToClipboard(`${item.title}：${item.body}`, `✓ 已复制「${item.title.replace(/^✦\s*/, "")}」`);
    pHead.append(copyPodBtn);
    pod.append(pHead, el("p", "pod-body", item.body));
    podsGrid.append(pod);
  }

  // 4) 底部触感动作栏
  const actionsRow = el("div", "hero-actions");
  const btnGroup = el("div", "btn-group");

  const openLink = el("a", "btn-primary");
  openLink.href = topicUrl(x);
  openLink.target = "_blank";
  openLink.rel = "noopener noreferrer";
  openLink.append(el("span", "", "打开抖音原作"), el("span", "", "↗"));

  const saveBtn = el("button", "btn-glass" + (isSaved ? " saved" : ""), isSaved ? "★ 已收藏选题" : "☆ 收藏选题");
  saveBtn.type = "button";
  saveBtn.setAttribute("aria-pressed", String(isSaved));
  saveBtn.onclick = () => toggleSaveTopic(x);

  const copyBtn = el("button", "btn-glass", "复制完整简报");
  copyBtn.type = "button";
  copyBtn.onclick = () => copyToClipboard(buildMarkdownBrief(x, board), "✓ 已复制 Markdown 选题简报");

  btnGroup.append(openLink, saveBtn, copyBtn);
  actionsRow.append(btnGroup);

  if (x.suggestion && !old) {
    actionsRow.append(el("span", "astra-stamp", `拍摄建议生成于 ${x.suggestion.date}`));
  } else {
    actionsRow.append(el("span", "astra-stamp", "开拍前请点开原作核实事实与演示条件"));
  }

  left.append(headBlock, metricStrip, podsGrid, actionsRow);

  // 同步移动端抽屉顶部快捷按钮
  const sheetSave = $("sheet-save-btn");
  const sheetCopy = $("sheet-copy-btn");
  if (sheetSave) {
    sheetSave.textContent = isSaved ? "★ 已收藏" : "☆ 收藏";
    sheetSave.style.color = isSaved ? "#b45d0e" : "";
    sheetSave.onclick = () => toggleSaveTopic(x);
  }
  if (sheetCopy) {
    sheetCopy.onclick = () => copyToClipboard(buildMarkdownBrief(x, board), "✓ 已复制 Markdown 选题简报");
  }

  // 同步移动端首屏焦点速览卡
  teaser.hidden = false;
  teaser.replaceChildren();
  const mTop = el("div", "mht-top");
  mTop.append(
    el("span", "pill-tag pill-rank", rankBadgeText),
    el("span", "pill-tag " + (x.suggestion && !old ? "pill-astra" : `pill-phase-${tone}`), x.suggestion && !old ? "✦ 编导精选 · 点击展开" : "点击查看走势与研判 →"),
  );
  const mTitle = el("div", "mht-title", x.title);
  const mBottom = el("div", "mht-bottom");
  const mHeatWrap = el("div");
  mHeatWrap.append(el("span", "mht-heat", heatParsed.numText), el("span", "giant-unit", heatParsed.unitText));
  mBottom.append(mHeatWrap, el("span", `delta-pill ${tone}`, old ? "历史快照" : deltaLabel(x.delta)));
  teaser.append(mTop, mTitle, mBottom);
  teaser.onclick = () => openMobileSheet();

  // 渲染右侧交互式趋势曲线
  renderInteractiveChart(x, board);
}

function toggleSaveTopic(x) {
  const key = pickKey(x);
  const next = { ...picks };
  const wasSaved = Boolean(next[key]);
  if (wasSaved) {
    delete next[key];
  } else {
    next[key] = { ...x, archived: true, delta: null, heatDelta: null };
  }
  if (savePicks(next)) {
    showToast(wasSaved ? "已移出本地收藏夹" : "★ 已收藏选题快照（掉榜后仍可查看）");
    render();
  }
}

/* =========================================================
   移动端液态玻璃弹性抽屉控制
   ========================================================= */
function openMobileSheet() {
  if (window.innerWidth > 900) return;
  $("sheet-backdrop").hidden = false;
  $("hero-stage").classList.add("sheet-open");
}

function closeMobileSheet() {
  $("sheet-backdrop").hidden = true;
  $("hero-stage").classList.remove("sheet-open");
}

$("sheet-close").onclick = closeMobileSheet;
$("sheet-backdrop").onclick = closeMobileSheet;

/* =========================================================
   列表过滤、排序与全界面同步渲染
   ========================================================= */
function getFilteredRows() {
  if (!state?.board) return [];
  const board = state.board;
  const issue = Boolean(board.failure || board.stale);

  let rows = board.rows.filter((x) => !savedOnly || picks[pickKey(x)]);
  if (savedOnly) {
    const offlineSnapshots = Object.values(picks).filter((x) => !rows.some((r) => r.id === x.id));
    rows = [...rows, ...offlineSnapshots];
  }

  if (sortMode === "rise") rows.sort((a,b)=>(b.likes ?? -1)-(a.likes ?? -1));
  if (sortMode === "stay") rows.sort((a,b)=>(b.publishedAt ?? 0)-(a.publishedAt ?? 0));

  if (briefOnly) {
    rows = rows.filter((x) => Boolean(x.suggestion && !x.archived && !issue));
  }

  const q = queryFilter.trim().toLowerCase();
  if (q) {
    rows = rows.filter(
      (x) =>
        x.title.toLowerCase().includes(q) ||
        String(x.rank).includes(q) ||
        (x.suggestion && (x.suggestion.angle.toLowerCase().includes(q) || x.suggestion.demo.toLowerCase().includes(q))),
    );
  }

  return rows;
}

function render() {
  if (!state) return;
  const board = state.board;
  const savedCount = Object.keys(picks).length;
  const briefCount = (board.rows || []).filter((x) => Boolean(x.suggestion && !board.stale && !board.failure)).length;

  // 顶栏计数与分段滑块
  $("count-all").textContent = String((board.rows || []).length);
  $("count-saved").textContent = String(savedCount);
  $("tab-all").setAttribute("aria-pressed", String(!savedOnly));
  $("tab-saved").setAttribute("aria-pressed", String(savedOnly));

  // 状态呼吸灯与采样说明
  const issueMsg = board.busy ? board.review : board.failure || "";
  $("status-dot").classList.toggle("warn", Boolean(issueMsg));
  $("status-text").textContent = board.at
    ? `${shortClockOf(board.at)} 搜索 · ${board.total} 条视频 · ${board.rows.length} 个选题`
    : "仅手动搜索";

  $("status-text").title = issueMsg || board.review || "";
  const busy = collectingNow || board.busy;
  $("btn-collect").disabled = busy;
  $("btn-collect-text").textContent = busy ? (board.busy && board.review.includes("Codex") ? "识别中…" : "采集中…") : "立即采集";
  if (board.busy) $("status-text").textContent = board.review;
  const banner = $("notice-banner");
  if (issueMsg || board.review?.startsWith("只完成")) {
    banner.hidden = false;
    banner.replaceChildren();
    banner.append(el("span", "", issueMsg || board.review));
    const quickCollect = el("button", "banner-collect-btn", busy ? "处理中…" : "立即采集");
    quickCollect.type = "button";
    quickCollect.disabled = busy;
    quickCollect.onclick = () => triggerCollectNow();
    banner.append(quickCollect);
  } else {
    banner.hidden = true;
  }

  $("beijing-clock").textContent = `北京时间 ${stampOf(state.now)}`;

  // 排序滑块与编导方案筛选胶囊
  for (const btn of $("sort-seg").querySelectorAll(".seg-btn")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.sort === sortMode));
  }
  const briefBtn = $("filter-brief");
  briefBtn.setAttribute("aria-pressed", String(briefOnly));
  $("filter-brief-label").textContent = `仅看 Astra 编导方案 (${briefCount})`;

  const clearBtn = $("clear-query");
  if (queryFilter.trim()) {
    clearBtn.hidden = false;
    clearBtn.textContent = `关键词：“${queryFilter.trim()}” ×`;
  } else {
    clearBtn.hidden = true;
  }

  visibleRows = getFilteredRows();
  $("stream-count").textContent = `${visibleRows.length} 条话题`;

  $("stream-note").textContent = {
    heat: "按同题作者的每小时可见互动合计排序。缺少发布时间或点赞数时速度未知，排在已知值后。排名仅限本轮搜索样本。",
    rise: "按入选话题代表视频的可见点赞数排序。",
    stay: "按入选话题代表视频的发布时间排序，时间未知的排在后面。",
  }[sortMode];

  let activeTopic = visibleRows.find((x) => x.id === selectedId);
  if (!activeTopic) {
    activeTopic = visibleRows[0] || null;
    selectedId = activeTopic ? activeTopic.id : "";
  }
  const activeIdx = activeTopic ? visibleRows.indexOf(activeTopic) : -1;

  // 渲染动量列表
  const listEl = $("momentum-list");
  listEl.replaceChildren();

  if (visibleRows.length === 0) {
    const empty = el("div", "empty-card");
    empty.append(
      el("h3", "", savedOnly ? "暂无符合条件的收藏选题" : board.busy ? "正在整理本轮搜索结果"
        : board.failure ? "本次搜索未取得视频" : !board.at ? "等待首次搜索" : "暂无符合条件的抖音 AI 话题"),
      el("p", "", issueMsg || (queryFilter || briefOnly || sortMode !== "heat" ? "可切换到互动速度并清除筛选。"
        : savedOnly ? "收藏后可在这里查看话题。" : "点击「立即采集」后按提示登录抖音，搜索成功后使用一次 Codex 账号额度。")),
    );
    listEl.append(empty);
  } else {
    const maxStayMin = Math.max(
      180,
      ...visibleRows.map((r) => ((r.history?.length || 0) > 1 ? Math.round((r.history.at(-1).at - r.history[0].at) / 60000) : 30)),
    );

    visibleRows.forEach((x, idx) => {
      const isSelected = x === activeTopic;
      const old = Boolean(x.archived || board.stale || board.failure);
      const tone = old ? "flat" : deltaTone(x.delta);
      const h = x.history || [];
      const stayMin = h.length > 1 ? Math.round((h.at(-1).at - h[0].at) / 60000) : 0;

      const row = el("button", "m-row");
      row.type = "button";
      row.dataset.topicId = x.id;
      row.setAttribute("aria-selected", String(isSelected));
      row.onclick = () => {
        selectedId = x.id;
        render();
        openMobileSheet();
      };

      const idxSpan = el("span", "m-idx", String(idx + 1).padStart(2, "0"));

      const topicCell = el("div", "m-topic-cell");
      topicCell.append(el("span", "m-title", x.title));
      topicCell.append(el("span", "m-chart-rank", x.keywords?.[0] || "收藏"));
      if (x.suggestion && !old) {
        topicCell.append(el("span", "m-brief-dot", "✦ 编导方案"));
      }
      if (x.archived) {
        topicCell.append(el("span", "m-saved-dot", x.peakAt ? "离榜峰值" : "收藏快照"));
      } else if (picks[pickKey(x)]) {
        topicCell.append(el("span", "m-saved-dot", "★ 已收藏"));
      }
      // 移动端行内紧凑热度副行
      const mobileSub = el("span", "m-mobile-sub", `${x.heat.replace(/热度$/, "")}${stayMin ? " · " + formatDurationCompact(stayMin) : ""}`);
      mobileSub.style.fontSize = "11.5px";
      mobileSub.style.color = "var(--ink-3)";
      topicCell.append(mobileSub);

      const heatCell = el("div", "m-heat");
      heatCell.append(el("b", "", x.heat.replace(/热度$/, "")));

      heatCell.append(el("small", "", old ? "历史快照" : speedLabel(x)));

      const deltaCell = el("div", "m-delta");
      deltaCell.append(el("span", `delta-pill ${tone}`, old ? "快照" : deltaLabel(x.delta)));

      const stayCell = el("div", "m-stay");
      const stayLabel = el("div", "m-stay-label");
      stayLabel.append(
        el("span", "", dateLabel(x)),
        el("span", "", x.creators ? x.creators+" 位作者" : ""),
      );
      const stayBar = el("div", "stay-bar");
      const stayFill = el("div", `stay-fill ${tone === "down" ? "down" : tone === "flat" && !x.suggestion ? "flat" : ""}`);
      stayFill.style.width = `${Math.max(12, Math.min(100, Math.round(((stayMin || 25) / maxStayMin) * 100)))}%`;
      stayBar.append(stayFill);
      stayCell.append(stayLabel, stayBar);

      const sparkCell = el("div", "m-spark");
      sparkCell.append(buildSparkline(x));
      const mobileDelta = el("span", "m-mobile-delta", old ? "快照" : deltaLabel(x.delta));
      mobileDelta.style.color = tone === "up" ? "var(--emerald)" : tone === "down" ? "var(--amber)" : "var(--ink-3)";
      sparkCell.append(mobileDelta);

      row.append(idxSpan, topicCell, heatCell, deltaCell, stayCell, sparkCell);
      listEl.append(row);
    });
  }

  renderHeroStage(activeTopic, activeIdx, board);
  requestAnimationFrame(syncAllGliders);
}

/* =========================================================
   手动采集期间只轮询本机处理进度
   ========================================================= */
let collectingNow = false;
let progress;
function scheduleProgress() {
  clearTimeout(progress);
  if (collectingNow || state?.board?.busy) progress = setTimeout(() => loadBoard(false), 2000);
}

async function triggerCollectNow() {
  if (collectingNow || state?.board?.busy) return;
  collectingNow = true;
  const btn = $("btn-collect");
  const label = $("btn-collect-text");
  if (btn) {
    btn.disabled = true;
    btn.classList.add("collecting");
  }
  if (label) label.textContent = "采集中…";
  if (state) render();
  showToast("⚡ 正在打开专用 Edge，按提示完成登录或验证…");

  scheduleProgress();
  try {
    const res = await fetch("/api/site/creator/collect", {
      method: "POST", cache: "no-store", headers: { "X-Creator-Action": "collect" },
    });
    if (res.status === 404) {
      showToast("请先关闭并重新双击「启动选题页.cmd」以激活新增的采集接口");
      return;
    }
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || !payload.ok) {
      showToast(payload.message || "手动采集未成功，请检查网络或本机服务");
      return;
    }
    showToast(`已采集 ${payload.topics} 条。 ${payload.review}`);
  } catch {
    showToast("无法连接本机采集接口，请检查本机服务是否运行");
  } finally {
    clearTimeout(progress);
    collectingNow = false;
    await loadBoard(false);
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("collecting");
    }
    if (label) label.textContent = "立即采集";
    if (state) render();
  }
}

async function loadBoard(manual = false) {
  const btn = $("btn-refresh");
  if (btn.disabled) return;
  btn.disabled = true;
  btn.classList.add("spinning");

  try {
    const res = await fetch("/api/site/creator", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    state = await res.json();
    render();
    if (manual) showToast("✓ 已同步本机最新榜单");
  } catch {
    $("status-dot").classList.add("warn");
    $("status-text").textContent = "无法连接本机接口";
    const banner = $("notice-banner");
    banner.hidden = false;
    banner.textContent = "无法读取最新榜单数据，请检查本机 API 服务是否正在运行。";
  } finally {
    btn.disabled = false;
    scheduleProgress();
    setTimeout(() => btn.classList.remove("spinning"), 260);
  }
}

/* =========================================================
   macOS Spotlight ⌘K 瞬时搜索与快捷工作流指令中心
   ========================================================= */
function openSpotlight() {
  spotlightOpen = true;
  $("spotlight-backdrop").hidden = false;
  const input = $("spotlight-input");
  input.value = queryFilter;
  spotlightIndex = 0;
  renderSpotlightList();
  requestAnimationFrame(() => input.focus());
}

function closeSpotlight() {
  spotlightOpen = false;
  $("spotlight-backdrop").hidden = true;
}

function renderSpotlightList() {
  const container = $("spotlight-results");
  container.replaceChildren();
  spotlightActions = [];

  const q = $("spotlight-input").value.trim().toLowerCase();
  const boardRows = state?.board?.rows || [];
  const offlineSaved = Object.values(picks).filter((p) => !boardRows.some((r) => r.id === p.id));
  const pool = [...boardRows, ...offlineSaved];

  const matched = (q
    ? pool.filter(
        (x) =>
          x.title.toLowerCase().includes(q) ||
          String(x.rank).includes(q) ||
          (x.suggestion && (x.suggestion.angle.toLowerCase().includes(q) || x.suggestion.demo.toLowerCase().includes(q))),
      )
    : pool.slice(0, 6)
  ).slice(0, 8);

  if (matched.length) {
    container.append(el("div", "sp-group-title", q ? `匹配选题 · ${matched.length} 条` : "搜索结果与收藏选题"));
    for (const x of matched) {
      const actionIdx = spotlightActions.length;
      const run = () => {
        const inLive = boardRows.some((r) => r.id === x.id);
        savedOnly = !inLive;
        sortMode = "heat";
        briefOnly = false;
        queryFilter = "";
        selectedId = x.id;
        closeSpotlight();
        render();
        openMobileSheet();
      };
      spotlightActions.push(run);

      const itemBtn = el("button", "sp-item");
      itemBtn.type = "button";
      itemBtn.setAttribute("aria-selected", String(actionIdx === spotlightIndex));
      itemBtn.onmouseenter = () => {
        spotlightIndex = actionIdx;
        syncSpotlightSelection();
      };
      itemBtn.onclick = run;

      const left = el("div", "sp-item-left");
      left.append(el("span", "pill-tag pill-rank", `#${String(x.rank).padStart(2, "0")}`));
      left.append(el("span", "sp-item-title", x.title));
      if (x.suggestion && !x.archived) left.append(el("span", "m-brief-dot", "✦ 编导方案"));
      else if (x.archived) left.append(el("span", "m-saved-dot", "快照"));

      const right = el("div", "sp-item-right");
      right.append(el("span", "", `${x.heat.replace(/热度$/, "")}${!x.archived && x.delta ? " · " + deltaLabel(x.delta) : ""}`));
      right.append(el("kbd", "kbd", "↵"));

      itemBtn.append(left, right);
      container.append(itemBtn);
    }
  }

  container.append(el("div", "sp-group-title", "快捷工作流指令"));
  const commands = [
    ...(q
      ? [
          {
            icon: "⌕",
            label: `在列表中按关键词「${$("spotlight-input").value.trim()}」持续筛选`,
            key: "↵",
            run: () => {
              queryFilter = $("spotlight-input").value.trim();
              closeSpotlight();
              render();
            },
          },
        ]
      : []),
    {
      icon: "✦",
      label: briefOnly ? "关闭过滤：显示全部 AI 话题" : "一键过滤：仅展示包含 Astra 高推理拍摄方案的话题",
      key: "B",
      run: () => {
        savedOnly = false;
        briefOnly = !briefOnly;
        closeSpotlight();
        render();
      },
    },
    {
      icon: "★",
      label: savedOnly ? "切换到「AI 选题」实时视图" : `切换到「收藏夹」查看已存快照（${Object.keys(picks).length} 条）`,
      key: "S",
      run: () => {
        savedOnly = !savedOnly;
        sortMode = "heat";
        closeSpotlight();
        render();
      },
    },
    {
      icon: "⎘",
      label: "复制当前焦点选题的 Markdown 完整拍摄简报",
      key: "C",
      run: () => {
        const cur = visibleRows.find((r) => r.id === selectedId) || visibleRows[0];
        closeSpotlight();
        if (cur && state?.board) copyToClipboard(buildMarkdownBrief(cur, state.board), "✓ 已复制 Markdown 选题简报");
      },
    },
    {
      icon: "⚡",
      label: "搜索抖音 AI 视频并调用 Codex 识别和生成拍摄建议",
      key: "G",
      run: () => {
        closeSpotlight();
        triggerCollectNow();
      },
    },
    {
      icon: "↻",
      label: "立即重读本机最新搜索结果",
      key: "R",
      run: () => {
        closeSpotlight();
        loadBoard(true);
      },
    },
  ];

  for (const cmd of commands) {
    const actionIdx = spotlightActions.length;
    spotlightActions.push(cmd.run);

    const itemBtn = el("button", "sp-item");
    itemBtn.type = "button";
    itemBtn.setAttribute("aria-selected", String(actionIdx === spotlightIndex));
    itemBtn.onmouseenter = () => {
      spotlightIndex = actionIdx;
      syncSpotlightSelection();
    };
    itemBtn.onclick = cmd.run;

    const left = el("div", "sp-item-left");
    const ic = el("span", "", cmd.icon);
    ic.style.color = "var(--accent)";
    left.append(ic, el("span", "sp-item-title", cmd.label));

    const right = el("div", "sp-item-right");
    right.append(el("kbd", "kbd", cmd.key));

    itemBtn.append(left, right);
    container.append(itemBtn);
  }

  spotlightIndex = Math.min(spotlightIndex, Math.max(0, spotlightActions.length - 1));
  syncSpotlightSelection();
}

function syncSpotlightSelection() {
  const items = $("spotlight-results").querySelectorAll(".sp-item");
  items.forEach((node, idx) => {
    const active = idx === spotlightIndex;
    node.setAttribute("aria-selected", String(active));
    if (active) node.scrollIntoView({ block: "nearest" });
  });
}

/* =========================================================
   事件绑定与全局键盘丝滑导航
   ========================================================= */
$("tab-all").onclick = () => {
  savedOnly = false;
  sortMode = "heat";
  selectedId = "";
  render();
};

$("tab-saved").onclick = () => {
  savedOnly = true;
  sortMode = "heat";
  briefOnly = false;
  selectedId = "";
  render();
};

for (const btn of $("sort-seg").querySelectorAll(".seg-btn")) {
  btn.onclick = () => {
    sortMode = btn.dataset.sort;
    selectedId = "";
    render();
  };
}

for (const btn of $("chart-mode-seg").querySelectorAll(".seg-btn")) {
  btn.onclick = () => {
    chartMode = btn.dataset.chartMode;
    const cur = visibleRows.find((r) => r.id === selectedId) || visibleRows[0] || null;
    renderInteractiveChart(cur, state?.board);
  };
}

$("filter-brief").onclick = () => {
  if (savedOnly && !briefOnly) savedOnly = false;
  briefOnly = !briefOnly;
  selectedId = "";
  render();
};

$("clear-query").onclick = () => {
  queryFilter = "";
  render();
};

$("btn-collect").onclick = () => triggerCollectNow();
$("btn-refresh").onclick = () => loadBoard(true);
$("open-spotlight").onclick = openSpotlight;
$("spotlight-esc").onclick = closeSpotlight;
$("spotlight-backdrop").addEventListener("click", (e) => {
  if (e.target === $("spotlight-backdrop")) closeSpotlight();
});
$("spotlight-input").addEventListener("input", () => {
  spotlightIndex = 0;
  renderSpotlightList();
});

window.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (spotlightOpen) closeSpotlight();
    else openSpotlight();
    return;
  }

  if (spotlightOpen) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeSpotlight();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      spotlightIndex = (spotlightIndex + 1) % Math.max(1, spotlightActions.length);
      syncSpotlightSelection();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      spotlightIndex = (spotlightIndex - 1 + Math.max(1, spotlightActions.length)) % Math.max(1, spotlightActions.length);
      syncSpotlightSelection();
    } else if (e.key === "Enter") {
      e.preventDefault();
      spotlightActions[spotlightIndex]?.();
    }
    return;
  }

  const tag = document.activeElement?.tagName;
  const inInput = tag === "INPUT" || tag === "TEXTAREA";

  if (!inInput && e.key === "/") {
    e.preventDefault();
    openSpotlight();
    return;
  }

  if (e.key === "Escape") {
    if ($("hero-stage").classList.contains("sheet-open")) {
      closeMobileSheet();
    } else if (queryFilter || briefOnly) {
      queryFilter = "";
      briefOnly = false;
      render();
    }
    return;
  }

  if (!inInput && (e.key === "ArrowDown" || e.key === "ArrowUp") && visibleRows.length > 0) {
    e.preventDefault();
    const curIdx = Math.max(0, visibleRows.findIndex((r) => r.id === selectedId));
    const nextIdx = e.key === "ArrowDown"
      ? Math.min(visibleRows.length - 1, curIdx + 1)
      : Math.max(0, curIdx - 1);
    if (visibleRows[nextIdx]) {
      selectedId = visibleRows[nextIdx].id;
      render();
      const rowNode = $("momentum-list").querySelector(`[data-topic-id="${CSS.escape(selectedId)}"]`);
      rowNode?.scrollIntoView({ block: "nearest" });
    }
  }
});

/* =========================================================
   WebGL 3D 实时日光珠光丝绸流体引擎（Three.js 法线光照与菲涅尔波场）
   60fps GPU 渲染 + 鼠标阻尼涟漪力场 + 涨跌三态色彩呼吸渐变
   ========================================================= */
function initDaylightFluidEngine() {
  const canvas = $("fluid-canvas");
  if (!canvas) return;
  const gl = canvas.getContext("webgl", { antialias: true, alpha: false, powerPreference: "low-power" });
  if (!gl) return;

  const vsSource = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const fsSource = `
    precision highp float;
    varying vec2 v_uv;
    uniform vec2 u_res;
    uniform float u_time;
    uniform vec2 u_mouse;
    uniform float u_ripple;
    uniform float u_mood;

    float waveField(vec2 p, float t, vec2 mouse, float rippleAmp) {
      float w = 0.0;
      w += 0.52 * sin(p.x * 2.1 - p.y * 1.4 + t * 0.85 + 0.45 * sin(p.y * 2.8 + t));
      w += 0.34 * cos(p.x * 1.5 + p.y * 2.5 - t * 0.68 + 0.40 * cos(p.x * 3.1 - t));
      w += 0.22 * sin((p.x + p.y) * 3.3 - t * 1.05);
      float md = length(p - mouse);
      w += (0.09 + rippleAmp * 0.16) * cos(md * 8.2 - t * 2.6) * exp(-md * 1.55);
      return w;
    }

    void main() {
      vec2 uv = v_uv;
      float aspect = u_res.x / max(1.0, u_res.y);
      vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 2.15;
      vec2 mPos = (u_mouse - 0.5) * vec2(aspect, 1.0) * 2.15;
      float t = u_time * 0.42;

      float eps = 0.006;
      float h  = waveField(p, t, mPos, u_ripple);
      float hx = waveField(p + vec2(eps, 0.0), t, mPos, u_ripple);
      float hy = waveField(p + vec2(0.0, eps), t, mPos, u_ripple);
      vec3 normal = normalize(vec3(-(hx - h) / eps * 0.26, -(hy - h) / eps * 0.26, 1.0));

      vec3 lightDir1 = normalize(vec3(-0.45, 0.62, 0.85));
      vec3 lightDir2 = normalize(vec3(0.65, -0.35, 0.72));
      vec3 viewDir   = vec3(0.0, 0.0, 1.0);

      float diff1 = max(dot(normal, lightDir1), 0.0);
      float diff2 = max(dot(normal, lightDir2), 0.0);
      vec3 halfVec = normalize(lightDir1 + viewDir);
      float spec = pow(max(dot(normal, halfVec), 0.0), 34.0);
      float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.1);

      // 100% 纯日光珠光色盘，随 u_mood (+1 飙升冰青 / 0 平稳银白 / -1 回落暖香槟) 平滑过渡
      float surgeAmt = clamp(u_mood, 0.0, 1.0);
      float coolAmt  = clamp(-u_mood, 0.0, 1.0);

      vec3 porcelain = vec3(0.953, 0.967, 0.994);
      vec3 primarySilk = mix(vec3(0.805, 0.855, 0.965), vec3(0.735, 0.835, 0.996), surgeAmt);
      primarySilk = mix(primarySilk, vec3(0.945, 0.865, 0.815), coolAmt * 0.72);

      vec3 secondarySilk = mix(vec3(0.845, 0.905, 0.945), vec3(0.725, 0.938, 0.898), surgeAmt);
      secondarySilk = mix(secondarySilk, vec3(0.982, 0.895, 0.835), coolAmt * 0.82);

      vec3 fresnelTint = mix(vec3(0.845, 0.828, 0.992), vec3(0.985, 0.868, 0.850), coolAmt * 0.65);

      vec3 col = porcelain;
      col = mix(col, primarySilk, smoothstep(-0.55, 0.75, h) * 0.70);
      col = mix(col, secondarySilk, smoothstep(0.10, 0.95, diff2 * (0.5 + 0.5 * sin(p.x * 1.6))) * 0.54);
      col = mix(col, fresnelTint, fresnel * 0.82);

      float contour = smoothstep(0.945, 0.995, abs(sin(h * 7.5)));
      col = mix(col, vec3(1.0), spec * 0.78 + contour * 0.22 + diff1 * 0.14);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function compile(type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
    return sh;
  }

  const vs = compile(gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) return;

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const posLoc = gl.getAttribLocation(prog, "a_pos");
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  const uRes = gl.getUniformLocation(prog, "u_res");
  const uTime = gl.getUniformLocation(prog, "u_time");
  const uMouse = gl.getUniformLocation(prog, "u_mouse");
  const uRipple = gl.getUniformLocation(prog, "u_ripple");
  const uMood = gl.getUniformLocation(prog, "u_mood");

  let targetX = 0.68, targetY = 0.58;
  let curX = 0.68, curY = 0.58;
  let ripple = 0.15;
  let curMood = 0.4;
  let rafId = 0;
  const t0 = performance.now();

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  }

  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", (e) => {
    const nx = e.clientX / Math.max(1, window.innerWidth);
    const ny = 1 - e.clientY / Math.max(1, window.innerHeight);
    const speed = Math.hypot(nx - targetX, ny - targetY);
    targetX = nx;
    targetY = ny;
    ripple = Math.min(1.0, ripple + speed * 3.2);
  }, { passive: true });

  function drawFrame(now) {
    resize();
    curX += (targetX - curX) * 0.06;
    curY += (targetY - curY) * 0.06;
    ripple *= 0.95;
    curMood += (fluidTargetMood - curMood) * 0.045;

    const elapsed = reducedMotionQuery.matches ? 8.4 : (now - t0) * 0.001 + 8.4;
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, elapsed);
    gl.uniform2f(uMouse, curX, curY);
    gl.uniform1f(uRipple, ripple);
    gl.uniform1f(uMood, curMood);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    if (!document.hidden && !reducedMotionQuery.matches) {
      rafId = requestAnimationFrame(drawFrame);
    } else {
      rafId = 0;
    }
  }

  function startLoop() {
    if (!rafId) rafId = requestAnimationFrame(drawFrame);
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) startLoop();
  });
  reducedMotionQuery.addEventListener("change", startLoop);

  startLoop();
}

/* =========================================================
   启动初始化
   ========================================================= */
initDaylightFluidEngine();
requestAnimationFrame(syncAllGliders);
loadBoard(false);
