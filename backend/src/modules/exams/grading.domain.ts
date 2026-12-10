/** Pure grading rules. A band covers everything from its minPercent up to the next higher band. */
export interface Band { grade: string; minPercent: number }
export interface Rules { mode: 'cbse' | 'custom' | 'marks'; bands: Band[]; passPercent: number }
/** Classes whose grade lies in the range use these rules instead of the school's. */
export interface Group extends Rules { name: string; fromGrade: number; toGrade: number }
export interface Grading extends Rules { groups?: Group[] }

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

/** Why the class groups cannot be used, or null when they are fine. */
export function groupProblem(groups: Group[]): string | null {
  if (new Set(groups.map((g) => g.name.toLowerCase())).size !== groups.length) return 'Each class group needs its own name.';
  for (const [i, g] of groups.entries()) {
    if (g.fromGrade > g.toGrade) return `${g.name}: the first class must not come after the last.`;
    const other = groups.slice(i + 1).find((o) => o.fromGrade <= g.toGrade && g.fromGrade <= o.toGrade);
    if (other) return `${g.name} and ${other.name} have classes in common.`;
    const problem = g.mode === 'custom' ? bandProblem(g.bands) : null;
    if (problem) return `${g.name}: ${problem}`;
  }
  return null;
}

/** The rules for one class: its group's, or else the school's. */
export function rulesFor(g: Grading, classGrade: number): Rules {
  const own = g.groups?.find((x) => classGrade >= x.fromGrade && classGrade <= x.toGrade) ?? g;
  return { mode: own.mode, bands: own.bands, passPercent: own.passPercent };
}

/** Percentage with one decimal, or null when there is nothing to divide. */
export const percentOf = (marks: number, max: number) => (max > 0 ? Math.round((marks * 1000) / max) / 10 : null);

/** Grade and pass/fail for a percentage. The percentage is rounded to a whole number first. */
export function gradeFor(g: Rules, percent: number) {
  const p = Math.round(percent);
  const band = g.mode === 'marks' ? undefined : [...g.bands].sort((a, b) => b.minPercent - a.minPercent).find((b) => p >= b.minPercent);
  return { grade: band?.grade ?? null, passed: p >= g.passPercent };
}
