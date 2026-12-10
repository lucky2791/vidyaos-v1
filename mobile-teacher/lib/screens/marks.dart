import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

/// Exams of the year the teacher may enter marks for.
class ExamsScreen extends StatelessWidget {
  const ExamsScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Marks',
        load: () async => rows(await api.get('/exams')),
        children: (context, list, reload) => [
          if (list.isEmpty) const Empty('No exam is set up yet.'),
          for (final e in list)
            Item(
              leading: const Icon(Icons.emoji_events_outlined),
              title: '${e['name']}',
              subtitle: '${e['papers']} subjects',
              trailing: Tag(e['status'] == 'published' ? 'Published' : 'Open', tone: e['status'] == 'published' ? Tone.ok : Tone.warn),
              onTap: () async {
                await Navigator.push(context, MaterialPageRoute<void>(builder: (_) => ExamScreen(api: api, exam: e)));
                await reload();
              },
            ),
        ],
      );
}

/// The mark sheets of one exam: one per subject and section.
class ExamScreen extends StatelessWidget {
  const ExamScreen({super.key, required this.api, required this.exam});
  final Api api;
  final Json exam;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: '${exam['name']}',
        load: () async => await api.get('/exams/${exam['id']}') as Json,
        children: (context, d, reload) {
          final sheets = rows(d['sheets']);
          final locked = d['status'] != 'draft';
          return [
            if (locked) const Note('Results are published, so marks can no longer be changed.'),
            if (sheets.isEmpty) const Empty('No mark sheet is yours in this exam.'),
            for (final s in sheets)
              Item(
                leading: const Icon(Icons.edit_note),
                title: '${s['sectionLabel']} · ${s['subject']}',
                subtitle: '${s['entered']} of ${s['total']} entered · out of ${s['maxMarks']}',
                trailing: Tag(
                  numberOf(s['entered']) >= numberOf(s['total']) && numberOf(s['total']) > 0 ? 'Done' : 'Pending',
                  tone: numberOf(s['entered']) >= numberOf(s['total']) && numberOf(s['total']) > 0 ? Tone.ok : Tone.warn,
                ),
                onTap: () async {
                  await Navigator.push(
                    context,
                    MaterialPageRoute<void>(builder: (_) => MarkSheetScreen(api: api, sheet: s, locked: locked)),
                  );
                  await reload();
                },
              ),
          ];
        },
      );
}

class MarkSheetScreen extends StatefulWidget {
  const MarkSheetScreen({super.key, required this.api, required this.sheet, required this.locked});
  final Api api;
  final Json sheet;
  final bool locked;

  @override
  State<MarkSheetScreen> createState() => _MarkSheetScreenState();
}

class _MarkSheetScreenState extends State<MarkSheetScreen> {
  final Map<String, TextEditingController> _marks = {};
  final Map<String, bool> _absent = {};

  /// The paper's parts; empty when the subject has one total. A box is keyed by
  /// the student, or by student and part.
  List<Json> _parts = const [];
  List<String> _keys(String id) => _parts.isEmpty ? [id] : [for (var i = 0; i < _parts.length; i++) '$id:$i'];
  bool _ready = false;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in _marks.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save(List<Json> students, num max) async {
    final entries = <Json>[];
    for (final s in students) {
      final id = '${s['id']}';
      final absent = _absent[id] == true;
      final keys = _keys(id);
      final values = <double?>[];
      for (var i = 0; i < keys.length; i++) {
        final top = _parts.isEmpty ? max : numberOf(_parts[i]['max']);
        final text = _marks[keys[i]]!.text.trim();
        final v = double.tryParse(text);
        if (!absent && text.isNotEmpty && (v == null || v < 0 || v > top || (v * 2) % 1 != 0)) {
          return say(context, '${s['firstName']}: ${_parts.isEmpty ? 'marks' : _parts[i]['name']} must be between 0 and $top, in steps of 0.5.');
        }
        values.add(absent || text.isEmpty ? null : v);
      }
      if (!absent && values.any((v) => v != null) && values.contains(null)) return say(context, '${s['firstName']}: enter every part, or leave all of them empty.');
      entries.add({'studentId': id, 'marks': _parts.isEmpty ? values.first : null, 'absent': absent, if (_parts.isNotEmpty) 'parts': values});
    }
    setState(() => _busy = true);
    final ok = await attempt(
      context,
      () => widget.api.put('/exams/papers/${widget.sheet['paperId']}/marks', {'sectionId': widget.sheet['sectionId'], 'entries': entries}),
      done: 'Marks saved',
    );
    if (mounted) setState(() => _busy = false);
    if (ok && mounted) Navigator.pop(context);
  }

