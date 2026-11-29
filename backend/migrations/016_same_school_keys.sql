-- 016 · The database itself refuses a reference from one school's row to another's.
--
-- Foreign key checks ignore row-level security, so each reference between school
-- tables gets a second key that includes school_id. The first key keeps doing the
-- deleting (cascade, set null); this one is checked when the transaction commits.
--
-- Left out: audit_log.user_id, where a platform administrator (who has no school)
-- is recorded as the actor in a school's log.
--
-- If rows already cross schools, this stops and names them; nothing is changed.
-- "npm run db:check-tenants" shows the same without migrating.

do $$
declare
  ref record;
  n bigint;
  found text := '';
begin
  for ref in select * from (values
    ('attendance', 'marked_by', 'users'),
    ('attendance', 'section_id', 'sections'),
    ('attendance', 'student_id', 'students'),
    ('bus_boardings', 'student_id', 'students'),
    ('bus_boardings', 'trip_id', 'bus_trips'),
    ('bus_riders', 'route_id', 'bus_routes'),
    ('bus_riders', 'stop_id', 'bus_stops'),
    ('bus_riders', 'student_id', 'students'),
    ('bus_routes', 'driver_id', 'users'),
    ('bus_stops', 'route_id', 'bus_routes'),
    ('bus_trips', 'driver_id', 'users'),
    ('bus_trips', 'route_id', 'bus_routes'),
    ('circular_reads', 'circular_id', 'circulars'),
    ('circular_reads', 'user_id', 'users'),
    ('circulars', 'created_by', 'users'),
    ('exam_marks', 'entered_by', 'users'),
    ('exam_marks', 'paper_id', 'exam_papers'),
    ('exam_marks', 'student_id', 'students'),
    ('exam_papers', 'class_id', 'classes'),
    ('exam_papers', 'exam_id', 'exams'),
    ('exams', 'academic_year_id', 'academic_years'),
    ('fee_structures', 'academic_year_id', 'academic_years'),
    ('fee_structures', 'class_id', 'classes'),
    ('fee_structures', 'fee_head_id', 'fee_heads'),
    ('guardians', 'student_id', 'students'),
    ('guardians', 'user_id', 'users'),
    ('homework', 'created_by', 'users'),
    ('homework', 'section_id', 'sections'),
    ('invoice_lines', 'fee_head_id', 'fee_heads'),
    ('invoice_lines', 'invoice_id', 'invoices'),
    ('invoices', 'student_id', 'students'),
    ('leave_requests', 'decided_by', 'users'),
    ('leave_requests', 'requested_by', 'users'),
    ('leave_requests', 'student_id', 'students'),
    ('message_reads', 'student_id', 'students'),
    ('message_reads', 'user_id', 'users'),
    ('messages', 'sender_id', 'users'),
    ('messages', 'student_id', 'students'),
    ('notifications', 'user_id', 'users'),
    ('payment_orders', 'created_by', 'users'),
    ('payment_orders', 'invoice_id', 'invoices'),
    ('payments', 'invoice_id', 'invoices'),
    ('payments', 'received_by', 'users'),
    ('payments', 'student_id', 'students'),
    ('pickup_passes', 'created_by', 'users'),
    ('pickup_passes', 'student_id', 'students'),
    ('pickup_passes', 'used_by', 'users'),
    ('push_subscriptions', 'user_id', 'users'),
    ('sections', 'class_id', 'classes'),
    ('sections', 'class_teacher_id', 'users'),
    ('settings', 'updated_by', 'users'),
    ('staff_attendance', 'marked_by', 'users'),
    ('staff_attendance', 'user_id', 'users'),
    ('staff_leaves', 'decided_by', 'users'),
    ('staff_leaves', 'user_id', 'users'),
    ('students', 'class_id', 'classes'),
    ('students', 'section_id', 'sections'),
    ('timetable_entries', 'period_id', 'timetable_periods'),
    ('timetable_entries', 'section_id', 'sections'),
    ('timetable_entries', 'teacher_id', 'users'),
    ('users', 'role_id', 'roles')
  ) as t(child, col, parent)
  loop
    execute format('select count(*) from %I c join %I p on p.id = c.%I where p.school_id is distinct from c.school_id and c.school_id is not null',
                   ref.child, ref.parent, ref.col) into n;
    if n > 0 then found := found || format(' %s.%s: %s row(s);', ref.child, ref.col, n); end if;
  end loop;
  if found <> '' then raise exception 'Rows point at another school:%  Correct them, then migrate again.', found; end if;
