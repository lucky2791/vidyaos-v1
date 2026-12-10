import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Classes, sections, subjects, holidays and academic years, as the web app shows
/// them on a phone.

const _gap = SizedBox(height: 10);

String gradeLabel(int g) => g == -2 ? 'Nursery' : g == -1 ? 'LKG' : g == 0 ? 'UKG' : 'Class $g';

/// The school's subjects, also shown under Master entry. [d] holds `subjects` and `classes`.
List<Widget> subjectList(BuildContext context, Api api, Json d, Reload reload) {
  final subjects = rows(d['subjects']), classes = rows(d['classes']);
  final write = api.can('academics.write');
  final names = classOptions(classes);

  Future<void> form(Json? subject) async {
    final ok = await formSheet(
      context,
      title: subject == null ? 'Add subjects' : '${subject['name']}',
      fields: [
        if (subject == null) const F('names', 'Subjects (comma separated)', hint: 'English, Hindi, Mathematics'),
        F('classIds', 'Which classes study it', kind: Kind.multi, optional: true, initial: subject?['classIds'], options: names, hint: 'Choose none if every class does.'),
      ],
      send: (v) {
        final ids = v['classIds'] ?? const <String>[];
        if (subject != null) return api.put('/subjects/${subject['id']}', {'classIds': ids});
        final list = <String>{for (final s in '${v['names']}'.split(',')) if (s.trim().isNotEmpty) s.trim()};
        return api.post('/subjects', {'names': list.toList(), 'classIds': ids});
      },
    );
    if (ok) await reload();
  }

  return [
    if (write) ...[
      FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('Add subjects'), onPressed: () => form(null)),
      OutlinedButton(
        onPressed: () async {
          try {
            final r = await api.post('/subjects/collect') as Json;
            if (context.mounted) say(context, numberOf(r['added']) > 0 ? '${r['added']} subjects added' : 'All of them are already here');
          } on ApiException catch (e) {
            if (context.mounted) say(context, e.message);
          }
          await reload();
        },
        child: const Text('Take from timetable and exams'),
      ),
      _gap,
    ],
    if (subjects.isEmpty)
      const Empty('No subjects yet. Add them once, then choose them in the timetable, homework and exams.')
    else
      CardBox(
        title: 'Subjects',
        pad: false,
        child: RowList([
          for (final s in subjects)
            ListRow(
              onTap: write ? () => form(s) : null,
              trailing: write
                  ? IconButton(
                      tooltip: 'Remove ${s['name']}',
                      icon: const Icon(Icons.delete_outline),
                      onPressed: () async {
                        if (await confirmSheet(context, title: 'Remove ${s['name']}?', body: 'Timetable, homework and marks already entered keep the name.', action: 'Remove', run: () => api.delete('/subjects/${s['id']}'))) await reload();
                      },
                    )
                  : null,
              child: RowText('${s['name']}', lines: [
                (s['classIds'] as List? ?? const []).isEmpty ? 'All classes' : (s['classIds'] as List).map((id) => names['$id'] ?? '').where((x) => x.isNotEmpty).join(', '),
              ]),
            ),
        ]),
      ),
  ];
}

class ClassesScreen extends StatefulWidget {
  const ClassesScreen({super.key, required this.api, this.tab = 'classes'});
  final Api api;
  final String tab;
  @override
  State<ClassesScreen> createState() => _ClassesScreenState();
}

class _ClassesScreenState extends State<ClassesScreen> {
  late String _tab = widget.tab;
  Api get api => widget.api;
  bool get _write => api.can('academics.write');

  Future<Json> _load() async {
    switch (_tab) {
      case 'subjects':
        return {'subjects': await api.get('/subjects'), 'classes': await api.get('/classes')};
      case 'holidays':
        return {'items': await api.get('/holidays')};
      case 'years':
        return {'items': await api.get('/academic-years')};
      default:
        return {
          'items': await api.get('/classes'),
          // Only people who may list staff can pick a class teacher.
          'teachers': api.can('users.read') ? (await api.get('/users', {'pageSize': '200', 'status': 'active'}) as Json)['items'] : const [],
        };
    }
  }

  Future<void> _form(String title, List<F> fields, Future<void> Function(Map<String, Object?>) send, Reload reload) async {
    if (await formSheet(context, title: title, fields: fields, send: send)) await reload();
  }