  Widget _box(Tk t, String id, String key, String? label) => SizedBox(
        width: label == null ? 72 : 96,
        child: TextField(
          controller: _marks[key],
          enabled: !widget.locked && _absent[id] != true,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          textAlign: TextAlign.center,
          style: inter(15, weight: 700, color: t.text),
          decoration: InputDecoration(isDense: true, hintText: '—', labelText: label, contentPadding: const EdgeInsets.symmetric(vertical: 10)),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final sheet = widget.sheet;
    final max = numberOf(sheet['maxMarks']);
    List<Json> students = const [];
    return LoadPage<Json>(
      title: '${sheet['sectionLabel']} · ${sheet['subject']}',
      sub: 'Out of $max',
      load: () async => await widget.api.get('/exams/papers/${sheet['paperId']}/marks', {'sectionId': '${sheet['sectionId']}'}) as Json,
      footer: widget.locked
          ? null
          : (reload) => Container(
                padding: EdgeInsets.fromLTRB(16, 10, 16, 10 + MediaQuery.paddingOf(context).bottom),
                decoration: BoxDecoration(color: t.surface, border: Border(top: BorderSide(color: t.border))),
                child: GradientButton(label: 'Save marks', busy: _busy, onPressed: _ready && !_busy ? () => _save(students, max) : null),
              ),
      children: (context, d, reload) {
        students = rows(d['students']);
        if (!_ready) {
          _parts = rows(d['parts']);
          for (final s in students) {
            final given = s['parts'] as List?;
            final keys = _keys('${s['id']}');
            for (var i = 0; i < keys.length; i++) {
              final m = _parts.isEmpty ? s['marks'] : (given != null && i < given.length ? given[i] : null);
              _marks[keys[i]] = TextEditingController(text: m == null ? '' : numberOf(m) % 1 == 0 ? '${numberOf(m).toInt()}' : '${numberOf(m)}');
            }
            _absent['${s['id']}'] = s['absent'] == true;
          }
          _ready = true;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) setState(() {});
          });
        }
        return [
          if (widget.locked) const Note('Results are published, so these marks are view only.'),
          if (students.isEmpty) const Empty('No students in this section.'),
          CardBox(
            pad: false,
            child: Column(children: [
              for (var i = 0; i < students.length; i++)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                  decoration: BoxDecoration(border: i == 0 ? null : Border(top: BorderSide(color: t.border))),
                  child: Row(children: [
                    SizedBox(width: 26, child: Text('${students[i]['rollNo'] ?? '–'}', style: inter(12, weight: 700, color: t.text3))),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${students[i]['firstName']} ${students[i]['lastName']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: inter(14, weight: 600, color: t.text)),
                        if (_parts.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 8),
                            child: Wrap(spacing: 8, runSpacing: 8, children: [
                              for (var k = 0; k < _parts.length; k++) _box(t, '${students[i]['id']}', '${students[i]['id']}:$k', '${_parts[k]['name']} ${numberOf(_parts[k]['max'])}'),
                            ]),
                          ),
                      ]),
                    ),
                    if (_parts.isEmpty) _box(t, '${students[i]['id']}', '${students[i]['id']}', null),
                    const SizedBox(width: 8),
                    GestureDetector(
                      onTap: widget.locked
                          ? null
                          : () => setState(() {
                                final id = '${students[i]['id']}';
                                _absent[id] = !(_absent[id] == true);
                                if (_absent[id] == true) {
                                  for (final key in _keys(id)) {
                                    _marks[key]!.clear();
                                  }
                                }
                              }),
                      child: Container(
                        width: 34,
                        height: 34,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: _absent['${students[i]['id']}'] == true ? t.bad : t.surface3, borderRadius: BorderRadius.circular(8)),
                        child: Text('A', style: inter(13, weight: 700, color: _absent['${students[i]['id']}'] == true ? Colors.white : t.text2, height: 1)),
                      ),
                    ),
                  ]),
                ),
            ]),
          ),
          const SizedBox(height: 8),
          Text('Leave a box empty to keep it unmarked. A means absent.', style: inter(11.5, color: t.text3)),
        ];
      },
    );
  }
}
