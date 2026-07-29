/** Gradient bands for the course profile, keyed to the HUD palette. */
export const GRADE_COLORS = {
  descent: '#4FA3E3',
  flat: '#8B919C',
  gentle: '#F5C518',
  steep: '#FF9A3D',
  wall: '#FF6B3D',
} as const;

export function gradeColor(gradePct: number): string {
  if (gradePct < -0.5) return GRADE_COLORS.descent;
  if (gradePct < 1) return GRADE_COLORS.flat;
  if (gradePct < 4) return GRADE_COLORS.gentle;
  if (gradePct < 7) return GRADE_COLORS.steep;
  return GRADE_COLORS.wall;
}
