/* Tiny SVG chart helpers for T70 Studio. No libraries. */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const text = (parent, x, y, s, anchor = "start") => { const t = el("text", { x, y, "text-anchor": anchor }, parent); t.textContent = s; return t; };

  function frame(svg) {
    svg.innerHTML = "";
    // Size the drawing to the real on-screen width so text stays the same size on phone and desktop.
    const W = Math.max(280, Math.round(svg.getBoundingClientRect().width) || 600);
    const H = Number(svg.dataset.h || 220);
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.style.height = H + "px";
    return { W, H, L: 62, R: 8, T: 12, B: 28 };
  }

  function empty(svg, msg) {
    const f = frame(svg);
    text(svg, f.W / 2, f.H / 2, msg || "Not enough data yet", "middle");
  }

  function gridY(svg, f, lo, hi, ticks, fmt) {
    for (let i = 0; i <= ticks; i++) {
      const v = lo + ((hi - lo) * i) / ticks;
      const y = f.H - f.B - ((f.H - f.T - f.B) * i) / ticks;
      el("line", { x1: f.L, x2: f.W - f.R, y1: y, y2: y, stroke: "rgba(255,255,255,0.07)", "stroke-width": 1 }, svg);
      text(svg, f.L - 10, y + 4, fmt(v), "end");
    }
  }

  function xLabels(svg, f, labels, n) {
    const step = Math.max(1, Math.ceil(labels.length / n));
    const bw = (f.W - f.L - f.R) / labels.length;
    labels.forEach((l, i) => {
      if (i % step !== 0 && i !== labels.length - 1) return;
      if (i !== labels.length - 1 && labels.length - 1 - i < step * 0.6) return;
      text(svg, f.L + bw * (i + 0.5), f.H - 6, l, "middle");
    });
  }

  // data: [{label, value, color}] ; opts: {lo, hi, ticks, fmt, goal, goalLabel}
  function bars(svg, data, opts = {}) {
    const vals = data.map((d) => d.value).filter((v) => v != null);
    if (vals.length < 2) return empty(svg, opts.emptyMsg);
    const f = frame(svg);
    const lo = opts.lo ?? 0, hi = opts.hi ?? Math.max(...vals) * 1.15;
    const ticks = opts.ticks || 4, fmt = opts.fmt || ((v) => Math.round(v));
    gridY(svg, f, lo, hi, ticks, fmt);
    const bw = (f.W - f.L - f.R) / data.length;
    const y = (v) => f.H - f.B - ((v - lo) / (hi - lo)) * (f.H - f.T - f.B);
    data.forEach((d, i) => {
      if (d.value == null) return;
      const h = Math.max(2, f.H - f.B - y(Math.max(lo, d.value)));
      const r = el("rect", { x: f.L + bw * i + bw * 0.18, y: f.H - f.B - h, width: Math.max(2, bw * 0.64), height: h, rx: Math.min(6, bw * 0.3),
        fill: d.color || "var(--violet)", opacity: d.dim ? 0.45 : 0.95 }, svg);
      el("title", {}, r).textContent = d.label + ": " + (opts.tip ? opts.tip(d.value) : fmt(d.value));
    });
    if (opts.goal != null) {
      const gy = y(opts.goal);
      el("line", { x1: f.L, x2: f.W - f.R, y1: gy, y2: gy, stroke: "rgba(255,255,255,0.45)", "stroke-dasharray": "6 6", "stroke-width": 1.5 }, svg);
    }
    xLabels(svg, f, data.map((d) => d.label), Math.max(3, Math.floor(f.W / 90)));
  }

  // data: [{label, value}] ; opts: {lo, hi, ticks, fmt, color, invert, avg}
  function line(svg, data, opts = {}) {
    const pts = data.map((d, i) => ({ i, v: d.value })).filter((p) => p.v != null);
    if (pts.length < 2) return empty(svg, opts.emptyMsg);
    const f = frame(svg);
    const vals = pts.map((p) => p.v);
    let lo = opts.lo ?? Math.min(...vals), hi = opts.hi ?? Math.max(...vals);
    if (opts.lo == null || opts.hi == null) { const padv = (hi - lo) * 0.2 || 2; if (opts.lo == null) lo -= padv; if (opts.hi == null) hi += padv; }
    const ticks = opts.ticks || 4, fmt = opts.fmt || ((v) => Math.round(v));
    const color = opts.color || "var(--blue)";
    gridY(svg, f, opts.invert ? hi : lo, opts.invert ? lo : hi, ticks, fmt);
    const bw = (f.W - f.L - f.R) / data.length;
    const x = (i) => f.L + bw * (i + 0.5);
    const frac = (v) => (v - lo) / (hi - lo);
    const y = (v) => f.H - f.B - (opts.invert ? 1 - frac(v) : frac(v)) * (f.H - f.T - f.B);
    const gid = "g" + Math.random().toString(36).slice(2, 8);
    const defs = el("defs", {}, svg);
    const lg = el("linearGradient", { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el("stop", { offset: 0, "stop-color": opts.fill || "#4da3ff", "stop-opacity": 0.35 }, lg);
    el("stop", { offset: 1, "stop-color": opts.fill || "#4da3ff", "stop-opacity": 0 }, lg);
    let d = "M" + x(pts[0].i) + " " + y(pts[0].v);
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], cx = (x(a.i) + x(b.i)) / 2;
      d += " C" + cx + " " + y(a.v) + " " + cx + " " + y(b.v) + " " + x(b.i) + " " + y(b.v);
    }
    if (!opts.invert) el("path", { d: d + " L" + x(pts[pts.length - 1].i) + " " + (f.H - f.B) + " L" + x(pts[0].i) + " " + (f.H - f.B) + " Z", fill: "url(#" + gid + ")" }, svg);
    if (opts.avg != null) {
      const ay = y(opts.avg);
      el("line", { x1: f.L, x2: f.W - f.R, y1: ay, y2: ay, stroke: "rgba(255,255,255,0.35)", "stroke-dasharray": "6 6", "stroke-width": 1.5 }, svg);
    }
    el("path", { d, fill: "none", stroke: color, "stroke-width": 2.5, "stroke-linecap": "round", "stroke-linejoin": "round" }, svg);
    pts.forEach((p) => {
      el("circle", { cx: x(p.i), cy: y(p.v), r: data.length > 45 ? 2 : 3, fill: color }, svg);
      // bigger invisible target so hovering shows the value
      const hit = el("circle", { cx: x(p.i), cy: y(p.v), r: Math.max(8, bw / 2), fill: "transparent" }, svg);
      el("title", {}, hit).textContent = data[p.i].label + ": " + (opts.tip ? opts.tip(p.v) : fmt(p.v));
    });
    xLabels(svg, f, data.map((q) => q.label), Math.max(3, Math.floor(f.W / 90)));
  }

  // Sleep stage timeline. segs: [{start: Date, min, stage: 'deep'|'light'|'rem'|'awake'}]
  const LEVEL = { awake: 0, rem: 1, light: 2, deep: 3, other: 2 };
  const COLOR = { awake: "#ffd23f", rem: "#4da3ff", light: "#9b7bff", deep: "#5b3df5", other: "#9b7bff" };
  function hypnogram(svg, segs, from, to) {
    svg.innerHTML = "";
    if (!segs.length) return;
    const W = 600, H = 150, rowH = H / 4;
    const span = to - from;
    const x = (t) => ((t - from) / span) * W;
    segs.forEach((s) => {
      const x0 = x(s.start), x1 = x(new Date(s.start.getTime() + s.min * 60000));
      const lvl = LEVEL[s.stage] ?? 2;
      el("rect", { x: x0, y: lvl * rowH + 4, width: Math.max(1.5, x1 - x0), height: rowH - 8, rx: 4, fill: COLOR[s.stage] || COLOR.other }, svg);
    });
  }

  root.Charts = { bars, line, hypnogram, STAGE_COLOR: COLOR };
})(window);
