import antelope from "./antelope.json";
import ironGate from "./iron-gate.json";
import longMeadow from "./long-meadow.json";
import matchBook from "./match-book.json";
import rollingCountry from "./rolling-country.json";
import skyLadder from "./sky-ladder.json";

import type { AuthoredWorkout } from "@/workouts/catalog";

export const AUTHORED_WORKOUTS: AuthoredWorkout[] = [
  longMeadow,
  rollingCountry,
  antelope,
  ironGate,
  skyLadder,
  matchBook,
] as AuthoredWorkout[];
