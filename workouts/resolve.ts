import { getUserWorkout } from "@/services/workouts";
import type { Workout } from "@/utilities/types";
import { CATALOG_ID_PREFIX, loadCatalog } from "@/workouts/catalog";

export const isCatalogId = (id: string): boolean => id.startsWith(CATALOG_ID_PREFIX);

/**
 * Route a workout id to the bundled catalog or to Firestore.
 *
 * The catalog is searched by exact id first — a generated workout (e.g. the
 * FTP ramp) has an id that is deliberately not `catalog:`-prefixed, so
 * prefix-matching alone would send it to Firestore. Any catalog id resolves
 * from the catalog whatever it looks like, and a `catalog:`-prefixed id that
 * is missing still returns `null` rather than querying Firestore for it.
 */
export async function resolveWorkout(id: string): Promise<Workout | null> {
  const catalog = await loadCatalog();
  const found = catalog.find((workout) => workout.id === id);
  if (found) return found;

  return isCatalogId(id) ? null : getUserWorkout(id);
}
