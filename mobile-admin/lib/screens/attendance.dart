import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// The web app's attendance screens on a phone: the sections of a day, and
/// marking one of them.

const _statuses = {'P': 'Present', 'A': 'Absent', 'L': 'Late', 'H': 'Half day'};

class AttendanceScreen extends StatefulWidget {
  const AttendanceScreen({super.key, required this.api});
  final Api api;
  @override
  State<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends State<AttendanceScreen> {
  String _day = isoDay(DateTime.now());

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey(_day),
        title: 'Attendance',
        load: () async => await widget.api.get('/attendance/sections', {'date': _day}) as Json,
        children: (context, d, reload) {
          final t = Tk.of(context);
          final sections = rows(d['sections']);
          bool complete(Json s) => numberOf(s['total']) > 0 && numberOf(s['marked']) >= numberOf(s['total']);
          return [
            Padding(
              padding: const EdgeInsets.fromLTRB(2, 0, 2, 12),
              child: Text('${longDate(_day)} · ${sections.where(complete).length} of ${sections.length} sections complete', style: inter(12.5, color: t.text2)),
            ),
            DateBox(
              value: _day,
              onChanged: (v) {
                // Attendance is not marked for a day that has not come.
                if (v.compareTo(isoDay(DateTime.now())) <= 0) setState(() => _day = v);
              },
            ),
            const SizedBox(height: 12),
            if (d['holiday'] != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Note('${d['holiday']} — attendance is not taken today.', title: 'Holiday')),
            if (sections.isEmpty)
              const Empty('No sections assigned. Ask the admin to assign you.')
            else
              CardBox(
                pad: false,
                child: RowList([
                  for (final s in sections)
                    ListRow(
                      leading: IconBox(complete(s) ? Icons.check_circle_outline : Icons.schedule, color: complete(s) ? t.ok : null, bg: complete(s) ? t.okBg : null),
                      trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                        if (!complete(s) && d['holiday'] == null) const Pill('Mark', tone: PillTone.warn),
                        Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
                      ]),
                      onTap: () async {
                        await push(context, MarkScreen(api: widget.api, sectionId: '${s['id']}', day: _day));
                        await reload();
                      },
                      child: RowText('${s['className']}-${s['name']}', lines: [
                        complete(s) ? '${s['present']} present · ${s['absent']} absent' : numberOf(s['marked']) > 0 ? '${s['marked']}/${s['total']} marked' : '${s['total']} students · not marked',
                      ]),
                    ),
                ]),
              ),
          ];
        },
      );
}

class MarkScreen extends StatefulWidget {
  const MarkScreen({super.key, required this.api, required this.sectionId, required this.day});
  final Api api;
  final String sectionId, day;
  @override
  State<MarkScreen> createState() => _MarkScreenState();
}

class _MarkScreenState extends State<MarkScreen> {
  /// Student id → status. Starts from saved marks; the rest are Present.
  final _marks = <String, String>{};

  Future<Json> _load() async {
    final r = await widget.api.get('/attendance/roster', {'sectionId': widget.sectionId, 'date': widget.day}) as Json;
    _marks
      ..clear()
      ..addAll({for (final s in rows(r['students'])) '${s['id']}': '${s['status'] ?? 'P'}'});
    return r;
  }

  int _count(String status) => _marks.values.where((v) => v == status).length;

  Future<void> _save(List<Json> students) async {
    final ok = await attempt(context, () async {
      await widget.api.put('/attendance', {
        'sectionId': widget.sectionId,
        'date': widget.day,
        'opId': 'att-${widget.sectionId}-${widget.day}-${DateTime.now().millisecondsSinceEpoch}',
        'entries': [for (final s in students) {'studentId': s['id'], 'status': _marks['${s['id']}'], 'remark': s['remark']}],
      });
    }, done: 'Attendance saved');
    if (ok && mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Mark attendance',
        load: _load,
        footer: (reload) => const SizedBox.shrink(),
        children: (context, r, reload) {
          final t = Tk.of(context);
          final students = rows(r['students']);
          final section = r['section'] as Json? ?? const {};
          final editable = r['canEdit'] == true && r['holiday'] == null;
          final punched = students.where((s) => s['byMachine'] == true).length;
          final noPunch = punched > 0 ? students.where((s) => s['status'] == null).toList() : <Json>[];
          void all(Iterable<Json> who, String status) => setState(() {
                for (final s in who) {
                  _marks['${s['id']}'] = status;
                }
              });
          return [
            Padding(
              padding: const EdgeInsets.fromLTRB(2, 0, 2, 12),
              child: Text('${section['className']}-${section['name']} · ${longDate(widget.day)} · ${students.length} students', style: inter(12.5, color: t.text2)),
            ),
            if (r['holiday'] != null) Note('${r['holiday']} — no attendance today.'),
            if (r['canEdit'] != true && r['holiday'] == null) Note('${r['editBlockedReason'] ?? ''}', title: 'View only', warn: true),
            if (editable && noPunch.isNotEmpty) ...[
              Note('They show as Present until you change them. Check who is in class before saving.', title: '${noPunch.length} of ${students.length} have not punched in', warn: true),
              TextButton(onPressed: () => all(noPunch, 'A'), child: const Text('Mark them absent')),
            ],
            const SizedBox(height: 4),
            Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
              Pill('${_count('P')} present', tone: PillTone.ok),
              Pill('${_count('A')} absent', tone: PillTone.bad),
              Pill('${_count('L')} late', tone: PillTone.warn),
              Pill('${_count('H')} half day', tone: PillTone.info),
              if (editable) TextButton.icon(icon: const Icon(Icons.done_all, size: 18), label: const Text('All present'), onPressed: () => all(students, 'P')),
            ]),
            const SizedBox(height: 8),
            if (students.isEmpty)
              const Empty('No students in this section')
            else
              CardBox(
                pad: false,
                child: RowList([
                  for (final s in students)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${s['rollNo'] ?? '–'}  ${fullName(s)}', style: inter(14.5, weight: 700, color: t.text)),
                        Text('${s['admissionNo']}${s['leaveReason'] != null ? ' · On approved leave' : ''}${punched > 0 && s['status'] == null ? ' · No punch' : ''}', style: inter(11.5, color: t.text2)),
                        const SizedBox(height: 8),
                        Row(children: [
                          for (final o in _statuses.entries)
                            Expanded(
                              child: Padding(
                                padding: const EdgeInsets.only(right: 6),
                                child: Tooltip(
                                  message: o.value,
                                  child: InkWell(
                                    onTap: editable ? () => setState(() => _marks['${s['id']}'] = o.key) : null,
                                    child: Container(
                                      height: 38,
                                      alignment: Alignment.center,
                                      decoration: BoxDecoration(
                                        color: _marks['${s['id']}'] == o.key ? switch (o.key) { 'P' => t.ok, 'A' => t.bad, 'L' => t.warn, _ => t.info } : t.surface,
                                        borderRadius: BorderRadius.circular(Tk.rSm),
                                        border: Border.all(color: t.borderStrong),
                                      ),
                                      child: Text(o.key, style: inter(13.5, weight: 700, color: _marks['${s['id']}'] == o.key ? Colors.white : t.text2)),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                        ]),
                      ]),
                    ),
                ]),
              ),
            if (editable && students.isNotEmpty) ...[
              const SizedBox(height: 12),
              FilledButton.icon(icon: const Icon(Icons.save_outlined, size: 18), label: Text('Save · ${_count('P') + _count('L') + _count('H')} present, ${_count('A')} absent'), onPressed: () => _save(students)),
            ],
          ];
        },
      );
}
