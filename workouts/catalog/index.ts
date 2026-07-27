import antelope from "./antelope.json";
import backroads from "./backroads.json";
import firecracker from "./firecracker.json";
import foothills from "./foothills.json";
import ironGate from "./iron-gate.json";
import longBridge from "./long-bridge.json";
import longMeadow from "./long-meadow.json";
import matchBook from "./match-book.json";
import rollingCountry from "./rolling-country.json";
import skyLadder from "./sky-ladder.json";
import steadyFreight from "./steady-freight.json";
import thinAir from "./thin-air.json";

import type { AuthoredWorkout } from "@/workouts/catalog";

export const AUTHORED_WORKOUTS: AuthoredWorkout[] = [
  longMeadow,
  backroads,
  rollingCountry,
  steadyFreight,
  antelope,
  foothills,
  ironGate,
  longBridge,
  skyLadder,
  thinAir,
  matchBook,
  firecracker,
] as AuthoredWorkout[];