end $$;

alter table academic_years add constraint academic_years_school_id_key unique (school_id, id);
alter table bus_routes add constraint bus_routes_school_id_key unique (school_id, id);
alter table bus_stops add constraint bus_stops_school_id_key unique (school_id, id);
alter table bus_trips add constraint bus_trips_school_id_key unique (school_id, id);
alter table circulars add constraint circulars_school_id_key unique (school_id, id);
alter table classes add constraint classes_school_id_key unique (school_id, id);
alter table exam_papers add constraint exam_papers_school_id_key unique (school_id, id);
alter table exams add constraint exams_school_id_key unique (school_id, id);
alter table fee_heads add constraint fee_heads_school_id_key unique (school_id, id);
alter table invoices add constraint invoices_school_id_key unique (school_id, id);
alter table roles add constraint roles_school_id_key unique (school_id, id);
alter table sections add constraint sections_school_id_key unique (school_id, id);
alter table students add constraint students_school_id_key unique (school_id, id);
alter table timetable_periods add constraint timetable_periods_school_id_key unique (school_id, id);
alter table users add constraint users_school_id_key unique (school_id, id);

alter table attendance add constraint attendance_marked_by_same_school
  foreign key (school_id, marked_by) references users (school_id, id) deferrable initially deferred;
alter table attendance add constraint attendance_section_id_same_school
  foreign key (school_id, section_id) references sections (school_id, id) deferrable initially deferred;
alter table attendance add constraint attendance_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table bus_boardings add constraint bus_boardings_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table bus_boardings add constraint bus_boardings_trip_id_same_school
  foreign key (school_id, trip_id) references bus_trips (school_id, id) deferrable initially deferred;
alter table bus_riders add constraint bus_riders_route_id_same_school
  foreign key (school_id, route_id) references bus_routes (school_id, id) deferrable initially deferred;
alter table bus_riders add constraint bus_riders_stop_id_same_school
  foreign key (school_id, stop_id) references bus_stops (school_id, id) deferrable initially deferred;
alter table bus_riders add constraint bus_riders_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table bus_routes add constraint bus_routes_driver_id_same_school
  foreign key (school_id, driver_id) references users (school_id, id) deferrable initially deferred;
alter table bus_stops add constraint bus_stops_route_id_same_school
  foreign key (school_id, route_id) references bus_routes (school_id, id) deferrable initially deferred;
alter table bus_trips add constraint bus_trips_driver_id_same_school
  foreign key (school_id, driver_id) references users (school_id, id) deferrable initially deferred;
alter table bus_trips add constraint bus_trips_route_id_same_school
  foreign key (school_id, route_id) references bus_routes (school_id, id) deferrable initially deferred;
alter table circular_reads add constraint circular_reads_circular_id_same_school
  foreign key (school_id, circular_id) references circulars (school_id, id) deferrable initially deferred;
alter table circular_reads add constraint circular_reads_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table circulars add constraint circulars_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table exam_marks add constraint exam_marks_entered_by_same_school
  foreign key (school_id, entered_by) references users (school_id, id) deferrable initially deferred;
alter table exam_marks add constraint exam_marks_paper_id_same_school
  foreign key (school_id, paper_id) references exam_papers (school_id, id) deferrable initially deferred;
alter table exam_marks add constraint exam_marks_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table exam_papers add constraint exam_papers_class_id_same_school
  foreign key (school_id, class_id) references classes (school_id, id) deferrable initially deferred;
alter table exam_papers add constraint exam_papers_exam_id_same_school
  foreign key (school_id, exam_id) references exams (school_id, id) deferrable initially deferred;
alter table exams add constraint exams_academic_year_id_same_school
  foreign key (school_id, academic_year_id) references academic_years (school_id, id) deferrable initially deferred;
alter table fee_structures add constraint fee_structures_academic_year_id_same_school
  foreign key (school_id, academic_year_id) references academic_years (school_id, id) deferrable initially deferred;
