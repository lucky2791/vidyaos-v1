import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// The web app's exam screens on a phone: exams, grading, one exam's subjects,
/// date sheet and marks entry.

String _hhmm(TimeOfDay v) => '${v.hour.toString().padLeft(2, '0')}:${v.minute.toString().padLeft(2, '0')}';

/// "Theory 80 + Internal 20" for a subject marked in parts, else nothing.
String _partsLine(dynamic parts) => rows(parts).map((p) => '${p['name']} ${numberOf(p['max'])}').join(' + ');

/// "Theory 80, Internal 20" as typed, or null when a part has no number.
List<Map<String, Object>>? _readParts(String text) {
  final out = <Map<String, Object>>[];
  for (final piece in text.split(',').map((s) => s.trim()).where((s) => s.isNotEmpty)) {
    final m = RegExp(r'^(.*\S)\s+(\d+)$').firstMatch(piece);
    if (m == null) return null;
    out.add({'name': m[1]!, 'max': int.parse(m[2]!)});
  }
  return out;
}

const _stages = [('Pre-primary', -5, 0), ('Class 1 to 5', 1, 5), ('Class 6 to 8', 6, 8), ('Class 9 and 10', 9, 10), ('Class 11 and 12', 11, 12)];

/// One set of grading rules as typed in the sheet: the school's, or one class group's.
class _Rules {
  _Rules(Json r, {String name = '', this.from = 0, this.to = 0})
      : name = TextEditingController(text: name),
        mode = '${r['mode']}',
        pass = TextEditingController(text: '${r['passPercent']}'),
        bands = [for (final b in rows(r['bands'])) (grade: TextEditingController(text: '${b['grade']}'), min: TextEditingController(text: '${b['minPercent']}'))];

  final TextEditingController name, pass;
  int from, to;
  String mode;
  final List<({TextEditingController grade, TextEditingController min})> bands;

  Map<String, Object> body() {
    final p = num.tryParse(pass.text.trim());
    if (p == null) throw ApiException(0, 'Please give the pass percentage.');
    return {
      'mode': mode,
      'passPercent': p,
      'bands': mode == 'custom' ? [for (final b in bands) {'grade': b.grade.text.trim(), 'minPercent': num.tryParse(b.min.text.trim()) ?? 0}] : <Object>[],
    };
  }

  List<Widget> fields(BuildContext context, void Function(VoidCallback) refresh) => [
        Labelled(
          'Grading system',
          Pick(
            value: mode,
            options: const {'cbse': 'CBSE grades (A1 to E)', 'custom': 'Custom grade table', 'atoe': 'Start from A to E', 'marks': 'Marks and percentage only'},
            onChanged: (v) => refresh(() {
              if (v == 'atoe') {
                bands
                  ..clear()
                  ..addAll([for (final (g, m) in const [('A', '81'), ('B', '61'), ('C', '41'), ('D', '33'), ('E', '0')]) (grade: TextEditingController(text: g), min: TextEditingController(text: m))]);
              }
              mode = v == 'atoe' ? 'custom' : v;
            }),
          ),
        ),
        Labelled('Pass percentage (each subject)', Input(pass, number: true)),
        if (mode == 'custom') ...[
          Text('Each grade starts at the given percentage and runs up to the next one. The lowest must start at 0.', style: inter(12.5, color: Tk.of(context).text2)),
          const SizedBox(height: 8),
          for (final b in bands)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(children: [
                Expanded(child: Input(b.grade, hint: 'Grade')),
                const SizedBox(width: 8),
                Expanded(child: Input(b.min, hint: 'From %', number: true)),
                IconButton(tooltip: 'Remove grade', icon: const Icon(Icons.delete_outline), onPressed: () => refresh(() => bands.remove(b))),
              ]),
            ),
          if (bands.length < 20)
            OutlinedButton.icon(
              icon: const Icon(Icons.add, size: 18),
              label: const Text('Add grade'),
              onPressed: () => refresh(() => bands.add((grade: TextEditingController(), min: TextEditingController(text: bands.isEmpty ? '0' : '')))),
            ),
          const SizedBox(height: 12),
        ],
      ];
}

