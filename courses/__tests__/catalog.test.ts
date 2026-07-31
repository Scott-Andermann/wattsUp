import {
  loadAuthoredCourses,
  loadCourseCatalog,
  MAX_AUTHORED_GRADE_PCT,
  MAX_IMPORTED_GRADE_PCT,
  normalizeAuthoredCourse,
  validateCourse,
} from "@/courses/catalog";
import { deriveCourseMetadata } from "@/courses/derive";
import type { AuthoredCourse } from "@/courses/types";

const authored: AuthoredCourse = {
  slug: "test-course",
  name: "Test Course",
  description: "A course",
  archetype: "rolling",
  segments: [
    { name: "Flat", m: 1000, pct: 0 },
    { name: "Up", m: 500, pct: 5 },
  ],
};

describe("normalizeAuthoredCourse", () => {
  it("prefixes the id and generates stable segment ids", () => {
    const course = normalizeAuthoredCourse(authored);

    expect(course.id).toBe("course:test-course");
    expect(course.segments.map((s) => s.id)).toEqual([
      "test-course-s0",
      "test-course-s1",
    ]);
  });

  it("carries distance and grade straight through", () => {
    const course = normalizeAuthoredCourse(authored);

    expect(course.segments[1]).toMatchObject({
      name: "Up",
      distanceM: 500,
      gradePct: 5,
    });
  });
});

describe("validateCourse", () => {
  it("accepts a well-formed course", () => {
    expect(validateCourse(normalizeAuthoredCourse(authored)).ok).toBe(true);
  });

  it("rejects a gradient over the authored cap", () => {
    const steep = normalizeAuthoredCourse({
      ...authored,
      segments: [{ name: "Wall", m: 200, pct: MAX_AUTHORED_GRADE_PCT + 1 }],
    });

    const { ok, errors } = validateCourse(steep);
    expect(ok).toBe(false);
    expect(errors.join(" ")).toContain("gradient");
  });

  it("rejects a zero-length segment", () => {
    const zero = normalizeAuthoredCourse({
      ...authored,
      segments: [{ name: "Nothing", m: 0, pct: 0 }],
    });

    expect(validateCourse(zero).ok).toBe(false);
  });

  it("rejects a course with no segments", () => {
    expect(validateCourse(normalizeAuthoredCourse({ ...authored, segments: [] })).ok).toBe(
      false,
    );
  });

  it("allows an imported course up to the 15% cap", () => {
    const imported = {
      ...normalizeAuthoredCourse(authored),
      source: "user" as const,
      segments: [
        { id: "s0", name: "Climb 1", distanceM: 1000, gradePct: 12 },
      ],
    };

    expect(validateCourse(imported).ok).toBe(true);
  });

  it("rejects an imported course over the 15% cap", () => {
    const imported = {
      ...normalizeAuthoredCourse(authored),
      source: "user" as const,
      segments: [
        { id: "s0", name: "Climb 1", distanceM: 1000, gradePct: 16 },
      ],
    };

    const { ok, errors } = validateCourse(imported);

    expect(ok).toBe(false);
    expect(errors[0]).toContain("15%");
  });

  it("still holds catalog courses to the 8% cap", () => {
    const steep = {
      ...normalizeAuthoredCourse(authored),
      segments: [{ id: "s0", name: "Up", distanceM: 1000, gradePct: 12 }],
    };

    expect(steep.source).toBe("catalog");
    expect(validateCourse(steep).ok).toBe(false);
  });
});

describe("loadAuthoredCourses", () => {
  it("drops an invalid course rather than blanking the library", () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});

    const loaded = loadAuthoredCourses([
      authored,
      { ...authored, slug: "bad", segments: [{ name: "Wall", m: 100, pct: 40 }] },
    ]);

    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe("course:test-course");
  });
});

describe("the shipped catalog", () => {
  it("loads every authored course", async () => {
    const catalog = await loadCourseCatalog();
    expect(catalog.length).toBe(4);
  });

  it("keeps every shipped gradient within the authored cap", async () => {
    for (const course of await loadCourseCatalog()) {
      expect(deriveCourseMetadata(course).maxGradePct).toBeLessThanOrEqual(
        MAX_AUTHORED_GRADE_PCT,
      );
    }
  });

  it("ships the crit as a repeated lap", async () => {
    const catalog = await loadCourseCatalog();
    const crit = catalog.find((c) => c.id === "course:the-crit");

    expect(crit?.laps).toBe(8);
    expect(deriveCourseMetadata(crit!).totalDistanceM).toBe(20000);
  });
});
