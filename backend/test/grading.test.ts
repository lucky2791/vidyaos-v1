import { describe, expect, it } from 'vitest';
import { groupProblem, rulesFor, type Grading } from '../src/modules/exams/grading.domain.js';

const school: Grading = {
  mode: 'cbse', passPercent: 33, bands: [{ grade: 'A', minPercent: 0 }],
  groups: [{ name: 'Primary', fromGrade: 1, toGrade: 5, mode: 'custom', passPercent: 40, bands: [{ grade: 'Good', minPercent: 0 }] }],
};

describe('class groups', () => {
  it('uses the group of the class, else the school rules', () => {
    expect(rulesFor(school, 3).passPercent).toBe(40);
    expect(rulesFor(school, 9).passPercent).toBe(33);
    expect(rulesFor({ mode: 'marks', passPercent: 35, bands: [] }, 3).passPercent).toBe(35);
  });

  it('refuses groups that share a class or are reversed', () => {
    const g = school.groups![0]!;
    expect(groupProblem([g])).toBeNull();
    expect(groupProblem([g, { ...g, name: 'Other', fromGrade: 5, toGrade: 8 }])).toContain('in common');
    expect(groupProblem([{ ...g, fromGrade: 6 }])).toContain('first class');
  });
});