class ExamsScreen extends StatelessWidget {
  const ExamsScreen({super.key, required this.api});
  final Api api;

  Future<void> _create(BuildContext context, Reload reload) async {
    String? id;
    final ok = await formSheet(
      context,
      title: 'New exam',
      action: 'Create',
      fields: const [F('name', 'Exam name', hint: 'e.g. Half Yearly')],
      send: (v) async {
        final r = await api.post('/exams', v);
        if (r is Map) id = '${r['id']}';
      },
    );
    if (!ok) return;
    if (id != null && context.mounted) await push(context, ExamScreen(api: api, id: id!));
    await reload();
  }

  Future<void> _grading(BuildContext context) async {
    final Json g;
    final List<Json> classes;
    try {
      g = await api.get('/grading') as Json;
      classes = await loadClasses(api);
    } on ApiException catch (e) {
      if (context.mounted) say(context, e.message);
      return;
    }
    if (!context.mounted) return;
    final school = _Rules(g);
    final groups = [for (final x in rows(g['groups'])) _Rules(x, name: '${x['name']}', from: numberOf(x['fromGrade']).toInt(), to: numberOf(x['toGrade']).toInt())];
    final names = {for (final c in classes) numberOf(c['grade']).toInt(): '${c['name']}'};
    final grades = names.keys.toList()..sort();
    final options = {for (final n in grades) '$n': names[n]!};
    await showSheet(
      context,
      title: 'Grading',
      action: 'Save',
      body: (context, refresh) {
        // Stages this school has classes for and that no group covers yet.
        final free = [
          for (final (name, from, to) in _stages)
            if (grades.any((n) => n >= from && n <= to) && !groups.any((x) => x.from <= to && from <= x.to)) (name, from, to),
        ];
        return [
          Text('Whole school', style: inter(14, weight: 700, color: Tk.of(context).text)),
          const SizedBox(height: 8),
          ...school.fields(context, refresh),
          for (final x in groups) ...[
            const Divider(),
            Row(children: [
              Expanded(child: Input(x.name, hint: 'Group name')),
              IconButton(tooltip: 'Remove group', icon: const Icon(Icons.delete_outline), onPressed: () => refresh(() => groups.remove(x))),
            ]),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(child: Pick(value: '${x.from}', options: options, onChanged: (v) => refresh(() => x.from = int.parse(v)))),
              const Padding(padding: EdgeInsets.symmetric(horizontal: 8), child: Text('to')),
              Expanded(child: Pick(value: '${x.to}', options: options, onChanged: (v) => refresh(() => x.to = int.parse(v)))),
            ]),
            const SizedBox(height: 8),
            ...x.fields(context, refresh),
          ],
          if (free.isNotEmpty && groups.length < 8)
            Labelled(
              'Different grading for some classes',
              Wrap(spacing: 8, runSpacing: 4, children: [
                for (final (name, from, to) in free)
                  ActionChip(
                    avatar: const Icon(Icons.add, size: 16),
                    label: Text(name),
                    onPressed: () => refresh(() {
                      final inside = grades.where((n) => n >= from && n <= to).toList();
                      final copy = _Rules(g, name: name, from: inside.first, to: inside.last);
                      copy.mode = school.mode;
                      copy.pass.text = school.pass.text;
                      copy.bands
                        ..clear()
                        ..addAll([for (final b in school.bands) (grade: TextEditingController(text: b.grade.text), min: TextEditingController(text: b.min.text))]);
                      groups.add(copy);
                    }),
                  ),
              ]),
            ),
          const Note('Results already published keep the grades they were published with.'),
        ];
      },
      save: () async {
        await api.put('/grading', {
          ...school.body(),
          'groups': [for (final x in groups) {...x.body(), 'name': x.name.text.trim(), 'fromGrade': x.from, 'toGrade': x.to}],
        });
        return true;
      },
    );
  }

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Exams & marks',
        load: () async => rows(await api.get('/exams')),
        children: (context, exams, reload) {
          final t = Tk.of(context);
          final manage = api.can('exams.manage');
          return [
            Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text('Current academic year', style: inter(12.5, color: t.text2))),
            if (manage) ...[
              Row(children: [
                Expanded(child: OutlinedButton.icon(icon: const Icon(Icons.tune, size: 18), label: const Text('Grading'), onPressed: () => _grading(context))),
                const SizedBox(width: 8),
                Expanded(child: FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('New exam'), onPressed: () => _create(context, reload))),
              ]),
              const SizedBox(height: 12),
            ],
            if (exams.isEmpty)
              Empty(manage ? 'No exams yet. Create an exam, add its subjects, then teachers can enter marks.' : 'Exams created by the school appear here.')
            else
              CardBox(
                pad: false,
                child: RowList([
                  for (final e in exams)
                    ListRow(
                      leading: const IconBox(Icons.emoji_events_outlined),
                      trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                        Pill('${e['status']}', tone: e['status'] == 'published' ? PillTone.ok : PillTone.warn),
                        Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
                      ]),
                      onTap: () async {
                        await push(context, ExamScreen(api: api, id: '${e['id']}'));
                        await reload();
                      },
                      child: RowText('${e['name']}', lines: [numberOf(e['papers']) > 0 ? '${e['papers']} subject papers' : 'No subjects yet']),
                    ),
                ]),
              ),
          ];
        },
      );
}

