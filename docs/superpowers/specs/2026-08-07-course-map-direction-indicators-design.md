# Course Map Direction Indicators — Design

**Goal:** Paint small chevron arrows along the course map route so the rider
can see which way the route travels, on both the in-ride map and the preview
map.

**Non-goals:** Arrows that change appearance mid-ride. Interaction. A prop
to toggle or configure them. Turn-by-turn or corner-tightening indicators.

## Placement

Chevrons sit on the drawn route line at evenly-spaced pixel intervals.
Pixel spacing keeps the visual density consistent regardless of route
length or zoom level: a 5 km route and a 100 km route both get roughly the
same number of chevrons across the frame. The follow window recomputes
vertices per tick; chevrons recompute from the same vertices and move with
the window.

A single exported constant `CHEVRON_INTERVAL_PX = 50` lives in
`components/course/CourseMap.tsx`, pinned by a `describe("constants")` test
in the existing `CourseMap.test.tsx`.

Walk the drawn `vertices` array accumulating pixel distance. Place a
chevron at the first point past every `CHEVRON_INTERVAL_PX`. If the
remaining tail after the last full interval is at least half an interval
(25 px), place one more chevron at the very end — routes are not infinite,
and a missing trailing arrow on an odd-length route would read as a bug.

Empty routes, single-point routes, and routes whose total drawn length is
less than half an interval produce no chevrons.

## Shape

Each chevron is a small V-shaped `<Path>` — three points forming an
open-ended arrowhead. Defined in a local coordinate space with the forward
tip at the origin so it rotates cleanly around its own centre:

```
points: [(-3, 4), (0, 0), (-3, -4)]
```

That is: the tip at `(0, 0)`, the two trailing edges at `(-3, ±4)`. Total
span ~8 px, about twice the route line thickness — visible without
crowding the stretch highlights.

## Orientation

The chevron rotates to match the local tangent of the route at its
position. For a chevron sitting between vertices `v[i]` and `v[i+1]`, the
angle is `atan2(v[i+1].y - v[i].y, v[i+1].x - v[i].x)` in degrees. For
the last chevron (placed at the final vertex with no following segment),
reuse the angle of the previous segment.

Negative SVG y (north-up in the projection) means the angle comes out with
the expected sign — no coordinate gymnastics needed.

Rendered via SVG `transform`:

```jsx
<Path
  d="M -3 4 L 0 0 L -3 -4"
  transform={`translate(${x},${y}) rotate(${angle})`}
  stroke={HUD.muted}
  strokeWidth={2}
  fill="none"
  strokeLinecap="round"
  strokeLinejoin="round"
/>
```

## Rendering order

Chevrons render as a single `<G>` group at the testID `course-map-direction`,
between the grey base line and the stretch highlights, so the base line is
visible beneath them and the coloured stretch bands sit on top:

1. Grey base line (`<Path d={path}>`)
2. **Direction chevrons** (`<G testID="course-map-direction">`)
3. Stretch highlights
4. Finish flag
5. Rider dot
6. Yellow ridden line

Each individual chevron carries a `testID={`direction-chevron-${i}`}` so
tests can pin their count and appearance.

## Memo

A new `directionChevrons` memo inside `CourseMap` — `useMemo` depending on
`[vertices]` only. It walks the vertices, computes placement points and
angles, and returns `{ x: number; y: number; angle: number }[]`. The
render loop applies the `transform` above.

`distanceM` is not a dependency — chevrons move because the follow window
changes `visible`, which changes `vertices`. The memo fires on exactly the
same signal as the route line path.

## Exported geometry function

A companion to `courseMapGeometry` and `courseMapProjection`: a pure,
standalone `chevronPoints(vertices: Vertex[], intervalPx: number)` that
returns the same placement array. This lets tests verify placement and
count without mounting the component. It is exported alongside the other
geometry helpers.

## In-ride behaviour

Unchanged by construction. The chevron memo depends only on `vertices`,
which the pre-existing `visible` memo already feeds. No new props, no new
branches, no interaction with the `highlights` or `marker` memos. The
existing in-ride lookahead and follow-window tests continue to pass.

## Testing

Colocated in `components/course/__tests__/CourseMap.test.tsx`:

| Test | What it covers |
|---|---|
| `describe("constants")` — pin `CHEVRON_INTERVAL_PX = 50` | Regression if the interval is changed casually |
| `chevronPoints` — returns empty for fewer than 2 vertices | Edge case |
| `chevronPoints` — returns empty for a route shorter than half the interval | Edge case |
| `chevronPoints` — places chevrons at the expected count on a known straight route | Core placement |
| `chevronPoints` — angles point along the route, flipping for a U-turn | Orientation |
| `CourseMap` — draws direction chevrons on the map | Integration: `getByTestId("course-map-direction")` is present |
| `CourseMap` — draws no chevrons without a route | `queryByTestId("course-map-direction")` is null |
| `CourseMap` — each chevron has a testID | Count matches `chevronPoints` output |

## Files

| File | Change |
|---|---|
| `components/course/CourseMap.tsx` | Add `chevronPoints`, `CHEVRON_INTERVAL_PX` export, `directionChevrons` memo, JSX group |
| `components/course/__tests__/CourseMap.test.tsx` | Add constants pin, `chevronPoints` geometry tests, component integration tests |

No new files. No type changes.
