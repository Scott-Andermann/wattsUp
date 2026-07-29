import alpineClimb from "./alpine-climb.json";
import flatTimeTrial from "./flat-time-trial.json";
import rollingRoadRace from "./rolling-road-race.json";
import theCrit from "./the-crit.json";

import type { AuthoredCourse } from "@/courses/catalog";

export const AUTHORED_COURSES: AuthoredCourse[] = [
  rollingRoadRace,
  alpineClimb,
  theCrit,
  flatTimeTrial,
] as AuthoredCourse[];