class ExamScreen extends StatefulWidget {
  const ExamScreen({super.key, required this.api, required this.id});
  final Api api;
  final String id;
  @override
  State<ExamScreen> createState() => _ExamScreenState();
}

class _ExamScreenState extends State<ExamScreen> {
  String _section = '';
  Api get api => widget.api;
  String get id => widget.id;

  Future<void> _addSubjects(Reload reload) async {
    final classes = await loadClasses(api);
    final subjects = rows(await api.get('/subjects'));
    if (!mounted) return;
    final names = {for (final s in subjects) '${s['name']}'};
    final ok = await formSheet(
      context,
      title: 'Add subjects',
      action: 'Add',
      fields: [
        F('classIds', 'Classes', kind: Kind.multi, options: classOptions(classes)),
        if (names.isNotEmpty) F('picked', 'Subjects', kind: Kind.multi, options: {for (final n in names) n: n}, optional: true),
        F('typed', names.isEmpty ? 'Subjects (comma separated)' : 'Other subjects (comma separated)', optional: names.isNotEmpty, initial: names.isEmpty ? 'English, Hindi, Mathematics, Science, Social Studies' : ''),
        const F('maxMarks', 'Maximum marks', kind: Kind.number, initial: 80, hint: 'Adding an existing subject again changes its maximum marks.'),
        const F('parts', 'Split into parts (optional)', optional: true, hint: 'e.g. Theory 80, Internal 20. The maximum is then their total.'),
      ],
      send: (v) async {
        final all = {...(v['picked'] as List? ?? const []).cast<String>(), ...'${v['typed'] ?? ''}'.split(',').map((s) => s.trim()).where((s) => s.isNotEmpty)};
        if (all.isEmpty) throw ApiException(0, 'Write at least one subject.');
        final parts = _readParts('${v['parts'] ?? ''}');
        if (parts == null || parts.length == 1) throw ApiException(0, 'Write at least two parts, each with its marks: Theory 80, Internal 20');
        final max = parts.isEmpty ? v['maxMarks'] : parts.fold<int>(0, (n, p) => n + (p['max'] as int));
        await api.put('/exams/$id/papers', {'classIds': v['classIds'], 'subjects': [for (final s in all) {'subject': s, 'maxMarks': max, if (parts.isNotEmpty) 'parts': parts}]});
      },
    );
    if (ok) await reload();
  }

