import React, { useMemo } from "react";
import Svg, { Circle, G, Line, Path, Text as SvgText } from "react-native-svg";

import { HUD, HUD_MONO } from "@/constants/hud";
import { gradeColor } from "@/constants/gradeColors";
import {
  pointAtDistance,
  projectPoint,
  type TrackGeometry,
  type TrackRun,
  type TrackViewport,
} from "@/tracks/geometry";

/** The road body under the coloured line, so grade reads as a stripe on a
 *  road rather than as the road itself. */
const ROAD_WIDTH = 14;
const LINE_WIDTH = 6;
/** How far outside the lap a corner label sits. */
const LABEL_OFFSET = 20;
const TICK_LENGTH = 9;

function runPath(run: TrackRun, viewport: TrackViewport): string {
  return run.points
    .map((p, i) => {
      const s = projectPoint(p, viewport);
      return `${i === 0 ? "M" : "L"}${s.x.toFixed(2)} ${s.y.toFixed(2)}`;
    })
    .join(" ");
}

/**
 * The lap, whole and fixed in view.
 *
 * Grade is the stroke colour, because a plan view otherwise hides the one
 * thing the rider is feeling. Corners are marked rather than coloured — a
 * second colour language would compete with grade on a lap whose hardest
 * corner sits on a gradient.
 */
export function RaceMap({
  geometry,
  viewport,
  width,
  height,
  children,
}: {
  geometry: TrackGeometry;
  viewport: TrackViewport;
  width: number;
  height: number;
  children?: React.ReactNode;
}) {
  const paths = useMemo(
    () => geometry.runs.map((run) => ({ run, d: runPath(run, viewport) })),
    [geometry, viewport],
  );

  // Corner marks are pushed away from the lap's centre, which is close enough
  // to "outward" on a convex four-corner block and needs no arc metadata.
  const centre = useMemo(() => {
    const { minX, maxX, minY, maxY } = geometry.bounds;
    return projectPoint({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, viewport);
  }, [geometry, viewport]);

  const corners = useMemo(() => {
    let index = 0;
    return geometry.runs
      .filter((run) => run.kind === "corner")
      .map((run) => {
        index += 1;
        const at = projectPoint(
          pointAtDistance(geometry, run.startDistanceM + run.lengthM / 2),
          viewport,
        );
        const dx = at.x - centre.x;
        const dy = at.y - centre.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = dx / len;
        const ny = dy / len;
        return {
          label: `T${index}`,
          at,
          tick: { x: at.x + nx * TICK_LENGTH, y: at.y + ny * TICK_LENGTH },
          labelAt: { x: at.x + nx * LABEL_OFFSET, y: at.y + ny * LABEL_OFFSET },
        };
      });
  }, [geometry, viewport, centre]);

  const startLine = useMemo(() => {
    const a = projectPoint(pointAtDistance(geometry, 0), viewport);
    const b = projectPoint(pointAtDistance(geometry, 6), viewport);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // Perpendicular to the road, half to each side.
    const px = (-dy / len) * (ROAD_WIDTH / 2 + 4);
    const py = (dx / len) * (ROAD_WIDTH / 2 + 4);
    return { x1: a.x - px, y1: a.y - py, x2: a.x + px, y2: a.y + py, at: a };
  }, [geometry, viewport]);

  return (
    <Svg width={width} height={height}>
      <G>
        {paths.map(({ run, d }) => (
          <Path
            key={`road-${run.elementIndex}`}
            d={d}
            stroke={HUD.sunken}
            strokeWidth={ROAD_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
        {paths.map(({ run, d }) => (
          <Path
            key={`grade-${run.elementIndex}`}
            d={d}
            stroke={gradeColor(run.gradePct)}
            strokeWidth={LINE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
      </G>

      {corners.map((corner) => (
        <G key={corner.label}>
          <Line
            x1={corner.at.x}
            y1={corner.at.y}
            x2={corner.tick.x}
            y2={corner.tick.y}
            stroke={HUD.muted}
            strokeWidth={1.5}
          />
          <SvgText
            x={corner.labelAt.x}
            y={corner.labelAt.y + 3}
            fill={HUD.muted}
            fontFamily={HUD_MONO}
            fontSize={9}
            textAnchor="middle"
          >
            {corner.label}
          </SvgText>
        </G>
      ))}

      <G>
        <Line
          x1={startLine.x1}
          y1={startLine.y1}
          x2={startLine.x2}
          y2={startLine.y2}
          stroke={HUD.text}
          strokeWidth={3}
        />
        <Circle cx={startLine.at.x} cy={startLine.at.y} r={2} fill={HUD.text} />
      </G>

      {children}
    </Svg>
  );
}
