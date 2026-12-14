/* Can a Country Beat Inflation Without Putting People Out of Work?
 * An interactive explainer built with D3 v7. Data files live in /data.
 */

const C = {
  blue: "#1976D2", blueDark: "#0d47a1", orange: "#F57C00", slate: "#2c3e50",
  gray: "#9a9a9a", lightGray: "#d4d4d4", text: "#191919", text2: "#5e5e5e"
};
const U_STAR = 5.5;          // natural rate used by the simulator
const LABOR_FORCE = 160;     // millions, approx. U.S.
const PAINLESS = 0.5;        // max rise in unemployment (pts) to count as painless

/* ---------------- shared helpers ---------------- */
const tip = d3.select("#tooltip");
function showTip(event, html) {
  tip.html(html).style("opacity", 1);
  const w = tip.node().offsetWidth, h = tip.node().offsetHeight;
  let x = event.clientX + 14, y = event.clientY + 14;
  if (x + w > window.innerWidth - 8) x = event.clientX - w - 14;
  if (y + h > window.innerHeight - 8) y = event.clientY - h - 14;
  tip.style("left", x + "px").style("top", y + "px");
}
function hideTip() { tip.style("opacity", 0); }

const num = v => (v === "" || v == null || isNaN(+v)) ? null : +v;
const fmt1 = d3.format(".1f");
const fmtPct = v => fmt1(v) + "%";
const fmtPts = v => (v >= 0 ? "+" : "−") + fmt1(Math.abs(v)) + " pts";
const fmtBig = v => v >= 100 ? d3.format(",.0f")(v) + "%" : fmtPct(v);

function makeSvg(sel, width, height, margin) {
  const svg = d3.select(sel).attr("viewBox", `0 0 ${width} ${height}`);
  svg.selectAll("*").remove();
  const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
  return { svg, g, w: width - margin.left - margin.right, h: height - margin.top - margin.bottom };
}

function addTitle(sel, x, title, subtitle) {
  const svg = d3.select(sel);
  svg.append("text").attr("class", "chart-title").attr("x", x).attr("y", 25).text(title);
  if (subtitle) svg.append("text").attr("class", "chart-subtitle").attr("x", x).attr("y", 45).text(subtitle);
}

function drawAxes(g, x, y, w, h, xLabel, yLabel, opts = {}) {
  g.append("g").attr("class", "grid")
    .call(d3.axisLeft(y).ticks(opts.yTicks || 6).tickSize(-w).tickFormat(""));
  const xAxis = d3.axisBottom(x).ticks(opts.xTicks || 8).tickFormat(opts.xFormat || (d => d + "%"));
  if (opts.xTickValues) xAxis.tickValues(opts.xTickValues);
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(xAxis);
  g.append("g").attr("class", "axis")
    .call(d3.axisLeft(y).ticks(opts.yTicks || 6).tickFormat(opts.yFormat || (d => d + "%")));
  g.append("text").attr("class", "labels").attr("x", w / 2).attr("y", h + 42)
    .attr("text-anchor", "middle").text(xLabel);
  g.append("text").attr("class", "labels").attr("transform", "rotate(-90)")
    .attr("x", -h / 2).attr("y", opts.yLabelOffset || -46)
    .attr("text-anchor", "middle").text(yLabel);
}

function pearson(xs, ys) {
  const n = xs.length; if (n < 3) return NaN;
  const mx = d3.mean(xs), my = d3.mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  return sxy / Math.sqrt(sxx * syy);
}

/* ---------------- disinflation episode detection ----------------
 * Start: a local inflation peak of at least 5%.
 * End: the lowest inflation within the next five years.
 * Keep if inflation fell by >= 3 pts AND by at least one third.
 * Job cost: highest unemployment during the episode minus unemployment at the start.
 */
function findEpisodes(byCountry, useIlo) {
  const eps = [];
  for (const [country, rows] of byCountry) {
    const d = new Map();
    rows.forEach(r => {
      const u = r.unempNat != null ? r.unempNat : (useIlo ? r.unempIlo : null);
      if (r.inflation != null && u != null) d.set(r.year, { year: r.year, inflation: r.inflation, unemp: u });
    });
    const years = [...d.keys()].sort((a, b) => a - b);
    let used = -1;
    for (const y of years) {
      if (y <= used) continue;
      const p = d.get(y).inflation;
      if (p < 5) continue;
      if (d.has(y - 1) && d.get(y - 1).inflation > p) continue;
      if (d.has(y + 1) && d.get(y + 1).inflation > p) continue;
      const win = d3.range(y + 1, y + 6).filter(t => d.has(t));
      if (win.length < 2) continue;
      const tMin = d3.least(win, t => d.get(t).inflation);
      const p1 = d.get(tMin).inflation, cut = p - p1;
      if (cut < 3 || p1 > p * 0.67) continue;
      const span = d3.range(y, tMin + 1).filter(t => d.has(t)).map(t => d.get(t));
      const peakRow = d3.greatest(span, s => s.unemp);
      const u0 = d.get(y).unemp;
      eps.push({
        country, income: rows[0].income, y0: y, y1: tMin, p0: p, p1, cut,
        u0, uPeak: peakRow.unemp, uPeakYear: peakRow.year, du: peakRow.unemp - u0,
        path: years.map(t => d.get(t))
      });
      used = tMin;
    }
  }
  eps.forEach(e => { e.painless = e.du <= PAINLESS; e.decade = Math.floor(e.y0 / 10) * 10; });
  return eps;
}

/* ---------------- load data ---------------- */
Promise.all([
  d3.csv("data/inflation%20interest%20unemployment.csv"),
  d3.csv("data/economics.csv"),
  d3.csv("data/finance_economics_dataset.csv")
]).then(([wbRaw, econRaw, finRaw]) => {

  const wb = wbRaw
    .filter(d => d.incomeLevel && d.incomeLevel !== "Aggregates" && d.incomeLevel !== "Not classified")
    .map(d => {
      const nat = num(d["Unemployment, total (% of total labor force) (national estimate)"]);
      const ilo = num(d["Unemployment, total (% of total labor force) (modeled ILO estimate)"]);
      return {
        country: d.country, iso: d.iso3c, year: +d.year, income: d.incomeLevel,
        inflation: num(d["Inflation, consumer prices (annual %)"]),
        unempNat: nat, unempIlo: ilo, unemp: nat != null ? nat : ilo,
        realRate: num(d["Real interest rate (%)"])
      };
    });
  const us = wb.filter(d => d.iso === "USA" && d.inflation != null && d.unemp != null);
  const byCountry = d3.group(wb, d => d.country);

  const econ = econRaw.map(d => ({
    date: d3.timeParse("%Y-%m-%d")(d.date),
    unemploy: +d.unemploy / 1000, // millions
    uempmed: +d.uempmed,
    psavert: +d.psavert
  }));

  const fin = finRaw.map(d => ({
    date: d.Date, inflation: +d["Inflation Rate (%)"], unemp: +d["Unemployment Rate (%)"]
  }));

  initTextbook();
  const usChart = initUS(us, econ);
  const monthly = initMonthly(econ, usChart);
  usChart.setMonthly(monthly);
  initSim();
  initWorld(byCountry);
  initNoise(fin, us, econ);
}).catch(err => {
  console.error(err);
  d3.select("main").insert("p", ":first-child")
    .style("color", "crimson").style("text-align", "center")
    .text("Could not load the data files. If you opened index.html directly from disk, serve the folder instead (e.g. `python3 -m http.server`).");
});

