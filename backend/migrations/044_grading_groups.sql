-- 044 · Grading by class group, and a subject marked in parts (theory, internal, practical).

-- Classes that grade differently from the rest of the school: [{name, fromGrade, toGrade, mode, passPercent, bands}].
alter table grading_schemes add column groups jsonb not null default '[]';

-- The parts of a subject [{name, max}]; max_marks stays their sum.
alter table exam_papers add column parts jsonb;
-- Marks of a student in each part, in the same order; marks stays their sum.
alter table exam_marks add column parts jsonb;
