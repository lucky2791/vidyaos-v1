/** Pure rules of phone check-in. */
export interface Point { lat: number; lng: number }

/** Metres between two points on the earth (haversine). */
export function distanceM(a: Point, b: Point) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** A reading vaguer than this cannot say whether someone is at school. */
export const MAX_ACCURACY_M = 100;

/** Why this reading cannot be used, or null. Phones are some metres out, so part of that doubt is allowed. */
export function placeProblem(school: Point, radiusM: number, reading: Point & { accuracy: number; mocked: boolean }): string | null {
  if (reading.mocked) return 'A fake location app is on. Switch it off and try again.';
  if (reading.accuracy > MAX_ACCURACY_M) return 'Your location is not clear enough yet. Step into the open and try again.';
  const away = distanceM(school, reading);
  if (away > radiusM + Math.min(reading.accuracy, 50)) return `You are ${away >= 1000 ? `${(away / 1000).toFixed(1)} km` : `${away} m`} from school. Check in within ${radiusM} m.`;
  return null;
}