/* =========================================================
 * 1. TEXTBOOK TRADE-OFF: how many jobs does a cut "cost"?
 * ========================================================= */
function initTextbook() {
  const { g, w, h } = makeSvg("#chart-textbook", 640, 480, { top: 70, right: 30, bottom: 55, left: 65 });
  addTitle("#chart-textbook", 20, "The textbook price of lower inflation", "Drag the orange dot along the curve to set an inflation target.");
  const f = u => 60 / u - 5;          // inflation given unemployment
  const finv = p => 60 / (p + 5);     // unemployment needed for inflation p
  const start = { u: 4, p: 10 };
  const x = d3.scaleLinear().domain([3, 13]).range([0, w]);
  const y = d3.scaleLinear().domain([-1, 15]).range([h, 0]);
  drawAxes(g, x, y, w, h, "Unemployment rate", "Inflation rate");

  const pts = d3.range(3.6, 13.01, 0.05).map(u => [u, f(u)]);
  const line = d3.line().x(d => x(d[0])).y(d => y(d[1]));
  g.append("path").datum(pts).attr("fill", "none").attr("stroke", C.lightGray).attr("stroke-width", 2.5).attr("d", line);
  const traveled = g.append("path").attr("fill", "none").attr("stroke", C.orange).attr("stroke-width", 4);
  g.append("text").attr("class", "annot-muted").attr("x", x(10.5)).attr("y", y(f(10.5)) - 12)
    .attr("text-anchor", "middle").text("Phillips curve (stylized)");

  // the jobs gap band
  const band = g.append("rect").attr("fill", C.orange).attr("fill-opacity", 0.1);
  const bandLabel = g.append("text").attr("class", "annot").attr("text-anchor", "middle").attr("font-weight", 600);

  g.append("circle").attr("cx", x(start.u)).attr("cy", y(start.p)).attr("r", 8)
    .attr("fill", C.slate).attr("stroke", "#fff").attr("stroke-width", 2);
  g.append("text").attr("class", "annot").attr("font-weight", 700).attr("x", x(start.u) + 12).attr("y", y(start.p) - 6)
    .text("Today: 10% inflation, 4% unemployment");

  const guideX = g.append("line").attr("stroke", C.gray).attr("stroke-dasharray", "4 3");
  const guideY = g.append("line").attr("stroke", C.gray).attr("stroke-dasharray", "4 3");
  const dot = g.append("circle").attr("r", 9).attr("fill", C.orange)
    .attr("stroke", "#fff").attr("stroke-width", 2).style("cursor", "grab");
  const label = g.append("text").attr("class", "annot").attr("font-weight", 700);

  const slider = d3.select("#target-slider"), out = d3.select("#target-out");
  function update(p) {
    p = Math.max(0, Math.min(10, p));
    const u = finv(p);
    traveled.attr("d", line(d3.range(start.u, u + 0.001, 0.02).map(v => [v, f(v)])));
    dot.attr("cx", x(u)).attr("cy", y(p));
    guideX.attr("x1", x(u)).attr("x2", x(u)).attr("y1", y(p)).attr("y2", h);
    guideY.attr("x1", 0).attr("x2", x(u)).attr("y1", y(p)).attr("y2", y(p));
    band.attr("x", x(start.u)).attr("width", Math.max(0, x(u) - x(start.u))).attr("y", 0).attr("height", h);
    bandLabel.attr("x", (x(start.u) + x(u)) / 2).attr("y", h - 10)
      .text(u - start.u > 0.6 ? `+${fmt1(u - start.u)} pts unemployment` : "");
    label.attr("x", x(u) + 14).attr("y", y(p) + 22).text(`${fmtPct(p)} inflation needs ${fmtPct(u)} unemployment`);
    out.text(fmtPct(p));
    slider.property("value", p);
    const jobs = (u - start.u) / 100 * LABOR_FORCE;
    d3.select("#s1-readout").html(p >= 10
      ? `<span class="big">0</span><span class="big-label">extra people out of work</span><br>No cut, no cost. Inflation stays at 10%.`
      : `<span class="big">${fmt1(jobs)} million</span><span class="big-label">more people out of work</span><br>
         To cut inflation from 10% to ${fmtPct(p)}, the textbook curve says unemployment must rise from 4% to
         <strong>${fmtPct(u)}</strong>. The last few points of inflation are the most expensive.`);
  }
  slider.on("input", e => update(+e.target.value));
  dot.call(d3.drag().on("drag", e => update(Math.round(f(Math.max(start.u, x.invert(e.x))) * 2) / 2)));
  update(2);
}

/* =========================================================
 * 2. U.S. EPISODES: connected scatter + human cost from FRED
 * ========================================================= */
