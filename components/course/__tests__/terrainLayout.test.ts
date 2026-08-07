import {
  GRADE_COMPACT_FONT_SIZE,
  GRADE_EXPANDED_FONT_SIZE,
  TERRAIN_COMPACT_HEIGHT,
  TERRAIN_COMPACT_WIDTH,
  isTerrainExpanded,
  terrainLayout,
} from "@/components/course/terrainLayout";

describe("isTerrainExpanded", () => {
  it("expands the map views", () => {
    expect(isTerrainExpanded("route")).toBe(true);
    expect(isTerrainExpanded("follow")).toBe(true);
  });

  it("leaves the elevation profile compact", () => {
    expect(isTerrainExpanded("profile")).toBe(false);
  });
});

describe("terrainLayout", () => {
  it("keeps the compact view at the size the HUD has always drawn", () => {
    const layout = terrainLayout(false, 800, 340);

    expect(layout.width).toBe(TERRAIN_COMPACT_WIDTH);
    expect(layout.height).toBe(TERRAIN_COMPACT_HEIGHT);
    expect(layout.gradeFontSize).toBe(GRADE_COMPACT_FONT_SIZE);
    expect(layout.lookaheadVisible).toBe(true);
  });

  it("gives the expanded view a third of the screen height and the full width", () => {
    const layout = terrainLayout(true, 800, 340);

    expect(layout.width).toBe(340);
    expect(layout.height).toBe(280);
  });

  it("shrinks the grade and drops the lookahead when expanded", () => {
    const layout = terrainLayout(true, 800, 340);

    expect(layout.gradeFontSize).toBe(GRADE_EXPANDED_FONT_SIZE);
    expect(layout.lookaheadVisible).toBe(false);
  });

  it("never draws wider than the space it was given", () => {
    const layout = terrainLayout(false, 800, 260);

    expect(layout.width).toBe(260);
  });
});
