import { HudTile } from '@/components/ride/HudTile';

/** A headline figure in the ride HUD: total time, average power, matches. */
export function Tile({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return <HudTile label={label} value={value} sub={sub} />;
}
