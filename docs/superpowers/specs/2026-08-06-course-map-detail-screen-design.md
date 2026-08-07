# wattsUp — Course Map on the Detail Screen (Design)

**Date:** 2026-08-06
**Status:** Approved
**Scope:** Show an imported course's route on `app/course/[id].tsx`, above the elevation
profile, with its key stretches painted on the line.

## Problem

`app/course/[id].tsx` is the screen that asks the rider to commit to a course. It shows the
name, the distance and climbing totals, an elevation profile, and a ranked list of key
stretches. Every one of those describes how *hard* the course is. None of them describes where
it goes.

For an imported GPX that is a gap the data can already close. The course carries the real-world
line it was flown from, and `CourseMap` renders it without a rider when `distanceM` is omitted.
The 2026-08-06 route-map design listed the detail screen as a non-goal and said so explicitly:

> `CourseMap` renders without a marker if `distanceM` is omitted, so a route preview on
> `app/course/[id].tsx` is nearly free — but it is a separate change.

This is that change.

## Goals

- An imported course shows its route on the detail screen, before the rider starts it.
- The key stretches listed on the screen are painted onto the road they occupy, so the ranked
  climb in the list has a place rather than only a name and a gradient.

## Non-goals

- **No basemap.** Same reasoning as the route-map design: the map stays a dependency-free SVG
  trace.
- **No map for catalog courses.** They have no coordinates. The profile chart stands alone, as
  it does today. No placeholder, no empty frame.
- **Not interactive.** No tap to expand, no fullscreen, no follow window, no toggling between
  profile and route. The in-ride HUD cycles views because a ride has one fixed frame; a
  scrolling detail screen has no such pressure and can show both.
- **No tappable stretch rows.** Highlighting one stretch at a time from the list is a different
  feature, and the whole-route paint already connects the swatches to the road.
- **No chart labels.** The screen labels only "Key stretches" today. Labelling the two charts is
  adjacent scope and stays out.
- **No new map for the ride-detail or summary screens.** Still out, still separate.

## Design

### Screen

`CourseMap` renders directly above the existing `CourseProfileChart`, guarded on the route:

```tsx
{course.route ? (
  <CourseMap
    route={course.route}
    stretches={stretchRows}
    width={320}
    height={160}
  />
) : null}
<CourseProfileChart segments={expandCourse(course)} width={320} height={120} />
```

Map above profile, because the route answers "where am I going" and the profile answers "how
hard is it" — the coarser question reads first.

`stretchRows` is the array the screen already builds on line 62 for the list below it. Passing
the same array to the map is what makes the two agree by construction: a stretch cannot be
painted and unlisted, or listed and unpainted, because there is only one array. The alternative
— calling `courseKeyStretches` a second time for the map — would let the two drift the moment
either filter changes.

The `lap === 0 || kind === "finale"` filter on that array is a lapped-course concern and is
inert here: `importGpx` never sets `laps`, so every route-bearing course is single-lap and the
filter keeps everything. If a lapped course ever gained a route, `CourseMap`'s existing clamp
(`Math.min(lastM, …)`, then skip when `endM <= startM`) already drops stretches that fall
outside the drawn line, so the screen degrades rather than breaks.

### Sizing

320 wide, matching the profile chart, so the two stack flush. 160 tall rather than the HUD's 90:
a route is two-dimensional and `courseMapProjection` fits it preserving aspect ratio, so a squat
frame wastes most of its width on a compact loop.

### Component

`CourseMap`'s highlight selection currently narrows to the rider's current stretch and the one
ahead. That selection becomes conditional on whether a rider was given at all:

| `distanceM` | Painted |
|---|---|
| given | current + next (in-ride, unchanged) |
| absent | every stretch passed in |

No new prop. The lookahead is *about* a rider — with no rider on the line there is nothing for
"current" and "next" to denote, so `distanceM === undefined` is the honest signal. A `paintAll`
flag would be a second way to say the same thing and would let a caller ask for a lookahead
with no rider to look ahead from.

In-ride behaviour is unchanged: `app/courseRide.tsx` always passes `distanceM`, so it takes the
same branch it takes today.

## Testing

Test-first, per the project's TDD rule.

| Test | Asserts |
|---|---|
| `components/course/__tests__/CourseMap.test.tsx` | With `distanceM` omitted, every stretch passed in is painted; with it given, current and next remain the only two |
| `app/course/__tests__/course-detail.test.tsx` | A route-bearing course renders the map; a catalog course does not; the map's stretches are the same rows the list renders |

## Vocabulary

None. `route`, `course` and `key stretch` are already in the glossary and are used here as
defined.

## Rejected alternatives

**Tap to toggle profile ↔ route**, mirroring the in-ride HUD cycle. Consistent with the ride
screen, and it costs no vertical space. Rejected because the constraint that produced the cycle
does not exist here — the HUD has one frame and a rider who cannot scroll. On a scrolling page a
toggle hides half the information behind a tap for no gain.

**Map replacing the profile** on imported courses. Compact, but it trades the question the
screen answers best for the one it does not answer yet. Both are wanted.

**Plain, unpainted line.** No component change at all, with the list below carrying the colours.
Rejected because tying the ranked stretches to places on the road is most of the reason to put a
map on this screen — the profile chart already shows where the climbing is in the abstract.

**Tappable stretch rows** highlighting one stretch at a time. Real interaction design for a
preview screen, and the all-stretches paint already makes the connection.
