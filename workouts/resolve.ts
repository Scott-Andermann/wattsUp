import { getUserWorkout } from "@/services/workouts";
import { CATALOG_ID_PREFIX, loadCatalog } from "@/workouts/catalog";
import type { Workout } from "@/workouts/types";

export const isCatalogId = (id: string): boolean => id.startsWith(CATALOG_ID_PREFIX);

/** Route a workout id to the bundled catalog or to Firestore. */
export async function resolveWorkout(id: string): Promise<Workout | null> {
  if (isCatalogId(id)) {
    const catalog = await loadCatalog();
    return catalog.find((workout) => workout.id === id) ?? null;
  }

  return getUserWorkout(id);
}