alter table fee_structures add constraint fee_structures_class_id_same_school
  foreign key (school_id, class_id) references classes (school_id, id) deferrable initially deferred;
alter table fee_structures add constraint fee_structures_fee_head_id_same_school
  foreign key (school_id, fee_head_id) references fee_heads (school_id, id) deferrable initially deferred;
alter table guardians add constraint guardians_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table guardians add constraint guardians_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table homework add constraint homework_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table homework add constraint homework_section_id_same_school
  foreign key (school_id, section_id) references sections (school_id, id) deferrable initially deferred;
alter table invoice_lines add constraint invoice_lines_fee_head_id_same_school
  foreign key (school_id, fee_head_id) references fee_heads (school_id, id) deferrable initially deferred;
alter table invoice_lines add constraint invoice_lines_invoice_id_same_school
  foreign key (school_id, invoice_id) references invoices (school_id, id) deferrable initially deferred;
alter table invoices add constraint invoices_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table leave_requests add constraint leave_requests_decided_by_same_school
  foreign key (school_id, decided_by) references users (school_id, id) deferrable initially deferred;
alter table leave_requests add constraint leave_requests_requested_by_same_school
  foreign key (school_id, requested_by) references users (school_id, id) deferrable initially deferred;
alter table leave_requests add constraint leave_requests_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table message_reads add constraint message_reads_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table message_reads add constraint message_reads_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table messages add constraint messages_sender_id_same_school
  foreign key (school_id, sender_id) references users (school_id, id) deferrable initially deferred;
alter table messages add constraint messages_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table notifications add constraint notifications_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table payment_orders add constraint payment_orders_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table payment_orders add constraint payment_orders_invoice_id_same_school
  foreign key (school_id, invoice_id) references invoices (school_id, id) deferrable initially deferred;
alter table payments add constraint payments_invoice_id_same_school
  foreign key (school_id, invoice_id) references invoices (school_id, id) deferrable initially deferred;
alter table payments add constraint payments_received_by_same_school
  foreign key (school_id, received_by) references users (school_id, id) deferrable initially deferred;
alter table payments add constraint payments_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table pickup_passes add constraint pickup_passes_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table pickup_passes add constraint pickup_passes_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table pickup_passes add constraint pickup_passes_used_by_same_school
  foreign key (school_id, used_by) references users (school_id, id) deferrable initially deferred;
alter table push_subscriptions add constraint push_subscriptions_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table sections add constraint sections_class_id_same_school
  foreign key (school_id, class_id) references classes (school_id, id) deferrable initially deferred;
alter table sections add constraint sections_class_teacher_id_same_school
  foreign key (school_id, class_teacher_id) references users (school_id, id) deferrable initially deferred;
alter table settings add constraint settings_updated_by_same_school
  foreign key (school_id, updated_by) references users (school_id, id) deferrable initially deferred;
alter table staff_attendance add constraint staff_attendance_marked_by_same_school
  foreign key (school_id, marked_by) references users (school_id, id) deferrable initially deferred;
alter table staff_attendance add constraint staff_attendance_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table staff_leaves add constraint staff_leaves_decided_by_same_school
  foreign key (school_id, decided_by) references users (school_id, id) deferrable initially deferred;
alter table staff_leaves add constraint staff_leaves_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table students add constraint students_class_id_same_school
  foreign key (school_id, class_id) references classes (school_id, id) deferrable initially deferred;
alter table students add constraint students_section_id_same_school
  foreign key (school_id, section_id) references sections (school_id, id) deferrable initially deferred;
alter table timetable_entries add constraint timetable_entries_period_id_same_school
  foreign key (school_id, period_id) references timetable_periods (school_id, id) deferrable initially deferred;
alter table timetable_entries add constraint timetable_entries_section_id_same_school
  foreign key (school_id, section_id) references sections (school_id, id) deferrable initially deferred;
alter table timetable_entries add constraint timetable_entries_teacher_id_same_school
  foreign key (school_id, teacher_id) references users (school_id, id) deferrable initially deferred;
alter table users add constraint users_role_id_same_school
  foreign key (school_id, role_id) references roles (school_id, id) deferrable initially deferred;