  Future<void> _dates(String classId) async {
    final List<Json> list;
    try {
      list = rows(await api.get('/exams/$id/datesheet')).where((r) => r['classId'] == classId).map((r) => {...r}).toList();
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
      return;
    }
    if (!mounted) return;
    var all = false;
    await showSheet(
      context,
      title: 'Date sheet${list.isEmpty ? '' : ' · ${list.first['className']}'}',
      action: 'Save',
      body: (context, refresh) {
        Widget time(Json r, String key, String label) => Expanded(
              child: OutlinedButton(
                onPressed: () async {
                  final p = '${r[key] ?? ''}'.split(':');
                  final v = await showTimePicker(context: context, initialTime: TimeOfDay(hour: int.tryParse(p.first) ?? 9, minute: p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0));
                  if (v != null) refresh(() => r[key] = _hhmm(v));
                },
                child: Text('${r[key] ?? label}'),
              ),
            );
        return [
          for (final r in list)
            Labelled(
              '${r['subject']}',
              Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                DateBox(value: '${r['date'] ?? ''}', onChanged: (v) => refresh(() => r['date'] = v)),
                const SizedBox(height: 6),
                Row(children: [time(r, 'startTime', 'Starts'), const SizedBox(width: 8), time(r, 'endTime', 'Ends')]),
              ]),
            ),
          SwitchListTile(contentPadding: EdgeInsets.zero, value: all, onChanged: (v) => refresh(() => all = v), title: Text('Use these dates for the same subjects in every class', style: inter(13.75, color: Tk.of(context).text))),
        ];
      },
      save: () async {
        await api.put('/exams/$id/datesheet', {
          'classId': classId,
          'allClasses': all,
          'entries': [for (final r in list) {'subject': r['subject'], 'date': r['date'], 'startTime': r['startTime'], 'endTime': r['endTime']}],
        });
        return true;
      },
    );
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Exam',
        load: () async => await api.get('/exams/$id') as Json,
        children: (context, exam, reload) {
          final t = Tk.of(context);
          final manage = api.can('exams.manage');
          final draft = exam['status'] == 'draft';
          final sheets = rows(exam['sheets']);
          final sections = {for (final s in sheets) '${s['sectionId']}': '${s['sectionLabel']}'};
          final current = sections.containsKey(_section) ? _section : sections.keys.firstOrNull ?? '';
          final list = sheets.where((s) => '${s['sectionId']}' == current).toList();
          final missing = sheets.fold<num>(0, (n, s) => n + numberOf(s['total']) - numberOf(s['entered']));

          Future<void> ask(String title, String body, String action, Future<void> Function() run, {bool danger = false, bool close = false}) async {
            if (!await confirmSheet(context, title: title, body: body, action: action, danger: danger, run: run)) return;
            if (close) {
              if (context.mounted) Navigator.pop(context);
            } else {
              await reload();
            }
          }

          return [
            Padding(
              padding: const EdgeInsets.fromLTRB(2, 0, 2, 12),
              child: Text('${exam['name']} · ${draft ? 'Draft — parents cannot see these marks' : 'Published — marks are locked'}', style: inter(12.5, color: t.text2)),
            ),
            if (manage)
              Wrap(spacing: 8, runSpacing: 8, children: [
                if (draft) ...[
                  OutlinedButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('Add subjects'), onPressed: () => _addSubjects(reload)),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.delete_outline, size: 18),
                    label: const Text('Delete'),
                    onPressed: () => ask('Delete ${exam['name']}?', 'Only an exam without marks can be deleted.', 'Delete', () => api.delete('/exams/$id'), danger: true, close: true),
                  ),
                  FilledButton.icon(
                    icon: const Icon(Icons.send_rounded, size: 18),
                    label: const Text('Publish'),
                    onPressed: !sheets.any((s) => numberOf(s['entered']) > 0)
                        ? null
                        : () => ask('Publish ${exam['name']}?', 'Parents will see the marks and be notified.${missing > 0 ? ' $missing mark entries are still blank.' : ''}', 'Publish', () => api.post('/exams/$id/publish')),
                  ),
                ] else
                  OutlinedButton.icon(
                    icon: const Icon(Icons.visibility_off_outlined, size: 18),
                    label: const Text('Unpublish'),
                    onPressed: () => ask('Unpublish results?', 'Parents will no longer see them until you publish again.', 'Unpublish', () => api.post('/exams/$id/unpublish'), danger: true),
                  ),
              ]),
            const SizedBox(height: 12),
            if (sheets.isEmpty)
              Empty(manage ? 'Nothing to mark yet. Add subjects for the classes writing this exam.' : 'No subject of this exam is assigned to you.')
            else ...[
              Pick(value: current, options: sections, onChanged: (v) => setState(() => _section = v)),
              const SizedBox(height: 8),
              Wrap(spacing: 8, runSpacing: 8, children: [
                if (manage) OutlinedButton(onPressed: () => _dates('${list.first['classId']}'), child: const Text('Date sheet')),
                if (manage) OutlinedButton(onPressed: () => openPdf(context, api, '/exams/$id/admit-cards.pdf?sectionId=$current', 'admit-cards.pdf'), child: const Text('Admit cards (PDF)')),
                if (!draft) OutlinedButton(onPressed: () => openPdf(context, api, '/exams/$id/report-cards.pdf?sectionId=$current', 'report-cards.pdf'), child: const Text('Report cards (PDF)')),
              ]),
              const SizedBox(height: 12),
              CardBox(
                pad: false,
                child: RowList([
                  for (final s in list)
                    ListRow(
                      leading: const IconBox(Icons.assignment_outlined),
                      trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                        Pill('${s['entered']}/${s['total']}', tone: numberOf(s['entered']) == 0 ? PillTone.plain : numberOf(s['entered']) < numberOf(s['total']) ? PillTone.warn : PillTone.ok),
                        Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
                      ]),
                      onTap: () async {
                        await push(context, SheetScreen(api: api, paperId: '${s['paperId']}', sectionId: current));
                        await reload();
                      },
                      child: RowText('${s['subject']}', lines: ['Out of ${s['maxMarks']}', if (s['parts'] != null) _partsLine(s['parts'])]),
                    ),
                ]),
              ),
            ],
          ];
        },
      );
}

