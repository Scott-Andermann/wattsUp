import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import React from "react";

const mockListUserCourses = jest.fn();

jest.mock("@/services/courses", () => ({
  listUserCourses: (...args: unknown[]) => mockListUserCourses(...args),
}));

import { useCourse, useCourseLibrary } from "@/hooks/useCourseLibrary";

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

const userCourse = {
  id: "abc",
  name: "Sunday Loop",
  description: "",
  archetype: "rolling" as const,
  source: "user" as const,
  segments: [{ id: "s0", name: "Flat 1", distanceM: 1000, gradePct: 0 }],
};

beforeEach(() => {
  mockListUserCourses.mockReset();
});

describe("useCourseLibrary", () => {
  it("lists catalog courses alongside the rider's own", async () => {
    mockListUserCourses.mockResolvedValue([userCourse]);

    const { result } = await renderHook(() => useCourseLibrary(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const names = result.current.courses.map((c) => c.name);
    expect(names).toContain("Alpine Climb");
    expect(names).toContain("Sunday Loop");
  });

  it("still shows the catalog when the rider's courses fail to load", async () => {
    mockListUserCourses.mockRejectedValue(new Error("offline"));

    const { result } = await renderHook(() => useCourseLibrary(), { wrapper });

    await waitFor(() =>
      expect(result.current.courses.length).toBeGreaterThan(0),
    );
    expect(result.current.courses.every((c) => c.source === "catalog")).toBe(
      true,
    );
  });
});

describe("useCourse", () => {
  it("finds a catalog course by id", async () => {
    mockListUserCourses.mockResolvedValue([]);

    const { result } = await renderHook(() => useCourse("course:the-crit"), {
      wrapper,
    });

    await waitFor(() => expect(result.current.course?.name).toBe("The Crit"));
  });

  it("finds an imported course by id", async () => {
    mockListUserCourses.mockResolvedValue([userCourse]);

    const { result } = await renderHook(() => useCourse("abc"), { wrapper });

    await waitFor(() => expect(result.current.course?.name).toBe("Sunday Loop"));
  });

  it("returns null for an id that is not in the library", async () => {
    mockListUserCourses.mockResolvedValue([]);

    const { result } = await renderHook(() => useCourse("nope"), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.course).toBeNull();
  });
});