  Future<void> _delete(String title, String body, String path, Reload reload) async {
    if (await confirmSheet(context, title: title, body: body, action: 'Delete', run: () => api.delete(path))) await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey(_tab),
        title: 'Classes & calendar',
        load: _load,
        children: (context, d, reload) => [
          Tabs(items: const {'classes': 'Classes & sections', 'subjects': 'Subjects', 'holidays': 'Holidays', 'years': 'Academic years'}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ...switch (_tab) { 'subjects' => subjectList(context, api, d, reload), 'holidays' => _holidays(rows(d['items']), reload), 'years' => _years(rows(d['items']), reload), _ => _classes(d, reload) },
        ],
      );

  void _classForm(Json? c, Reload reload) => _form(
        c == null ? 'Add class' : 'Edit class',
        [
          F('name', 'Name', initial: c?['name'], hint: 'Class 11 Science'),
          F('grade', 'Grade level', kind: Kind.select, initial: c?['grade'] ?? 1, options: {for (var g = -2; g <= 12; g++) '$g': gradeLabel(g)}),
          if (c == null) const F('sections', 'Sections (comma separated)', initial: 'A, B'),
        ],
        (v) {
          final body = {'name': v['name'], 'grade': int.parse('${v['grade']}')};
          if (c != null) return api.put('/classes/${c['id']}', body);
          return api.post('/classes', {...body, 'sections': [for (final s in '${v['sections']}'.split(',')) if (s.trim().isNotEmpty) s.trim()]});
        },
        reload,
      );

  void _sectionForm(Object? classId, Json? s, List<Json> teachers, Reload reload) => _form(
        s == null ? 'Add section' : 'Section ${s['name']}',
        [
          F('name', 'Section', initial: s?['name']),
          F('room', 'Room', optional: true, initial: s?['room']),
          F('capacity', 'Capacity', kind: Kind.number, initial: s?['capacity'] ?? 40),
          if (teachers.isNotEmpty)
            F('classTeacherId', 'Class teacher', kind: Kind.select, optional: true, initial: s?['classTeacherId'],
                options: {for (final t in teachers) '${t['id']}': '${t['name']} (${t['roleName']})'}, hint: 'Marks attendance for this section'),
        ],
        (v) {
          final body = {...v, 'classTeacherId': teachers.isEmpty ? (s?['classTeacherId']) : v['classTeacherId']};
          return s == null ? api.post('/classes/$classId/sections', body) : api.put('/sections/${s['id']}', body);
        },
        reload,
      );

  List<Widget> _classes(Json d, Reload reload) {
    final t = Tk.of(context);
    final teachers = rows(d['teachers']);
    return [
      if (_write) FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('Add class'), onPressed: () => _classForm(null, reload)),
      _gap,
      for (final c in rows(d['items']))
        CardBox(
          title: '${c['name']}',
          pad: false,
          margin: const EdgeInsets.only(bottom: 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            RowList([
              for (final x in rows(c['sections']))
                ListRow(
                  leading: Avatar('${x['name']}', size: 34),
                  onTap: _write ? () => _sectionForm(c['id'], x, teachers, reload) : null,
                  trailing: _write && numberOf(x['students']) == 0
                      ? IconButton(tooltip: 'Delete section', icon: const Icon(Icons.delete_outline), onPressed: () => _delete('Delete section ${c['name']}-${x['name']}?', 'Only empty sections can be deleted.', '/sections/${x['id']}', reload))
                      : null,
                  child: RowText('${x['classTeacherName'] ?? 'No class teacher'}', lines: ['${x['students']}/${x['capacity']} students${'${x['room'] ?? ''}'.isNotEmpty ? ' · Room ${x['room']}' : ''}']),
                ),
            ]),
            if (_write)
              Padding(
                padding: const EdgeInsets.all(10),
                child: Wrap(spacing: 8, children: [
                  OutlinedButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('Add section'), onPressed: () => _sectionForm(c['id'], null, teachers, reload)),
                  TextButton(onPressed: () => _classForm(c, reload), child: const Text('Rename')),
                  TextButton(onPressed: () => _delete('Delete ${c['name']}?', 'Only classes without students can be deleted.', '/classes/${c['id']}', reload), child: Text('Delete', style: TextStyle(color: t.bad))),
                ]),
              ),
          ]),
        ),
    ];
  }

  List<Widget> _holidays(List<Json> items, Reload reload) => [
        if (_write)
          FilledButton.icon(
            icon: const Icon(Icons.event_available_outlined, size: 18),
            label: const Text('Add holiday'),
            onPressed: () => _form('Add holiday', const [F('date', 'Date', kind: Kind.date), F('name', 'Occasion', hint: 'Holi')], (v) => api.post('/holidays', v), reload),
          ),
        Padding(padding: const EdgeInsets.fromLTRB(2, 4, 2, 10), child: Text('Attendance is not taken on holidays, and they are shown on parents\' calendars.', style: inter(12.5, color: Tk.of(context).text2))),
        if (items.isEmpty)
          const Empty('No holidays added')
        else
          CardBox(
            title: 'School holidays',
            pad: false,
            child: RowList([
              for (final h in items)
                ListRow(
                  trailing: _write ? IconButton(tooltip: 'Remove ${h['name']}', icon: const Icon(Icons.delete_outline), onPressed: () => _delete('Remove ${h['name']}?', 'Attendance can be marked on this day again.', '/holidays/${h['id']}', reload)) : null,
                  child: RowText('${h['name']}', lines: [longDate(h['date'])]),
                ),
            ]),
          ),
      ];

  List<Widget> _years(List<Json> items, Reload reload) => [
        if (_write)
          FilledButton.icon(
            icon: const Icon(Icons.add, size: 18),
            label: const Text('Add year'),
            onPressed: () => _form(
              'Add academic year',
              const [F('name', 'Name', hint: '2027-28'), F('startsOn', 'Starts', kind: Kind.date), F('endsOn', 'Ends', kind: Kind.date)],
              (v) => api.post('/academic-years', v),
              reload,
            ),
          ),
        _gap,
        CardBox(
          title: 'Academic years',
          pad: false,
          child: RowList([
            for (final y in items)
              ListRow(
                trailing: y['isCurrent'] == true
                    ? const Pill('Current', tone: PillTone.ok)
                    : _write
                        ? OutlinedButton(
                            onPressed: () async {
                              await attempt(context, () => api.post('/academic-years/${y['id']}/make-current'), done: '${y['name']} is now current');
                              await reload();
                            },
                            child: const Text('Make current'),
                          )
                        : null,
                child: RowText('${y['name']}', lines: ['${date(y['startsOn'])} – ${date(y['endsOn'])}']),
              ),
          ]),
        ),
      ];
}
