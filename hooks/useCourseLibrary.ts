import { useQuery } from "@tanstack/react-query";

import { findCourse, loadCourseCatalog } from "@/courses/catalog";
import { listUserCourses } from "@/services/courses";
import type { Course } from "@/utilities/types";

/** Invalidated whenever a course is imported or deleted. */
export const USER_COURSES_QUERY_KEY = ["userCourses"];

/**
 * Every course the rider can ride, catalog and imported together.
 *
 * The rider's own courses failing — offline, signed out mid-session — leaves
 * the catalog standing rather than blanking the library, the same posture
 * `loadAuthoredCourses` takes toward a malformed seed course.
 */
export function useCourseLibrary(): { courses: Course[]; isLoading: boolean } {
  const catalog = useQuery({
    queryKey: ["courseCatalog"],
    queryFn: loadCourseCatalog,
    staleTime: Infinity,
  });

  const mine = useQuery({
    queryKey: USER_COURSES_QUERY_KEY,
    queryFn: listUserCourses,
    retry: false,
  });

  return {
    courses: [...(catalog.data ?? []), ...(mine.data ?? [])],
    isLoading: catalog.isLoading || mine.isLoading,
  };
}

export function useCourse(id: string): {
  course: Course | null;
  isLoading: boolean;
} {
  const { courses, isLoading } = useCourseLibrary();

  return { course: findCourse(courses, id), isLoading };
}
