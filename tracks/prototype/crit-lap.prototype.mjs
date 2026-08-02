/**
 * PROTOTYPE — throwaway. Answers wattsUp issue #9: "Track element format, and
 * the crit lap itself".
 *
 * Authors one crit lap in the proposed element format, derives the 1-D grade
 * profile, the corner table and the 2-D polyline from it, validates closure,
 * and emits a self-contained HTML sheet to look at.
 *
 * Not production code. No tests, no types, no imports from the app. The
 * validated decisions get folded into `tracks/` properly; this file lives on
 * the `prototype/crit-lap` branch and nowhere else.
 *
 *   node tracks/prototype/crit-lap.prototype.mjs > out.html
 */

// ---------------------------------------------------------------------------
// The authoring format under test
// ---------------------------------------------------------------------------
//
//   { kind: "straight", m, pct }
//   { kind: "corner",   r, turnDeg, pct }    turnDeg signed: + right, − left
//
// Distance runs from the start/finish line. Element 12 ends on the line, so
// the lap wraps element 12 → element 1 without a seam.

const AUTHORED = {
  slug: "block-crit",
  name: "The Block",
  description:
    "Four corners around a city block, none of them alike, and a wall on the far side.",
  elements: [
    { kind: "straight", m: 150, pct: -5 }, //  1  drop away from the line
    { kind: "corner", r: 8, turnDeg: 90, pct: 0 }, //  2  T1 — tightest, at the foot of the descent
    { kind: "straight", m: 286, pct: 0 }, //  3  back straight
    { kind: "corner", r: 18, turnDeg: 90, pct: 0 }, //  4  T2
    { kind: "straight", m: 180, pct: -2.5 }, //  5  false flat down
    { kind: "straight", m: 67, pct: 0 }, //  6  levels out before T3
    { kind: "corner", r: 40, turnDeg: 90, pct: 0 }, //  7  T3 — the sweeper
    { kind: "straight", m: 80, pct: 0 }, //  8  run to the wall
    { kind: "straight", m: 150, pct: 8 }, //  9  the wall
    { kind: "straight", m: 30, pct: 0 }, // 10  crest — the only braking room for T4
    { kind: "corner", r: 12, turnDeg: 90, pct: 0 }, // 11  T4 — the decisive one
    { kind: "straight", m: 135, pct: 0 }, // 12  sprint to the line
  ],
};

// ---------------------------------------------------------------------------
// Derivation — 1-D profile and corner table
// ---------------------------------------------------------------------------

const elementLengthM = (el) =>
  el.kind === "straight" ? el.m : (Math.abs(el.turnDeg) * Math.PI * el.r) / 180;

function deriveTrack(authored) {
  const segments = [];
  const corners = [];
  let startDistanceM = 0;
  let cornerIndex = 0;

  for (const el of authored.elements) {
    const distanceM = elementLengthM(el);
    const segment = {
      startDistanceM,
      distanceM,
      gradePct: el.pct,
      cornerIndex: null,
    };

    if (el.kind === "corner") {
      cornerIndex += 1;
      segment.cornerIndex = cornerIndex;
      corners.push({
        index: cornerIndex,
        entryDistanceM: startDistanceM,
        exitDistanceM: startDistanceM + distanceM,
        radiusM: el.r,
        turnDeg: el.turnDeg,
        arcLengthM: distanceM,
        gradePct: el.pct,
      });
    }

    segments.push(segment);
    startDistanceM += distanceM;
  }

  return {
    id: `track:${authored.slug}`,
    name: authored.name,
    description: authored.description,
    lapDistanceM: startDistanceM,
    segments,
    corners,
  };
}

// ---------------------------------------------------------------------------
// Derivation — 2-D centreline
// ---------------------------------------------------------------------------
//
// Heading starts east and is measured counter-clockwise. A right turn of angle
// φ swings the centre of the arc to the right of the heading and decreases the
// heading by φ; a left turn mirrors it. Arcs are sampled every ARC_STEP_DEG so
// the drawn line is smooth without carrying arc metadata into the point list.