/// Marks of one subject paper for one section.
class SheetScreen extends StatefulWidget {
  const SheetScreen({super.key, required this.api, required this.paperId, required this.sectionId});
  final Api api;
  final String paperId, sectionId;
  @override
  State<SheetScreen> createState() => _SheetScreenState();
}

class _SheetScreenState extends State<SheetScreen> {
  final _text = <String, TextEditingController>{};
  final _absent = <String>{};

  /// Only what was changed is sent.
  final _edited = <String>{};

  /// The paper's parts; empty when the subject has one total. A box is keyed by
  /// the student, or by student and part.
  List<Json> _parts = const [];
  List<String> _keys(String id) => _parts.isEmpty ? [id] : [for (var i = 0; i < _parts.length; i++) '$id:$i'];
  String _shown(dynamic v) => v == null ? '' : '${numberOf(v)}'.replaceFirst(RegExp(r'\.0$'), '');

  Future<Json> _load() async {
    final s = await widget.api.get('/exams/papers/${widget.paperId}/marks', {'sectionId': widget.sectionId}) as Json;
    _edited.clear();
    _absent.clear();
    _parts = rows(s['parts']);
    for (final x in rows(s['students'])) {
      final id = '${x['id']}';
      final given = x['parts'] as List?;
      final keys = _keys(id);
      for (var i = 0; i < keys.length; i++) {
        (_text[keys[i]] ??= TextEditingController()).text = _shown(_parts.isEmpty ? x['marks'] : (given != null && i < given.length ? given[i] : null));
      }
      if (x['absent'] == true) _absent.add(id);
    }
    return s;
  }

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save(num max, Reload reload) async {
    final entries = <Map<String, Object?>>[];
    for (final id in _edited) {
      final absent = _absent.contains(id);
      final keys = _keys(id);
      final typed = [for (final k in keys) _text[k]!.text.trim()];
      final values = <num?>[];
      for (var i = 0; i < keys.length; i++) {
        final top = _parts.isEmpty ? max : numberOf(_parts[i]['max']);
        final n = num.tryParse(typed[i]);
        if (!absent && typed[i].isNotEmpty && (n == null || n < 0 || n > top || n * 2 != (n * 2).roundToDouble())) {
          return say(context, '${_parts.isEmpty ? 'Marks' : '${_parts[i]['name']} marks'} must be between 0 and $top, in steps of 0.5.');
        }
        values.add(absent || typed[i].isEmpty ? null : n);
      }
      if (!absent && values.any((v) => v != null) && values.contains(null)) return say(context, 'Enter every part, or leave all of them empty.');
      entries.add({'studentId': id, 'absent': absent, 'marks': _parts.isEmpty ? values.first : null, if (_parts.isNotEmpty) 'parts': values});
    }
    if (await attempt(context, () => widget.api.put('/exams/papers/${widget.paperId}/marks', {'sectionId': widget.sectionId, 'entries': entries}), done: 'Marks saved')) await reload();
  }