function initUS(us, econ) {
  const { g, w, h } = makeSvg("#chart-us", 720, 540, { top: 70, right: 40, bottom: 55, left: 65 });
  addTitle("#chart-us", 20, "U.S. inflation vs. unemployment, 1970–2021", "Each dot is one year. The selected episode is drawn in blue. Hover for details.");
  const x = d3.scaleLinear().domain([3, 10.5]).range([0, w]);
  const y = d3.scaleLinear().domain([-1.5, 14.5]).range([h, 0]);
  drawAxes(g, x, y, w, h, "Unemployment rate", "Inflation (CPI, annual)");

  const byYear = new Map(us.map(d => [d.year, d]));
  const get = yr => byYear.get(yr);

  // Episode stats from the World Bank series + the monthly FRED series
  function stats(y0, y1) {
    const span = d3.range(y0, y1 + 1).map(get);
    const minInf = d3.min(span, d => d.inflation), peakU = d3.greatest(span, d => d.unemp);
    const s = {
      p0: get(y0).inflation, p1: minInf, u0: get(y0).unemp, uPeak: peakU.unemp, uPeakYear: peakU.year,
      du: peakU.unemp - get(y0).unemp
    };
    const months = econ.filter(m => m.date.getFullYear() >= y0 && m.date.getFullYear() <= y1);
    if (months.length) {
      const first = months[0];
      s.extraMillions = d3.max(months, m => m.unemploy) - first.unemploy;
      s.weeks0 = first.uempmed; s.weeksPeak = d3.max(months, m => m.uempmed);
    }
    return s;
  }

  const eras = [
    { id: "all", label: "Full record", years: [1970, 2021] },
    { id: "e74", label: "1974–76: oil shock fades", years: [1974, 1976],
      story: "The first oil shock faded, but the 1973–75 recession hit at the same moment. Inflation roughly halved, and unemployment jumped to its highest level since the 1940s." },
    { id: "e80", label: "1980–83: the Volcker squeeze", years: [1980, 1983],
      story: () => `Fed chair Paul Volcker pushed the real interest rate from ${fmtPct(get(1979).realRate)} (1979) to ${fmtPct(get(1981).realRate)} (1981). Inflation was crushed, but two back-to-back recessions followed. This is the classic case for "beating inflation costs jobs."` },
    { id: "e90", label: "1990–94: a milder squeeze", years: [1990, 1994],
      story: "Inflation was pushed down from just over 5% to below 3% around the 1990–91 recession. The price was smaller but still real: unemployment rose by nearly 2 points." },
    { id: "e11", label: "2011–15: painless", years: [2011, 2015],
      story: "Inflation fell from 3.2% to almost zero while unemployment kept falling, from 9% to about 5%. Oil prices dropped and expectations stayed anchored at 2%, so prices cooled without anyone losing a job." }
  ];

  let era = eras[2], brushYears = null, curYear = 2021, monthly = null;

  const pathG = g.append("g"), dotG = g.append("g"), labG = g.append("g");
  const bigYear = g.append("text").attr("x", w).attr("y", 20).attr("text-anchor", "end")
    .attr("font-size", 44).attr("font-weight", 700).attr("fill", "#ececec");

  function isHi(d) {
    if (brushYears) return brushYears.has(d.year);
    return d.year >= era.years[0] && d.year <= era.years[1];
  }

  function render() {
    const vis = us.filter(d => d.year <= curYear);
    bigYear.text(curYear);
    const hiColor = brushYears ? C.orange : C.blue;
    pathG.selectAll("line").data(d3.pairs(vis), d => d[1].year).join("line")
      .attr("x1", d => x(d[0].unemp)).attr("y1", d => y(d[0].inflation))
      .attr("x2", d => x(d[1].unemp)).attr("y2", d => y(d[1].inflation))
      .attr("stroke", d => isHi(d[0]) && isHi(d[1]) ? hiColor : C.lightGray)
      .attr("stroke-width", d => isHi(d[0]) && isHi(d[1]) ? 2.5 : 1.5);

    dotG.selectAll("circle").data(vis, d => d.year).join("circle")
      .attr("cx", d => x(d.unemp)).attr("cy", d => y(d.inflation))
      .attr("r", d => isHi(d) ? 6 : 4)
      .attr("fill", d => isHi(d) ? hiColor : C.lightGray)
      .attr("stroke", "#fff").attr("stroke-width", 2)
      .on("mousemove", (e, d) => showTip(e,
        `<b>${d.year}</b><br>Unemployment: ${fmtPct(d.unemp)}<br>Inflation: ${fmtPct(d.inflation)}` +
        (d.realRate != null ? `<br>Real interest rate: ${fmtPct(d.realRate)}` : "")))
      .on("mouseleave", hideTip);
    dotG.selectAll("circle").filter(isHi).raise();

    const hi = vis.filter(isHi);
    const labelSet = new Set([curYear]);
    if (hi.length) { labelSet.add(hi[0].year); labelSet.add(hi[hi.length - 1].year); }
    if (era.id === "all" && !brushYears) [1974, 1980, 1983, 2009, 2015, 2020].forEach(v => labelSet.add(v));
    labG.selectAll("text").data(vis.filter(d => labelSet.has(d.year)), d => d.year).join("text")
      .attr("class", "annot").attr("font-weight", 600)
      .attr("x", d => x(d.unemp) + 9).attr("y", d => y(d.inflation) - 7)
      .text(d => d.year);
  }

  function eraHtml(e) {
    if (e.id === "all") return `<strong>Five decades, four disinflations.</strong>Inflation has been brought down several times.
      The path shows how unemployment moved each time. Pick an episode above to see its cost.`;
    const s = stats(e.years[0], e.years[1]);
    const painless = s.du <= PAINLESS;
    const story = typeof e.story === "function" ? e.story() : e.story;
    return `<span class="badge ${painless ? "painless" : "costly"}">${painless ? "Painless" : "Costly"}</span>
      <strong>${e.label}</strong>
      <div class="stat-row">
        <div><span class="num">${fmtPct(s.p0)} → ${fmtPct(s.p1)}</span><span class="lbl">inflation</span></div>
        <div><span class="num">${painless ? "none" : fmtPts(s.du)}</span><span class="lbl">rise in unemployment${painless ? "" : ` (peak ${fmtPct(s.uPeak)} in ${s.uPeakYear})`}</span></div>
      </div>
      ${s.extraMillions != null ? `<div class="stat-row">
        <div><span class="num">${s.extraMillions > 0.05 ? "+" + fmt1(s.extraMillions) + "M" : "none"}</span><span class="lbl">extra people unemployed at the worst point (FRED)</span></div>
        <div><span class="num">${fmt1(s.weeks0)} → ${fmt1(s.weeksPeak)} wks</span><span class="lbl">median time out of work</span></div>
      </div>` : ""}
      ${story}`;
  }

  const eb = d3.select("#era-buttons").selectAll("button").data(eras).join("button")
    .text(d => d.label).classed("active", d => d === era)
    .on("click", (e, d) => {
      era = d; brushYears = null; curYear = 2021;
      d3.select("#year-slider").property("value", 2021); d3.select("#year-out").text(2021);
      eb.classed("active", b => b === era);
      d3.select("#era-text").html(eraHtml(d));
      if (monthly) { monthly.clearBrush(); monthly.setBand(d.id === "all" ? null : d.years); }
      render();
    });
  d3.select("#era-text").html(eraHtml(era));

  const ys = d3.select("#year-slider");
  ys.on("input", e => { curYear = +e.target.value; d3.select("#year-out").text(curYear); render(); });
  let timer = null;
  d3.select("#play-btn").on("click", function () {
    if (timer) { timer.stop(); timer = null; d3.select(this).text("▶ Play"); return; }
    d3.select(this).text("❚❚ Pause");
    if (curYear >= 2021) curYear = 1970;
    timer = d3.interval(() => {
      curYear++;
      ys.property("value", curYear); d3.select("#year-out").text(curYear);
      render();
      if (curYear >= 2021) { timer.stop(); timer = null; d3.select("#play-btn").text("▶ Play"); }
    }, 350);
  });

  render();
  return {
    setMonthly(m) { monthly = m; m.setBand(era.id === "all" ? null : era.years); },
    setBrushYears(set) {
      brushYears = set;
      if (set) {
        const yrs = [...set].filter(v => byYear.has(v)).sort();
        d3.select("#era-text").html(yrs.length
          ? `<strong>Your selection: ${yrs[0]}–${yrs[yrs.length - 1]}</strong>Highlighted in orange in the chart.
             Inflation went from ${fmtPct(get(yrs[0]).inflation)} to ${fmtPct(get(yrs[yrs.length - 1]).inflation)} and
             unemployment from ${fmtPct(get(yrs[0]).unemp)} to ${fmtPct(get(yrs[yrs.length - 1]).unemp)}.`
          : "<strong>Your selection is before 1970</strong>, so it has no inflation data in the chart.");
      } else d3.select("#era-text").html(eraHtml(era));
      render();
    }
  };
}