const ARC_STEP_DEG = 3;

function trackPolyline(authored) {
  let x = 0;
  let y = 0;
  let heading = 0;
  let turnSumDeg = 0;

  // One run of points per element, so each can be stroked by its own grade.
  const runs = [];

  for (const el of authored.elements) {
    const points = [{ x, y }];

    if (el.kind === "straight") {
      x += el.m * Math.cos(heading);
      y += el.m * Math.sin(heading);
      points.push({ x, y });
    } else {
      const right = el.turnDeg >= 0 ? 1 : -1;
      const sweep = (Math.abs(el.turnDeg) * Math.PI) / 180;
      const cx = x + right * el.r * Math.sin(heading);
      const cy = y - right * el.r * Math.cos(heading);
      const steps = Math.max(2, Math.ceil(Math.abs(el.turnDeg) / ARC_STEP_DEG));

      for (let i = 1; i <= steps; i++) {
        const a = -right * sweep * (i / steps);
        const dx = x - cx;
        const dy = y - cy;
        points.push({
          x: cx + dx * Math.cos(a) - dy * Math.sin(a),
          y: cy + dx * Math.sin(a) + dy * Math.cos(a),
        });
      }

      const last = points[points.length - 1];
      x = last.x;
      y = last.y;
      heading -= right * sweep;
      turnSumDeg += el.turnDeg;
    }

    runs.push({ el, points });
  }

  return { runs, closureErrorM: Math.hypot(x, y), turnSumDeg };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const CLOSURE_TOLERANCE_M = 1;
const TURN_SUM_TOLERANCE_DEG = 0.5;
const ELEVATION_TOLERANCE_M = 0.1;

function validateTrack(authored, geometry, netRiseM) {
  const errors = [];

  if (geometry.closureErrorM > CLOSURE_TOLERANCE_M) {
    errors.push(
      `lap does not close: ends ${geometry.closureErrorM.toFixed(2)} m from the line (tolerance ${CLOSURE_TOLERANCE_M} m)`,
    );
  }
  if (Math.abs(Math.abs(geometry.turnSumDeg) - 360) > TURN_SUM_TOLERANCE_DEG) {
    errors.push(
      `turn angles sum to ${geometry.turnSumDeg}°, not ±360°`,
    );
  }
  if (Math.abs(netRiseM) > ELEVATION_TOLERANCE_M) {
    errors.push(
      `lap does not close in elevation: ${netRiseM.toFixed(2)} m net rise`,
    );
  }

  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Numbers the sheet reports
// ---------------------------------------------------------------------------

// Placeholder only. The corner-speed model belongs to issue #10; this is a flat
// µg ceiling so the radii can be judged as speeds rather than as metres.
const PLACEHOLDER_MU = 0.7;
const G = 9.81;
const corneringSpeedKph = (radiusM) =>
  Math.sqrt(PLACEHOLDER_MU * G * radiusM) * 3.6;

function elevationSeries(track) {
  const series = [{ distanceM: 0, elevationM: 0 }];
  let elevationM = 0;
  let climbM = 0;

  for (const s of track.segments) {
    const rise = s.distanceM * (s.gradePct / 100);
    elevationM += rise;
    if (rise > 0) climbM += rise;
    series.push({
      distanceM: s.startDistanceM + s.distanceM,
      elevationM,
      gradePct: s.gradePct,
    });
  }

  return { series, netRiseM: elevationM, climbM };
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

const track = deriveTrack(AUTHORED);
const geometry = trackPolyline(AUTHORED);
const { series, netRiseM, climbM } = elevationSeries(track);
const validation = validateTrack(AUTHORED, geometry, netRiseM);

const gradeColor = (pct) =>
  pct > 0.05 ? "var(--climb)" : pct < -0.05 ? "var(--descent)" : "var(--flat)";

// --- plan view -------------------------------------------------------------

const allPoints = geometry.runs.flatMap((r) => r.points);
const minX = Math.min(...allPoints.map((p) => p.x));
const maxX = Math.max(...allPoints.map((p) => p.x));
const minY = Math.min(...allPoints.map((p) => p.y));
const maxY = Math.max(...allPoints.map((p) => p.y));
const PAD = 46;
const planW = maxX - minX + PAD * 2;
const planH = maxY - minY + PAD * 2;

// SVG y grows downward; the model's y grows north. Flip on the way out.
const px = (p) => (p.x - minX + PAD).toFixed(2);
const py = (p) => (maxY - p.y + PAD).toFixed(2);
const runPath = (points) =>
  points.map((p, i) => `${i === 0 ? "M" : "L"}${px(p)} ${py(p)}`).join(" ");

const planRuns = geometry.runs
  .map(({ el, points }) => {
    const isCorner = el.kind === "corner";
    return `<path d="${runPath(points)}" fill="none" stroke="${
      isCorner ? "var(--corner)" : gradeColor(el.pct)
    }" stroke-width="${isCorner ? 13 : 11}" stroke-linecap="butt" />`;
  })
  .join("\n      ");

// Corner callouts, pushed outward from the arc centre.
const cornerLabels = geometry.runs
  .filter(({ el }) => el.kind === "corner")
  .map(({ el, points }, i) => {
    const corner = track.corners[i];
    const mid = points[Math.floor(points.length / 2)];
    const first = points[0];
    const last = points[points.length - 1];
    const chordMidX = (first.x + last.x) / 2;
    const chordMidY = (first.y + last.y) / 2;
    let ox = mid.x - chordMidX;
    let oy = mid.y - chordMidY;
    const len = Math.hypot(ox, oy) || 1;
    const push = 34 + el.r * 0.28;
    ox = (ox / len) * push;
    oy = (oy / len) * push;
    const lx = px({ x: mid.x + ox, y: 0 });
    const ly = py({ x: 0, y: mid.y + oy });
    return `<g class="callout">
        <line x1="${px(mid)}" y1="${py(mid)}" x2="${lx}" y2="${ly}" />
        <text x="${lx}" y="${ly}" text-anchor="middle" dy="-6" class="callout-name">T${corner.index}</text>
        <text x="${lx}" y="${ly}" text-anchor="middle" dy="9" class="callout-value">r ${corner.radiusM} m</text>
      </g>`;
  })
  .join("\n      ");

const start = geometry.runs[0].points[0];
const startMarker = `<g class="startline">
        <line x1="${px(start)}" y1="${(Number(py(start)) - 17).toFixed(2)}" x2="${px(start)}" y2="${(Number(py(start)) + 17).toFixed(2)}" />
        <text x="${px(start)}" y="${(Number(py(start)) - 26).toFixed(2)}" text-anchor="middle">START / FINISH</text>
      </g>`;

// Scale bar: 100 m.
const scaleY = planH - 22;
const scaleBar = `<g class="scale">
        <line x1="${PAD}" y1="${scaleY}" x2="${PAD + 100}" y2="${scaleY}" />
        <line x1="${PAD}" y1="${scaleY - 5}" x2="${PAD}" y2="${scaleY + 5}" />
        <line x1="${PAD + 100}" y1="${scaleY - 5}" x2="${PAD + 100}" y2="${scaleY + 5}" />
        <text x="${PAD + 50}" y="${scaleY - 10}" text-anchor="middle">100 m</text>
      </g>`;

// --- elevation profile -----------------------------------------------------

const profW = 1000;
const profH = 190;
const profPadL = 6;
const profPadR = 6;
const profTop = 22;
const profBottom = 34;
const elevs = series.map((s) => s.elevationM);
const elevMin = Math.min(...elevs);
const elevMax = Math.max(...elevs);
const elevSpan = Math.max(1, elevMax - elevMin);
const ex = (d) =>
  (profPadL + (d / track.lapDistanceM) * (profW - profPadL - profPadR)).toFixed(2);
const ey = (e) =>
  (profTop + (1 - (e - elevMin) / elevSpan) * (profH - profTop - profBottom)).toFixed(2);

const profileArea = `M${ex(0)} ${ey(elevMin)} ${series
  .map((s) => `L${ex(s.distanceM)} ${ey(s.elevationM)}`)
  .join(" ")} L${ex(track.lapDistanceM)} ${ey(elevMin)} Z`;

// One stroked run per segment so the profile carries the same grade colours.
const profileRuns = track.segments
  .map((s, i) => {
    const a = series[i];
    const b = series[i + 1];
    const isCorner = s.cornerIndex !== null;
    return `<path d="M${ex(a.distanceM)} ${ey(a.elevationM)} L${ex(b.distanceM)} ${ey(b.elevationM)}" fill="none" stroke="${
      isCorner ? "var(--corner)" : gradeColor(s.gradePct)
    }" stroke-width="3.5" />`;
  })
  .join("\n      ");

const profileCorners = track.corners
  .map(
    (c) => `<g class="prof-corner">
        <line x1="${ex(c.entryDistanceM)}" y1="${profTop - 10}" x2="${ex(c.entryDistanceM)}" y2="${profH - profBottom + 8}" />
        <text x="${ex(c.entryDistanceM)}" y="${profTop - 14}" text-anchor="middle">T${c.index}</text>
      </g>`,
  )
  .join("\n      ");

const profileTicks = [0, 200, 400, 600, 800, 1000, 1200]
  .filter((d) => d <= track.lapDistanceM)
  .map(
    (d) =>
      `<text class="prof-tick" x="${ex(d)}" y="${profH - 12}" text-anchor="middle">${d}</text>`,
  )
  .join("\n      ");

// --- tables ----------------------------------------------------------------

const elementRows = track.segments
  .map((s, i) => {
    const el = AUTHORED.elements[i];
    const authoredText =
      el.kind === "straight"
        ? `straight ${el.m} m`
        : `corner r ${el.r} m, ${el.turnDeg > 0 ? "right" : "left"} ${Math.abs(el.turnDeg)}°`;
    return `<tr${s.cornerIndex !== null ? ' class="is-corner"' : ""}>
        <td class="num">${String(i + 1).padStart(2, "0")}</td>
        <td>${authoredText}</td>
        <td class="num">${s.startDistanceM.toFixed(1)}</td>
        <td class="num">${s.distanceM.toFixed(1)}</td>
        <td class="num grade" style="color:${gradeColor(s.gradePct)}">${s.gradePct === 0 ? "—" : `${s.gradePct > 0 ? "+" : ""}${s.gradePct}%`}</td>
      </tr>`;
  })
  .join("\n      ");

const cornerRows = track.corners
  .map(
    (c) => `<tr>
        <td class="corner-id">T${c.index}</td>
        <td class="num">${c.entryDistanceM.toFixed(1)}</td>
        <td class="num">${c.exitDistanceM.toFixed(1)}</td>
        <td class="num">${c.radiusM}</td>
        <td class="num">${c.turnDeg > 0 ? "R" : "L"} ${Math.abs(c.turnDeg)}°</td>
        <td class="num">${c.arcLengthM.toFixed(1)}</td>
        <td class="num speed">${corneringSpeedKph(c.radiusM).toFixed(0)}</td>
      </tr>`,
  )
  .join("\n      ");

const stat = (label, value, note) =>
  `<div class="stat"><span class="stat-label">${label}</span><span class="stat-value">${value}</span>${note ? `<span class="stat-note">${note}</span>` : ""}</div>`;

const html = `<title>The Block — crit lap prototype</title>
<style>
  :root {
    --bg: #e7eaee;
    --sheet: #f6f7f9;
    --ink: #161a1f;
    --muted: #59636f;
    --faint: #8b95a1;
    --rule: #c6ccd4;
    --hair: #d7dce2;
    --climb: #cc4520;
    --descent: #24737f;
    --flat: #79838f;
    --corner: #4f4fc4;
    --ok: #2e7d52;
    --bad: #b3341f;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #101319;
      --sheet: #171b22;
      --ink: #e4e9ef;
      --muted: #97a1ad;
      --faint: #6b7684;
      --rule: #2b323b;
      --hair: #232931;
      --climb: #ef6a3f;
      --descent: #46a8b6;
      --flat: #6d7885;
      --corner: #8f8ff0;
      --ok: #4cbb83;
      --bad: #ef6a55;
    }
  }
  :root[data-theme="light"] {
    --bg: #e7eaee; --sheet: #f6f7f9; --ink: #161a1f; --muted: #59636f;
    --faint: #8b95a1; --rule: #c6ccd4; --hair: #d7dce2; --climb: #cc4520;
    --descent: #24737f; --flat: #79838f; --corner: #4f4fc4; --ok: #2e7d52; --bad: #b3341f;
  }
  :root[data-theme="dark"] {
    --bg: #101319; --sheet: #171b22; --ink: #e4e9ef; --muted: #97a1ad;
    --faint: #6b7684; --rule: #2b323b; --hair: #232931; --climb: #ef6a3f;
    --descent: #46a8b6; --flat: #6d7885; --corner: #8f8ff0; --ok: #4cbb83; --bad: #ef6a55;
  }

  body {
    background: var(--bg);
    color: var(--ink);
    font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, sans-serif;
    padding: clamp(16px, 4vw, 48px) clamp(12px, 4vw, 40px) 80px;
  }
  .sheet {
    max-width: 1120px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 28px;
  }

  /* Title block, as on a drawing sheet. */
  .titleblock {
    border: 1px solid var(--rule);
    background: var(--sheet);
    display: grid;
    grid-template-columns: minmax(280px, 1.6fr) minmax(240px, 1fr);
  }
  .titleblock > div { padding: 20px 22px; }
  .titleblock > div + div { border-left: 1px solid var(--rule); }
  @media (max-width: 720px) {
    .titleblock { grid-template-columns: 1fr; }
    .titleblock > div + div { border-left: 0; border-top: 1px solid var(--rule); }
  }
  .eyebrow {
    font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--faint);
  }
  h1 {
    font: 600 clamp(30px, 5vw, 44px)/1.05 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: -0.02em;
    text-wrap: balance;
    margin: 10px 0 6px;
  }
  .subtitle { color: var(--muted); max-width: 46ch; }
  .stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px 20px; }
  .stat { display: flex; flex-direction: column; gap: 2px; }
  .stat-label {
    font: 500 10px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: 0.14em; text-transform: uppercase; color: var(--faint);
  }
  .stat-value {
    font: 600 21px/1.2 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-variant-numeric: tabular-nums;
  }
  .stat-note { font-size: 12px; color: var(--muted); }

  .verdict {
    display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap;
    border: 1px solid var(--rule); background: var(--sheet); padding: 14px 20px;
    font: 500 13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  .verdict b { color: var(--ok); letter-spacing: 0.1em; text-transform: uppercase; font-size: 11px; }
  .verdict.fail b { color: var(--bad); }
  .verdict span { color: var(--muted); font-variant-numeric: tabular-nums; }

  section { border: 1px solid var(--rule); background: var(--sheet); }
  .section-head {
    display: flex; align-items: baseline; justify-content: space-between;
    gap: 16px; flex-wrap: wrap;
    padding: 13px 20px; border-bottom: 1px solid var(--rule);
  }
  .section-head h2 {
    font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: 0.16em; text-transform: uppercase;
  }
  .section-head p { font-size: 12.5px; color: var(--muted); }
  .section-body { padding: 20px; overflow-x: auto; }

  .key { display: flex; gap: 18px; flex-wrap: wrap; align-items: center; }
  .key span {
    font: 500 10.5px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted);
    display: inline-flex; align-items: center; gap: 7px;
  }
  .key i { width: 15px; height: 4px; display: inline-block; }

  svg { display: block; width: 100%; height: auto; max-width: 100%; }
  .callout line { stroke: var(--faint); stroke-width: 1; stroke-dasharray: 2 3; }
  .callout-name {
    font: 600 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    fill: var(--ink);
  }
  .callout-value {
    font: 500 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    fill: var(--muted); font-variant-numeric: tabular-nums;
  }
  .startline line { stroke: var(--ink); stroke-width: 2.5; }
  .startline text {
    font: 600 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: 0.14em; fill: var(--ink);
  }
  .scale line { stroke: var(--faint); stroke-width: 1; }
  .scale text {
    font: 500 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: 0.1em; fill: var(--faint);
  }
  .prof-corner line { stroke: var(--hair); stroke-width: 1; }
  .prof-corner text {
    font: 600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    fill: var(--faint);
  }
  .prof-tick {
    font: 500 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    fill: var(--faint); font-variant-numeric: tabular-nums;
  }
  .prof-fill { fill: var(--ink); opacity: 0.05; }
  .prof-base { stroke: var(--hair); stroke-width: 1; }

  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th {
    font: 500 10px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint);
    text-align: left; padding: 0 12px 9px 0; white-space: nowrap;
  }
  td {
    padding: 8px 12px 8px 0; border-top: 1px solid var(--hair);
    font-size: 13.5px; white-space: nowrap;
  }
  td.num, th.num { text-align: right; padding-right: 18px; }
  th.num { text-align: right; }
  tr.is-corner td { color: var(--corner); }
  .corner-id {
    font: 600 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    color: var(--corner);
  }
  td.grade { font-weight: 600; }
  td.speed { font-weight: 600; }

  .notes { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 22px; }
  .note h3 {
    font: 500 10.5px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: 0.14em; text-transform: uppercase; color: var(--faint);
    margin-bottom: 8px;
  }
  .note p { font-size: 13.5px; color: var(--muted); max-width: 60ch; }
  .note p + p { margin-top: 9px; }
  .note b { color: var(--ink); font-weight: 600; }
  code {
    font: 500 12.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    color: var(--ink);
  }
  footer {
    font: 500 10.5px/1.7 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    letter-spacing: 0.08em; text-transform: uppercase; color: var(--faint);
    text-align: center;
  }
</style>

<div class="sheet">
  <div class="titleblock">
    <div>
      <p class="eyebrow">Racing mode · issue #9 · prototype</p>
      <h1>${track.name}</h1>
      <p class="subtitle">${track.description}</p>
    </div>
    <div class="stats">
      ${stat("Lap", `${(track.lapDistanceM / 1000).toFixed(3)} km`, `${track.lapDistanceM.toFixed(1)} m`)}
      ${stat("Race", `${(6 * track.lapDistanceM / 1000).toFixed(2)} km`, "6 laps")}
      ${stat("Corners", String(track.corners.length), `r ${Math.min(...track.corners.map((c) => c.radiusM))}–${Math.max(...track.corners.map((c) => c.radiusM))} m`)}
      ${stat("Climbing", `${climbM.toFixed(1)} m`, "per lap")}
    </div>
  </div>

  <div class="verdict${validation.ok ? "" : " fail"}">
    <b>${validation.ok ? "Closes" : "Does not close"}</b>
    <span>polyline ${geometry.closureErrorM.toFixed(3)} m from the line · turns sum ${geometry.turnSumDeg}° · net rise ${netRiseM.toFixed(3)} m</span>
    ${validation.errors.map((e) => `<span>${e}</span>`).join("")}
  </div>

  <section>
    <div class="section-head">
      <h2>Plan — derived polyline</h2>
      <div class="key">
        <span><i style="background:var(--climb)"></i>Climb</span>
        <span><i style="background:var(--descent)"></i>Descent</span>
        <span><i style="background:var(--flat)"></i>Flat</span>
        <span><i style="background:var(--corner)"></i>Corner</span>
      </div>
    </div>
    <div class="section-body">
      <svg viewBox="0 0 ${planW.toFixed(0)} ${planH.toFixed(0)}" role="img" aria-label="Plan view of the derived circuit">
      ${planRuns}
      ${cornerLabels}
      ${startMarker}
      ${scaleBar}
      </svg>
    </div>
  </section>

  <section>
    <div class="section-head">
      <h2>Profile — derived from the same elements</h2>
      <p>Elevation against distance from the line, metres</p>
    </div>
    <div class="section-body">
      <svg viewBox="0 0 ${profW} ${profH}" role="img" aria-label="Elevation profile of one lap">
      <path class="prof-fill" d="${profileArea}" />
      <line class="prof-base" x1="${ex(0)}" y1="${ey(elevMin)}" x2="${ex(track.lapDistanceM)}" y2="${ey(elevMin)}" />
      ${profileCorners}
      ${profileRuns}
      ${profileTicks}
      </svg>
    </div>
  </section>

  <section>
    <div class="section-head">
      <h2>Corner table — what the braking model reads</h2>
      <p>Speed column is a placeholder µg ceiling at µ ${PLACEHOLDER_MU}, not the model</p>
    </div>
    <div class="section-body">
      <table>
        <thead><tr>
          <th>Corner</th><th class="num">Entry m</th><th class="num">Exit m</th>
          <th class="num">Radius m</th><th class="num">Turn</th><th class="num">Arc m</th>
          <th class="num">≈ km/h</th>
        </tr></thead>
        <tbody>
      ${cornerRows}
        </tbody>
      </table>
    </div>
  </section>

  <section>
    <div class="section-head">
      <h2>Elements — authored in, distances out</h2>
      <p>${AUTHORED.elements.length} elements, wrapping ${AUTHORED.elements.length} → 1 across the line</p>
    </div>
    <div class="section-body">
      <table>
        <thead><tr>
          <th>#</th><th>Authored</th><th class="num">Start m</th>
          <th class="num">Length m</th><th class="num">Grade</th>
        </tr></thead>
        <tbody>
      ${elementRows}
        </tbody>
      </table>
    </div>
  </section>

  <section>
    <div class="section-head"><h2>What this sheet is asking you</h2></div>
    <div class="section-body notes">
      <div class="note">
        <h3>The shape</h3>
        <p>Cross the line, fall away at <b>−5%</b> for 150 m straight into <b>T1</b>, the tightest corner on the lap. Braking downhill into an 8 m radius is the hardest thing here and it happens ten seconds after the finish.</p>
        <p>Then 286 m of flat back straight, <b>T2</b>, a gentle drop through <b>T3</b> — 40 m radius, quick enough that nobody brakes for it — and the far side goes up: 150 m at <b>+8%</b> with 30 m of crest to scrub speed before <b>T4</b>, then 135 m to the line.</p>
      </div>
      <div class="note">
        <h3>Radius as the primitive</h3>
        <p>At a µg ceiling the corners fan out with no severity dial anywhere in the data: <b>T1 27, T4 33, T2 40, T3 60 km/h</b>. Two hard brakes, one that bites only when the pack is moving, one that is free at any speed a crit reaches.</p>
        <p>T2 sits on the threshold deliberately — around 18 m radius a corner stops braking a rider doing 40 km/h and starts merely being a corner. That is the number issue #10 has to either confirm or move.</p>
      </div>
      <div class="note">
        <h3>Where it does not close</h3>
        <p>Position and turn angle close exactly, by construction: opposite sides balance once each corner's radius is counted on both of its headings. Elevation closes too, so lap 2 starts where lap 1 did.</p>
        <p>It closes because it was <b>authored</b> to. Nothing here auto-corrected anything — the straights are the lengths the rider actually rides.</p>
      </div>
      <div class="note">
        <h3>Still open</h3>
        <p>Corner grades are all <code>0%</code>, so T1 sits at a hard −5% → 0% step and T4 at +8% → 0%. Real steps, felt through the trainer. Leave them, or ramp them?</p>
        <p>Braking room into T4 is <b>30 m</b> of flat crest. That may be too little once #10 sets the deceleration a rider can actually make.</p>
      </div>
    </div>
  </section>

  <footer>Throwaway prototype · branch prototype/crit-lap · wattsUp issue #9</footer>
</div>
`;

process.stdout.write(html);