  Widget _studentRow(BuildContext context, Json s, bool editable) {
    final t = Tk.of(context);
    final id = '${s['id']}';
    Widget box(String key, {String? label}) => SizedBox(
          width: 76,
          child: TextField(
            controller: _text[key],
            enabled: editable && !_absent.contains(id),
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            textAlign: TextAlign.center,
            style: inter(16, color: t.text),
            decoration: label == null ? null : InputDecoration(labelText: label),
            onChanged: (_) => _edited.add(id),
          ),
        );
    final absent = FilterChip(
      label: const Text('AB'),
      selected: _absent.contains(id),
      onSelected: !editable
          ? null
          : (v) => setState(() {
                v ? _absent.add(id) : _absent.remove(id);
                if (v) {
                  for (final k in _keys(id)) {
                    _text[k]!.clear();
                  }
                }
                _edited.add(id);
              }),
    );
    final text = RowText(fullName(s), titleLines: 1, lines: ['Roll ${s['rollNo'] ?? '–'} · ${s['admissionNo']}']);
    if (_parts.isEmpty) return ListRow(trailing: Row(mainAxisSize: MainAxisSize.min, children: [box(id), const SizedBox(width: 8), absent]), child: text);
    final keys = _keys(id);
    return ListRow(
      trailing: absent,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        text,
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [for (var i = 0; i < keys.length; i++) box(keys[i], label: '${_parts[i]['name']}')]),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Marks',
        load: _load,
        children: (context, sheet, reload) {
          final t = Tk.of(context);
          final editable = sheet['status'] == 'draft';
          final students = rows(sheet['students']);
          final max = numberOf(sheet['maxMarks']);
          return [
            Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text('${sheet['subject']} · ${sheet['sectionLabel']} · ${sheet['examName']} · out of $max${_parts.isEmpty ? '' : ' (${_partsLine(_parts)})'}', style: inter(12.5, color: t.text2))),
            if (!editable) const Note('Results are published, so marks are locked.'),
            if (editable && widget.api.can('exams.manage'))
              Align(
                alignment: Alignment.centerRight,
                child: TextButton.icon(
                  icon: const Icon(Icons.delete_outline, size: 18),
                  label: const Text('Remove subject'),
                  onPressed: () async {
                    final ok = await confirmSheet(context, title: 'Remove ${sheet['subject']}?', body: 'It is removed for every section of this class. Only a subject without marks can be removed.', action: 'Remove', run: () => widget.api.delete('/exams/papers/${widget.paperId}'));
                    if (ok && context.mounted) Navigator.pop(context);
                  },
                ),
              ),
            if (students.isEmpty)
              const Empty('No students in this section')
            else
              CardBox(
                pad: false,
                child: RowList([
                  for (final s in students) _studentRow(context, s, editable),
                ]),
              ),
            if (editable && students.isNotEmpty) ...[
              const SizedBox(height: 12),
              FilledButton.icon(icon: const Icon(Icons.save_outlined, size: 18), label: const Text('Save marks'), onPressed: () => _save(max, reload)),
            ],
          ];
        },
      );
}
