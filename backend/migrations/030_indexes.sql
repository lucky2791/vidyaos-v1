-- 030 · Indexes for foreign keys that are searched often.
create index if not exists payments_student_idx on payments (student_id);
create index if not exists payments_received_by_idx on payments (received_by);
create index if not exists users_role_idx on users (role_id);
create index if not exists timetable_entries_period_idx on timetable_entries (period_id);
create index if not exists exam_papers_class_idx on exam_papers (class_id);
create index if not exists invoice_lines_fee_head_idx on invoice_lines (fee_head_id);
create index if not exists circular_reads_user_idx on circular_reads (user_id);