/* =========================================================
 * 2b. MONTHLY HUMAN COST (economics.csv), band + brush
 * ========================================================= */
function initMonthly(econ, usChart) {
  const W = 1100, H = 390, m = { top: 90, right: 30, bottom: 34, left: 55 };
  const { g, w, h } = makeSvg("#chart-monthly", W, H, m);
  addTitle("#chart-monthly", 20, "The human cost, month by month (1967–2015)",
    "Shaded band = selected episode. Click and drag to brush any time range.");
  const gap = 34, h1 = (h - gap) * 0.55, h2 = (h - gap) * 0.45;
  const x = d3.scaleTime().domain(d3.extent(econ, d => d.date)).range([0, w]);
  const y1 = d3.scaleLinear().domain([0, d3.max(econ, d => d.unemploy) * 1.05]).range([h1, 0]).nice();
  const top2 = h1 + gap;
  const y2 = d3.scaleLinear().domain([0, d3.max(econ, d => d.uempmed) * 1.05]).range([top2 + h2, top2]).nice();

  const bandG = g.append("g");

  g.append("g").attr("class", "grid").call(d3.axisLeft(y1).ticks(4).tickSize(-w).tickFormat(""));
  g.append("g").attr("class", "axis").call(d3.axisLeft(y1).ticks(4).tickFormat(d => d + "M"));
  g.append("path").datum(econ).attr("fill", C.blue).attr("fill-opacity", .2)
    .attr("d", d3.area().x(d => x(d.date)).y0(h1).y1(d => y1(d.unemploy)));
  g.append("path").datum(econ).attr("fill", "none").attr("stroke", C.blue).attr("stroke-width", 2)
    .attr("d", d3.line().x(d => x(d.date)).y(d => y1(d.unemploy)));
  g.append("text").attr("class", "labels").attr("y", -10).attr("font-weight", 600).text("Millions of Americans unemployed");

  g.append("g").attr("class", "grid").call(d3.axisLeft(y2).ticks(3).tickSize(-w).tickFormat(""));
  g.append("g").attr("class", "axis").call(d3.axisLeft(y2).ticks(3).tickFormat(d => d + "w"));
  g.append("path").datum(econ).attr("fill", "none").attr("stroke", C.slate).attr("stroke-width", 2)
    .attr("d", d3.line().x(d => x(d.date)).y(d => y2(d.uempmed)));
  g.append("text").attr("class", "labels").attr("y", top2 - 10).attr("font-weight", 600)
    .text("Median weeks a jobless person has been searching");
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${top2 + h2})`)
    .call(d3.axisBottom(x).ticks(d3.timeYear.every(4)));

  const cross = g.append("line").attr("y1", 0).attr("y2", top2 + h2).attr("stroke", C.text2)
    .attr("stroke-dasharray", "3 3").style("opacity", 0).attr("pointer-events", "none");
  const bisect = d3.bisector(d => d.date).center;

  const brush = d3.brushX().extent([[0, 0], [w, top2 + h2]])
    .on("brush end", ({ selection, sourceEvent }) => {
      if (!sourceEvent) return;
      if (!selection) { usChart.setBrushYears(null); return; }
      const [a, b] = selection.map(x.invert);
      usChart.setBrushYears(new Set(d3.range(a.getFullYear(), b.getFullYear() + 1)));
    });
  const bg = g.append("g").attr("class", "brush").call(brush);
  bg.on("dblclick", () => { bg.call(brush.move, null); usChart.setBrushYears(null); });
  bg.on("mousemove.tip", e => {
    const [mx] = d3.pointer(e, g.node());
    const d = econ[bisect(econ, x.invert(mx))];
    cross.attr("x1", x(d.date)).attr("x2", x(d.date)).style("opacity", 1);
    showTip(e, `<b>${d3.timeFormat("%B %Y")(d.date)}</b><br>Unemployed: ${fmt1(d.unemploy)} million<br>Median search: ${d.uempmed} weeks<br>Personal savings rate: ${d.psavert}%`);
  }).on("mouseleave.tip", () => { cross.style("opacity", 0); hideTip(); });

  return {
    clearBrush() { bg.call(brush.move, null); },
    setBand(years) {
      const data = years ? [years] : [];
      const end = econ[econ.length - 1].date;
      const bx0 = yrs => x(new Date(yrs[0], 0, 1)), bx1 = yrs => x(d3.min([new Date(yrs[1] + 1, 0, 1), end]));
      bandG.selectAll("rect").data(data).join("rect")
        .attr("y", -4).attr("height", top2 + h2 + 4).attr("fill", C.blue).attr("fill-opacity", 0.08)
        .attr("stroke", C.blue).attr("stroke-opacity", 0.4).attr("stroke-dasharray", "3 3")
        .transition().duration(500).attr("x", bx0).attr("width", d => Math.max(0, bx1(d) - bx0(d)));
      bandG.selectAll("text").data(data.filter(d => d[0] <= 2015)).join("text")
        .attr("class", "annot").attr("font-weight", 700).attr("fill", C.blueDark).attr("y", -30)
        .attr("text-anchor", "middle")
        .transition().duration(500).attr("x", d => (bx0(d) + bx1(d)) / 2).text(d => `${d[0]}–${d[1]}`);
    }
  };
}

/* =========================================================
 * 3. SIMULATOR: credibility vs. toughness
 * ========================================================= */
function initSim() {
  const W = 640, H = 665, m = { left: 65, right: 30 };
  const svg = d3.select("#chart-sim").attr("viewBox", `0 0 ${W} ${H}`);
  const w = W - m.left - m.right;
  addTitle("#chart-sim", 20, "Model simulation: bringing 10% inflation down to 2%",
    "Not data. Each dot is one simulated year. Shaded area = unemployment above the natural rate.");
  const hTop = 210, hBot = 190, top0 = 95, bot0 = top0 + hTop + 100;
  svg.append("text").attr("class", "labels").attr("font-weight", 600).attr("x", m.left).attr("y", top0 - 18).text("Inflation");
  svg.append("text").attr("class", "labels").attr("font-weight", 600).attr("x", m.left).attr("y", bot0 - 18).text("Unemployment (the job cost)");
  const top = svg.append("g").attr("transform", `translate(${m.left},${top0})`);
  const bot = svg.append("g").attr("transform", `translate(${m.left},${bot0})`);

  const beta = 0.5, target = 2, start = 10, years = 20;
  const xt = d3.scaleLinear().domain([0, years]).range([0, w]);
  const yi = d3.scaleLinear().range([hTop, 0]);
  const yu = d3.scaleLinear().domain([4, 10.5]).range([hBot, 0]);

  const topAxes = top.append("g");
  drawAxes(bot, xt, yu, w, hBot, "Years since the policy started", "Unemployment", { yTicks: 4, xFormat: d => "yr " + d });
  bot.append("line").attr("x1", 0).attr("x2", w).attr("y1", yu(U_STAR)).attr("y2", yu(U_STAR))
    .attr("stroke", C.text).attr("stroke-dasharray", "6 4");
  bot.append("text").attr("class", "annot-muted").attr("x", w).attr("y", yu(U_STAR) + 14).attr("text-anchor", "end")
    .text("natural rate 5.5%");
  const costArea = bot.append("path").attr("fill", C.orange).attr("fill-opacity", 0.25);
  const uLine = bot.append("path").attr("fill", "none").attr("stroke", C.blue).attr("stroke-width", 2);
  const uDots = bot.append("g");
  const piLine = top.append("path").attr("fill", "none").attr("stroke", C.orange).attr("stroke-width", 2);
  const piDots = top.append("g");
  const doneMark = top.append("g");

  let state = { c: 0, u: 8 }, timer = null;
  const runs = [];

  function simulate(c, uPol) {
    const out = [{ t: 0, u: U_STAR, pi: start, expct: start }];
    let reached = null;
    for (let t = 1; t <= years; t++) {
      const prev = out[t - 1].pi;
      const u = reached ? U_STAR : uPol;
      const expct = c * target + (1 - c) * prev;
      const pi = expct - beta * (u - U_STAR);
      out.push({ t, u, pi, expct });
      if (!reached && pi <= target + 0.1) reached = t;
    }
    const cost = d3.sum(out, d => Math.max(0, d.u - U_STAR));
    return { series: out, reached, cost };
  }

  function axes(series) {
    yi.domain([Math.min(-1, d3.min(series, d => d.pi) - 0.5), 11]).nice();
    topAxes.selectAll("*").remove();
    drawAxes(topAxes, xt, yi, w, hTop, "", "Inflation", { yTicks: 5, xFormat: d => "yr " + d });
    topAxes.append("line").attr("x1", 0).attr("x2", w).attr("y1", yi(target)).attr("y2", yi(target))
      .attr("stroke", C.text).attr("stroke-dasharray", "6 4");
    topAxes.append("text").attr("class", "annot-muted").attr("x", w).attr("y", yi(target) - 6)
      .attr("text-anchor", "end").text("2% target");
  }

  function draw(res, upTo) {
    const shown = res.series.slice(0, upTo + 1);
    piLine.attr("d", d3.line().x(d => xt(d.t)).y(d => yi(d.pi))(shown));
    uLine.attr("d", d3.line().x(d => xt(d.t)).y(d => yu(d.u)).curve(d3.curveStepAfter)(shown));
    costArea.attr("d", d3.area().x(d => xt(d.t)).y0(yu(U_STAR)).y1(d => yu(Math.max(U_STAR, d.u))).curve(d3.curveStepAfter)(shown));
    const tipHtml = d => `<b>${d.t === 0 ? "Start" : "Year " + d.t}</b><br>Expected inflation: ${fmtPct(d.expct)}<br>Actual inflation: ${fmtPct(d.pi)}<br>Unemployment: ${fmtPct(d.u)}`;
    piDots.selectAll("circle").data(shown, d => d.t).join("circle").attr("r", 4.5)
      .attr("cx", d => xt(d.t)).attr("cy", d => yi(d.pi)).attr("fill", C.orange).attr("stroke", "#fff").attr("stroke-width", 1.5)
      .on("mousemove", (e, d) => showTip(e, tipHtml(d))).on("mouseleave", hideTip);
    uDots.selectAll("circle").data(shown, d => d.t).join("circle").attr("r", 4)
      .attr("cx", d => xt(d.t)).attr("cy", d => yu(d.u)).attr("fill", C.blue).attr("stroke", "#fff").attr("stroke-width", 1.5)
      .on("mousemove", (e, d) => showTip(e, tipHtml(d))).on("mouseleave", hideTip);

    const done = res.reached != null && upTo >= res.reached;
    doneMark.selectAll("*").remove();
    if (done) {
      doneMark.append("line").attr("x1", xt(res.reached)).attr("x2", xt(res.reached)).attr("y1", 0).attr("y2", hTop)
        .attr("stroke", C.blue).attr("stroke-dasharray", "2 3");
      doneMark.append("text").attr("class", "annot").attr("font-weight", 700).attr("fill", C.blueDark)
        .attr("x", xt(res.reached) + 6).attr("y", 14).text(`Target reached in year ${res.reached}`);
    }
    const costSoFar = d3.sum(shown, d => Math.max(0, d.u - U_STAR));
    const finished = upTo >= years || done;
    let msg = `<span class="big">${fmt1(costSoFar * LABOR_FORCE / 100)}M</span><span class="big-label">person-years of unemployment${finished ? "" : " so far"}</span><br>`;
    if (!finished) msg += "Running…";
    else if (res.reached == null) msg += `Inflation never reached 2% in ${years} years. Without credibility, holding unemployment at the natural rate does not reduce inflation at all.`;
    else if (res.cost < 0.05) msg += `<strong>Painless.</strong> Inflation reached the target in ${res.reached} years with no rise in unemployment, because people believed the target.`;
    else msg += `Reached 2% in <strong>${res.reached} years</strong>. The job cost was ${fmt1(res.cost)} point-years of extra unemployment.`;
    d3.select("#sim-readout").html(msg);
  }

  function reset() {
    if (timer) { timer.stop(); timer = null; }
    const res = simulate(state.c, state.u);
    axes(res.series); piDots.selectAll("*").remove(); uDots.selectAll("*").remove();
    draw(res, 0);
    d3.select("#sim-readout").html(`<span class="big">10% → 2%</span><span class="big-label">the goal</span><br>Choose credibility and toughness, then press <strong>Run the policy</strong>.`);
  }
  function run() {
    reset();
    const res = simulate(state.c, state.u);
    const last = res.reached != null ? Math.min(years, res.reached + 3) : years;
    let t = 0;
    timer = d3.interval(() => {
      t++; draw(res, t);
      if (t >= last) {
        timer.stop(); timer = null;
        runs.unshift({ c: state.c, u: state.u, reached: res.reached, cost: res.cost });
        if (runs.length > 5) runs.pop();
        d3.select("#runs-table tbody").selectAll("tr").data(runs).join("tr").html(r =>
          `<td>${Math.round(r.c * 100)}%</td><td>${fmtPct(r.u)}</td><td>${r.reached ?? "never"}</td><td>${fmt1(r.cost * LABOR_FORCE / 100)}M</td>`);
      }
    }, 220);
  }

  function setControls(c, u) {
    state.c = c; state.u = u;
    d3.select("#sim-c").property("value", c); d3.select("#sim-c-out").text(Math.round(c * 100) + "%");
    d3.select("#sim-u").property("value", u); d3.select("#sim-u-out").text(fmtPct(u));
  }
  d3.select("#sim-c").on("input", e => { setControls(+e.target.value, state.u); d3.selectAll("#sim-presets button").classed("active", false); reset(); });
  d3.select("#sim-u").on("input", e => { setControls(state.c, +e.target.value); d3.selectAll("#sim-presets button").classed("active", false); reset(); });
  d3.selectAll("#sim-presets button").on("click", function () {
    d3.selectAll("#sim-presets button").classed("active", false);
    d3.select(this).classed("active", true);
    setControls(+this.dataset.c, +this.dataset.u);
    run();
  });
  d3.select("#sim-run").on("click", run);
  setControls(0, 8);
  reset();
}

/* =========================================================
 * 4. WORLD: every disinflation episode
 * ========================================================= */
function initWorld(byCountry) {
  // Scatter: inflation cut (log) vs. rise in unemployment
  const S = { W: 640, H: 480, m: { top: 75, right: 20, bottom: 55, left: 65 } };
  const { g, w, h } = makeSvg("#chart-episodes", S.W, S.H, S.m);
  addTitle("#chart-episodes", 20, "Each dot is one disinflation episode", "Hover for details. Click to see the episode below.");
  const x = d3.scaleLog().domain([3, 5000]).range([0, w]);
  const y = d3.scaleLinear().range([h, 0]);
  const axesG = g.append("g"), bandG = g.append("g"), dotG = g.append("g"), selLab = g.append("text").attr("class", "annot").attr("font-weight", 700);

  // Bars: share painless by decade
  const B = { W: 420, H: 480, m: { top: 75, right: 20, bottom: 55, left: 60 } };
  const bars = makeSvg("#chart-decades", B.W, B.H, B.m);
  addTitle("#chart-decades", 20, "Share painless, by decade", "Decade in which inflation peaked.");
  const decades = [1970, 1980, 1990, 2000, 2010];
  const by = d3.scaleBand().domain(decades).range([0, bars.h]).padding(0.3);
  const bx = d3.scaleLinear().domain([0, 1]).range([0, bars.w]);
  bars.g.append("g").attr("class", "grid").attr("transform", `translate(0,${bars.h})`)
    .call(d3.axisBottom(bx).ticks(4).tickSize(-bars.h).tickFormat(""));
  bars.g.append("g").attr("class", "axis").attr("transform", `translate(0,${bars.h})`)
    .call(d3.axisBottom(bx).ticks(4).tickFormat(d3.format(".0%")));
  bars.g.append("g").attr("class", "axis").call(d3.axisLeft(by).tickSize(0).tickFormat(d => d + "s"))
    .selectAll("text").style("font-size", "13px").style("font-weight", "600").attr("dx", "-6px");
  bars.g.append("text").attr("class", "labels").attr("x", bars.w / 2).attr("y", bars.h + 42).attr("text-anchor", "middle")
    .text("Share of episodes");
  const lg = d3.select("#chart-decades").append("g").attr("transform", `translate(${B.m.left},62)`);
  [["Painless", C.blue], ["Costly", C.orange]].forEach(([t, c], i) => {
    lg.append("circle").attr("cx", i * 90).attr("cy", -4).attr("r", 6).attr("fill", c);
    lg.append("text").attr("class", "legendName").attr("x", i * 90 + 10).attr("y", 0).text(t);
  });
  const barG = bars.g.append("g");

  let useIlo = false, income = "all", selected = null, hoverDecade = null;

  function render() {
    const all = findEpisodes(byCountry, useIlo);
    const eps = all.filter(e => income === "all" || e.income === income);
    if (!selected || !eps.find(e => e.country === selected.country && e.y0 === selected.y0)) {
      selected = eps.find(e => e.country === "United States" && e.y0 === 1980) || eps[0];
    } else selected = eps.find(e => e.country === selected.country && e.y0 === selected.y0);

    // scatter axes
    y.domain([-0.5, Math.max(6, d3.max(eps, e => e.du) + 0.5)]).nice();
    axesG.selectAll("*").remove();
    drawAxes(axesG, x, y, w, h, "How much inflation fell (percentage points, log scale)", "Rise in unemployment (pts)", {
      xTickValues: [3, 5, 10, 20, 50, 100, 300, 1000, 3000], xFormat: d3.format(","), yFormat: d => d, yTicks: 6 });
    bandG.selectAll("*").remove();
    bandG.append("rect").attr("x", 0).attr("width", w).attr("y", y(PAINLESS)).attr("height", y(-0.5) - y(PAINLESS))
      .attr("fill", C.blue).attr("fill-opacity", 0.08);
    bandG.append("text").attr("class", "annot").attr("fill", C.blueDark).attr("font-weight", 600)
      .attr("x", w - 4).attr("y", y(PAINLESS) - 6).attr("text-anchor", "end").text("Painless zone: unemployment rose ≤ 0.5 pts");

    const key = e => e.country + e.y0;
    dotG.selectAll("circle").data(eps, key).join(
      enter => enter.append("circle").attr("r", 0).attr("cx", e => x(e.cut)).attr("cy", e => y(e.du)),
      update => update, exit => exit.transition().duration(300).attr("r", 0).remove())
      .style("cursor", "pointer")
      .on("mousemove", (ev, e) => showTip(ev, `<b>${e.country}, ${e.y0}–${e.y1}</b><br>${e.income}<br>Inflation: ${fmtBig(e.p0)} → ${fmtBig(e.p1)}<br>Unemployment: ${fmtPct(e.u0)} → peak ${fmtPct(e.uPeak)} (${fmtPts(e.du)})<br><em>${e.painless ? "Painless" : "Costly"}. Click for details.</em>`))
      .on("mouseleave", hideTip)
      .on("click", (ev, e) => { selected = e; styleDots(); drawEpisode(selected); })
      .transition().duration(600)
      .attr("cx", e => x(Math.min(5000, Math.max(3, e.cut)))).attr("cy", e => y(e.du)).attr("r", 4.5);
    styleDots();

    // decade bars
    const dec = decades.map(d => {
      const s = eps.filter(e => e.decade === d);
      return { d, n: s.length, share: s.length ? s.filter(e => e.painless).length / s.length : 0 };
    });
    barG.selectAll("g.bar").data(dec, d => d.d).join(enter => {
      const gg = enter.append("g").attr("class", "bar");
      gg.append("rect").attr("class", "bg"); gg.append("rect").attr("class", "fg"); gg.append("text").attr("class", "annot");
      return gg;
    }).each(function (d) {
      const gg = d3.select(this);
      gg.select(".bg").attr("x", 0).attr("y", by(d.d)).attr("height", by.bandwidth()).attr("rx", 3)
        .attr("fill", d.n ? C.orange : "#eee").attr("fill-opacity", 0.85).transition().duration(600).attr("width", bars.w);
      gg.select(".fg").attr("x", 0).attr("y", by(d.d)).attr("height", by.bandwidth()).attr("rx", 3)
        .attr("fill", C.blue).attr("stroke", "#fff").attr("stroke-width", 2).transition().duration(600).attr("width", bx(d.share));
      gg.select("text").attr("x", 6).attr("y", by(d.d) + by.bandwidth() + 13).attr("fill", "#555")
        .text(d.n ? `${Math.round(d.share * 100)}% painless (n = ${d.n})` : "no episodes");
    }).style("cursor", "default")
      .on("mouseenter", (ev, d) => { hoverDecade = d.d; styleDots(); })
      .on("mousemove", (ev, d) => showTip(ev, `<b>${d.d}s</b><br>${d.n} episodes<br>${Math.round(d.share * 100)}% painless, ${Math.round((1 - d.share) * 100)}% costly`))
      .on("mouseleave", () => { hoverDecade = null; styleDots(); hideTip(); });

    // summary
    const nP = eps.filter(e => e.painless).length;
    const medDu = d3.median(eps, e => e.du);
    d3.select("#world-summary").html(
      `<span class="big">${nP} of ${eps.length} (${Math.round(nP / eps.length * 100)}%)</span>
       <span class="big-label">disinflation episodes${income === "all" ? "" : " in " + income.toLowerCase() + " countries"} were painless</span><br>
       In the rest, unemployment rose by a median of <strong>${fmt1(d3.median(eps.filter(e => !e.painless), e => e.du) || 0)} points</strong>.
       Across all episodes the median rise is ${fmt1(medDu)} points.
       ${useIlo ? "<em>Includes modeled ILO estimates, which are smoother and can hide job losses.</em>" : "Based on national unemployment surveys only."}`);
    updateAnswer(all);
    drawEpisode(selected);
  }

  function styleDots() {
    dotG.selectAll("circle")
      .attr("fill", e => e.painless ? C.blue : C.orange)
      .attr("fill-opacity", e => hoverDecade == null || e.decade === hoverDecade ? 0.8 : 0.12)
      .attr("stroke", e => e === selected ? "#000" : "#fff")
      .attr("stroke-width", e => e === selected ? 2.5 : 1);
    dotG.selectAll("circle").filter(e => e === selected).raise();
    selLab.text(selected ? `${selected.country} ${selected.y0}` : "")
      .attr("x", selected ? x(Math.min(5000, Math.max(3, selected.cut))) + 8 : -999)
      .attr("y", selected ? y(selected.du) - 8 : -999);
  }

  function updateAnswer(all) {
    const share = s => Math.round(s.filter(e => e.painless).length / s.length * 100);
    const hi = all.filter(e => e.income === "High income");
    d3.select("#answer-world").html(`<strong>Worldwide, the record is mixed.</strong> Of ${all.length} disinflation episodes
      we found${useIlo ? " (including modeled ILO data)" : " in national survey data"}, <strong>${share(all)}%</strong> were painless.
      In high-income countries only <strong>${share(hi)}%</strong> were. Painless cases were more common after 2000 than in the
      1970s and 1980s (section 4).`);
  }

  d3.selectAll("#income-seg button").on("click", function () {
    income = this.dataset.i;
    d3.selectAll("#income-seg button").classed("active", function () { return this.dataset.i === income; });
    render();
  });
  d3.select("#ilo-toggle").on("change", function () { useIlo = this.checked; render(); });
  render();
}

function drawEpisode(e) {
  const { g, w, h } = makeSvg("#chart-country", 640, 440, { top: 75, right: 30, bottom: 55, left: 65 });
  if (!e) { d3.select("#episode-card").html("No episode selected."); return; }
  addTitle("#chart-country", 20, `${e.country}: the ${e.y0}–${e.y1} episode in context`,
    "Gray = the country's full path. Blue = the disinflation episode.");
  const rows = e.path;
  const x = d3.scaleLinear().domain(d3.extent(rows, d => d.unemp)).nice().range([0, w]);
  const maxI = d3.max(rows, d => d.inflation), minI = d3.min(rows, d => d.inflation);
  const y = (maxI > 40 ? d3.scaleSymlog().constant(5) : d3.scaleLinear())
    .domain([Math.min(0, minI), maxI]).nice().range([h, 0]);
  drawAxes(g, x, y, w, h, "Unemployment rate", "Inflation" + (maxI > 40 ? " (compressed scale)" : ""), { xTicks: 6, yTicks: 6 });

  const inEp = d => d.year >= e.y0 && d.year <= e.y1;
  const pairs = d3.pairs(rows).filter(([a, b]) => b.year === a.year + 1);
  g.append("g").selectAll("line").data(pairs).join("line")
    .attr("x1", d => x(d[0].unemp)).attr("y1", d => y(d[0].inflation))
    .attr("x2", d => x(d[1].unemp)).attr("y2", d => y(d[1].inflation))
    .attr("stroke", d => inEp(d[0]) && inEp(d[1]) ? C.blue : C.lightGray)
    .attr("stroke-width", d => inEp(d[0]) && inEp(d[1]) ? 2.5 : 1.2);
  g.append("g").selectAll("circle").data(rows.slice().sort((a, b) => inEp(a) - inEp(b))).join("circle")
    .attr("cx", d => x(d.unemp)).attr("cy", d => y(d.inflation))
    .attr("r", d => inEp(d) ? 6 : 3.5).attr("fill", d => inEp(d) ? C.blue : C.lightGray)
    .attr("stroke", "#fff").attr("stroke-width", 1.5)
    .on("mousemove", (ev, d) => showTip(ev, `<b>${e.country} ${d.year}</b><br>Unemployment: ${fmtPct(d.unemp)}<br>Inflation: ${fmtBig(d.inflation)}`))
    .on("mouseleave", hideTip);
  rows.filter(d => d.year === e.y0 || d.year === e.y1).forEach(d =>
    g.append("text").attr("class", "annot").attr("font-weight", 700)
      .attr("x", x(d.unemp) + 9).attr("y", y(d.inflation) - 8).text(d.year === e.y0 ? `${d.year} (start)` : `${d.year} (end)`));

  d3.select("#episode-card").html(`
    <span class="badge ${e.painless ? "painless" : "costly"}">${e.painless ? "Painless" : "Costly"}</span>
    <strong>${e.country}, ${e.y0}–${e.y1}</strong><br><span class="big-label">${e.income}</span>
    <div class="stat-row">
      <div><span class="num">${fmtBig(e.p0)} → ${fmtBig(e.p1)}</span><span class="lbl">inflation (cut of ${d3.format(",.1f")(e.cut)} pts)</span></div>
    </div>
    <div class="stat-row">
      <div><span class="num">${e.painless ? (e.du < 0.05 ? "none" : fmtPts(e.du)) : fmtPts(e.du)}</span><span class="lbl">rise in unemployment (${fmtPct(e.u0)} → peak ${fmtPct(e.uPeak)} in ${e.uPeakYear})</span></div>
    </div>
    ${e.painless ? "Inflation fell without a meaningful rise in joblessness." : "Bringing inflation down came with a clear rise in joblessness."}`);
}

/* =========================================================
 * 5. KAGGLE vs. REAL: when inflation falls, does unemployment rise?
 * ========================================================= */
function initNoise(fin, us, econ) {
  const { g, w, h } = makeSvg("#chart-noise", 640, 520, { top: 75, right: 30, bottom: 55, left: 65 });
  addTitle("#chart-noise", 20, "When inflation falls, does unemployment rise?", "Each dot is the change from one period to the next. Dashed line = best linear fit.");
  const x = d3.scaleLinear().range([0, w]);
  const y = d3.scaleLinear().range([h, 0]);
  const axesG = g.append("g"), quadG = g.append("g"), dotG = g.append("g");
  const fitLine = g.append("line").attr("stroke", C.text).attr("stroke-width", 2).attr("stroke-dasharray", "6 4");
  const label = g.append("text").attr("class", "annot").attr("font-weight", 700).attr("x", w).attr("y", -10).attr("text-anchor", "end");

  const diffs = (arr, keyFn) => d3.pairs(arr).map(([a, b]) => ({
    label: keyFn(b), dInf: b.inflation - a.inflation, dU: b.unemp - a.unemp
  }));
  const lag1 = arr => pearson(arr.slice(0, -1), arr.slice(1));
  const finLag = lag1(fin.map(d => d.unemp)), econLag = lag1(econ.map(d => d.unemploy));

  const sets = {
    kaggle: { pts: diffs(fin, d => d.date), r: 3, op: 0.3, name: "Kaggle, day-to-day (n = 2,999)" },
    us: { pts: diffs(us, d => d.year), r: 6, op: 0.85, name: "U.S., year-to-year (n = 51)" }
  };

  function render(key) {
    const s = sets[key];
    const ext = v => Math.max(1, d3.max(s.pts, p => Math.abs(v(p)))) * 1.08;
    x.domain([-ext(p => p.dInf), ext(p => p.dInf)]);
    y.domain([-ext(p => p.dU), ext(p => p.dU)]);
    axesG.selectAll("*").remove();
    drawAxes(axesG, x, y, w, h, "Change in inflation (pts)", "Change in unemployment (pts)",
      { xFormat: d3.format("+"), yFormat: d3.format("+") });
    quadG.selectAll("*").remove();
    quadG.append("rect").attr("x", 0).attr("y", 0).attr("width", x(0)).attr("height", y(0)).attr("fill", C.orange).attr("fill-opacity", 0.08);
    quadG.append("rect").attr("x", 0).attr("y", y(0)).attr("width", x(0)).attr("height", h - y(0)).attr("fill", C.blue).attr("fill-opacity", 0.08);
    quadG.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", 0).attr("y2", h).attr("stroke", C.gray);
    quadG.append("line").attr("x1", 0).attr("x2", w).attr("y1", y(0)).attr("y2", y(0)).attr("stroke", C.gray);
    quadG.append("text").attr("class", "annot").attr("font-weight", 600).attr("fill", "#b35900").attr("x", 6).attr("y", 16)
      .text("Inflation fell, jobs lost");
    quadG.append("text").attr("class", "annot").attr("font-weight", 600).attr("fill", C.blueDark).attr("x", 6).attr("y", h - 8)
      .text("Inflation fell, jobs gained");

    dotG.selectAll("circle").data(s.pts, (d, i) => key + i).join(
      enter => enter.append("circle").attr("cx", x(0)).attr("cy", y(0)).attr("r", 0)
        .call(en => en.transition().duration(700).delay((d, i) => i % 300)
          .attr("cx", d => x(d.dInf)).attr("cy", d => y(d.dU)).attr("r", s.r)),
      update => update, exit => exit.transition().duration(300).attr("r", 0).remove())
      .attr("fill", d => d.dInf < 0 ? (d.dU > 0 ? C.orange : C.blue) : C.gray)
      .attr("fill-opacity", s.op).attr("stroke", key === "us" ? "#fff" : "none")
      .on("mousemove", (e, d) => showTip(e, `<b>${d.label}</b><br>Inflation change: ${fmtPts(d.dInf)}<br>Unemployment change: ${fmtPts(d.dU)}`))
      .on("mouseleave", hideTip);

    const xs = s.pts.map(p => p.dInf), ysv = s.pts.map(p => p.dU);
    const r = pearson(xs, ysv);
    const mx = d3.mean(xs), my = d3.mean(ysv);
    const b = d3.sum(xs, (v, i) => (v - mx) * (ysv[i] - my)) / d3.sum(xs, v => (v - mx) ** 2), a = my - b * mx;
    const [x0, x1] = x.domain();
    fitLine.transition().duration(700).attr("x1", x(x0)).attr("x2", x(x1)).attr("y1", y(a + b * x0)).attr("y2", y(a + b * x1));
    label.text(`${s.name}: r = ${d3.format("+.2f")(r)}`);

    const fell = s.pts.filter(p => p.dInf < 0), rose = fell.filter(p => p.dU > 0);
    const pct = Math.round(rose.length / fell.length * 100);
    d3.select("#noise-readout").html(key === "kaggle"
      ? `<span class="big">${pct}%</span><span class="big-label">of days with falling inflation saw unemployment rise</span><br>
         That is a coin flip. Unemployment in this file jumps randomly: its day-to-day autocorrelation is
         <strong>${d3.format(".2f")(finLag)}</strong>, versus <strong>${d3.format(".2f")(econLag)}</strong> for real monthly
         U.S. unemployment (economics.csv). This dataset cannot answer our question.`
      : `<span class="big">${pct}%</span><span class="big-label">of years with falling inflation saw unemployment rise (${rose.length} of ${fell.length})</span><br>
         In real U.S. data, falling inflation came with rising unemployment <em>less than half the time</em>.
         The cost is real in some episodes (1974–75, 1980–82) but is not automatic.`);
  }
  d3.selectAll("#noise-seg button").on("click", function () {
    d3.selectAll("#noise-seg button").classed("active", false);
    d3.select(this).classed("active", true);
    render(this.dataset.d);
  });
  render("kaggle");
}
