/** Pure grading rules. A band covers everything from its minPercent up to the next higher band. */
export interface Band { grade: string; minPercent: number }
export interface Grading { mode: 'cbse' | 'custom' | 'marks'; bands: Band[]; passPercent: number }

export const CBSE_GRADING: Grading = {
  mode: 'cbse',
  passPercent: 33,
  bands: [
    { grade: 'A1', minPercent: 91 }, { grade: 'A2', minPercent: 81 }, { grade: 'B1', minPercent: 71 }, { grade: 'B2', minPercent: 61 },
    { grade: 'C1', minPercent: 51 }, { grade: 'C2', minPercent: 41 }, { grade: 'D', minPercent: 33 }, { grade: 'E', minPercent: 0 },
  ],
};

/** Why a custom table cannot be used, or null when it is fine. */
export function bandProblem(bands: Band[]): string | null {
  if (!bands.length) return 'Add at least one grade.';
  if (new Set(bands.map((b) => b.grade.toLowerCase())).size !== bands.length) return 'Each grade name can be used only once.';
  if (new Set(bands.map((b) => b.minPercent)).size !== bands.length) return 'Two grades cannot start at the same percentage.';
  if (!bands.some((b) => b.minPercent === 0)) return 'The lowest grade must start at 0%.';
  return null;
}

/** Percentage with one decimal, or null when there is nothing to divide. */
export const percentOf = (marks: number, max: number) => (max > 0 ? Math.round((marks * 1000) / max) / 10 : null);

/** Grade and pass/fail for a percentage. The percentage is rounded to a whole number first. */
export function gradeFor(g: Grading, percent: number) {
  const p = Math.round(percent);
  const band = g.mode === 'marks' ? undefined : [...g.bands].sort((a, b) => b.minPercent - a.minPercent).find((b) => p >= b.minPercent);
  return { grade: band?.grade ?? null, passed: p >= g.passPercent };
}
