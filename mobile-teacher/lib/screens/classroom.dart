import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

// ── Attendance ───────────────────────────────────────────────────────────

/// The sections the teacher takes attendance for today, with how far each one is.
class AttendanceScreen extends StatelessWidget {
  const AttendanceScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return LoadPage<Json>(
      title: 'Attendance',
      load: () async => await api.get('/attendance/sections') as Json,
      children: (context, d, reload) {
        final list = rows(d['sections']);
        return [
          Padding(
            padding: const EdgeInsets.only(left: 2, bottom: 12),
            child: Text(longDate(d['date']), style: inter(12.5, color: t.text2)),
          ),
          if (d['holiday'] != null) Note('${d['holiday']} — no attendance today.'),
          if (list.isEmpty) const Empty('No section is yours to mark today. The office sets the class teacher.'),
          for (final s in list)
            () {
              final total = numberOf(s['total']).toInt();
              final marked = numberOf(s['marked']).toInt();
              final done = total > 0 && marked >= total;
              return CardBox(
                margin: const EdgeInsets.only(bottom: 10),
                child: InkWell(
                  borderRadius: BorderRadius.circular(Tk.rLg),
                  onTap: d['holiday'] != null
                      ? null
                      : () async {
                          await Navigator.push<bool>(
                            context,
                            MaterialPageRoute(
                              builder: (_) => RosterScreen(api: api, sectionId: '${s['id']}', title: '${s['className']}-${s['name']}', date: '${d['date']}'),
                            ),
                          );
                          await reload();
                        },
                  child: Row(children: [
                    IconBox(Icons.groups_outlined),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${s['className']}-${s['name']}', style: display(15, weight: 700, color: t.text)),
                        const SizedBox(height: 2),
                        Text(
                          done ? '${s['present']} present · ${s['absent']} absent' : marked > 0 ? '$marked of $total marked' : '$total students · not marked',
                          style: inter(12.5, color: t.text2),
                        ),
                      ]),
                    ),
                    Tag(done ? 'Done' : 'Pending', tone: done ? Tone.ok : Tone.warn),
                  ]),
                ),
              );
            }(),
        ];
      },
    );
  }
}

/// One section's roster: Present, Absent, Late or Half day for each student.
class RosterScreen extends StatefulWidget {
  const RosterScreen({super.key, required this.api, required this.sectionId, required this.title, required this.date});
  final Api api;
  final String sectionId, title, date;

  @override
  State<RosterScreen> createState() => _RosterScreenState();
}

class _RosterScreenState extends State<RosterScreen> {
  static const _opts = ['P', 'A', 'L', 'H'];
  final Map<String, String> _marks = {};
  bool _ready = false;
  bool _busy = false;
  bool _editable = false;

  Color _tone(Tk t, String s) => switch (s) { 'P' => t.ok, 'A' => t.bad, 'L' => t.warn, _ => t.info };

  Future<void> _save(List<Json> students) async {
    setState(() => _busy = true);
    final ok = await attempt(
      context,
      () => widget.api.put('/attendance', {
        'sectionId': widget.sectionId,
        'date': widget.date,
        'opId': 'att-${widget.sectionId}-${widget.date}-${DateTime.now().millisecondsSinceEpoch}',
        'entries': [for (final s in students) {'studentId': s['id'], 'status': _marks[s['id']] ?? 'P'}],
      }),
      done: 'Attendance saved',
    );
    if (mounted) setState(() => _busy = false);
    if (ok && mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    List<Json> students = const [];
    return LoadPage<Json>(
      title: widget.title,
      sub: longDate(widget.date),
      load: () async => await widget.api.get('/attendance/roster', {'sectionId': widget.sectionId, 'date': widget.date}) as Json,
      footer: (reload) => Container(
        padding: EdgeInsets.fromLTRB(16, 10, 16, 10 + MediaQuery.paddingOf(context).bottom),
        decoration: BoxDecoration(color: t.surface, border: Border(top: BorderSide(color: t.border))),
        child: Row(children: [
          Expanded(
            child: Text(
              '${_marks.values.where((v) => v != 'A').length} present · ${_marks.values.where((v) => v == 'A').length} absent',
              style: inter(13, weight: 600, color: t.text),
            ),
          ),
          SizedBox(width: 140, child: GradientButton(label: 'Save', busy: _busy, onPressed: _ready && _editable && !_busy ? () => _save(students) : null)),
        ]),
      ),
      children: (context, d, reload) {
        students = rows(d['students']);
        _editable = d['canEdit'] == true && d['holiday'] == null;
        if (!_ready) {
          for (final s in students) {
            _marks['${s['id']}'] = '${s['status'] ?? 'P'}';
          }
          _ready = true;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) setState(() {});
          });
        }
        return [
          if (d['holiday'] != null) Note('${d['holiday']} — no attendance today.'),
          if (d['canEdit'] != true && d['holiday'] == null) Note('${d['editBlockedReason'] ?? 'You can only view this section.'}', warn: true, title: 'View only'),
          if (_editable)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                icon: const Icon(Icons.done_all, size: 18),
                label: const Text('Mark all present'),
                onPressed: () => setState(() {
                  for (final k in _marks.keys.toList()) {
                    _marks[k] = 'P';
                  }
                }),
              ),
            ),
          if (students.isEmpty) const Empty('No students in this section.'),
          CardBox(
            pad: false,
            child: Column(children: [
              for (var i = 0; i < students.length; i++)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(border: i == 0 ? null : Border(top: BorderSide(color: t.border))),
                  child: Row(children: [
                    SizedBox(width: 26, child: Text('${students[i]['rollNo'] ?? '–'}', style: inter(12, weight: 700, color: t.text3))),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${students[i]['firstName']} ${students[i]['lastName']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: inter(14, weight: 600, color: t.text)),
                        if (students[i]['leaveReason'] != null) Text('On approved leave', style: inter(11.5, color: t.info)),
                      ]),
                    ),
                    for (final o in _opts)
                      Padding(
                        padding: const EdgeInsets.only(left: 5),
                        child: GestureDetector(
                          onTap: _editable ? () => setState(() => _marks['${students[i]['id']}'] = o) : null,
                          child: Container(
                            width: 32,
                            height: 32,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: _marks['${students[i]['id']}'] == o ? _tone(t, o) : t.surface3,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(o, style: inter(13, weight: 700, color: _marks['${students[i]['id']}'] == o ? Colors.white : t.text2, height: 1)),
                          ),
                        ),
                      ),
                  ]),
                ),
            ]),
          ),
          const SizedBox(height: 8),
          Text('P present · A absent · L late · H half day', style: inter(11.5, color: t.text3)),
        ];
      },
    );
  }
}

// ── Homework ─────────────────────────────────────────────────────────────

class HomeworkScreen extends StatefulWidget {
  const HomeworkScreen({super.key, required this.api});
  final Api api;

  @override
  State<HomeworkScreen> createState() => _HomeworkScreenState();
}

class _HomeworkScreenState extends State<HomeworkScreen> {
  Reload? _reload;

  /// The form for giving new homework, or changing one the teacher gave.
  Future<void> _form([Json? h]) async {
    final api = widget.api;
    final secs = rows(await api.get('/homework/sections'));
    if (!mounted) return;
    if (secs.isEmpty) return say(context, 'You have no section to give homework to.');
    final byLabel = {for (final s in secs) '${s['label']}': '${s['id']}'};
    final tomorrow = DateTime.now().add(const Duration(days: 1));
    final attach = Attach(existing: h == null ? null : rows(h['files']));
    final current = h == null ? null : byLabel.entries.where((e) => e.value == '${h['sectionId']}').firstOrNull?.key;
    final sent = await askForm(
      context,
      title: h == null ? 'Give homework' : 'Change homework',
      attach: attach,
      fields: [
        Field('section', 'Class', options: byLabel.keys.toList(), initial: current ?? byLabel.keys.first),
        Field('subject', 'Subject', initial: h == null ? '' : '${h['subject']}'),
        Field('title', 'Title', initial: h == null ? '' : '${h['title']}'),
        Field('details', 'Details', lines: 4, required: false, initial: h == null ? '' : '${h['details'] ?? ''}'),
        Field('dueDate', 'Due date', isDate: true, initial: h == null ? isoDay(tomorrow) : '${h['dueDate']}'.substring(0, 10)),
      ],
      action: h == null ? 'Give homework' : 'Save changes',
      send: (v) async {
        final body = {
          'sectionId': byLabel[v['section']],
          'subject': v['subject'],
          'title': v['title'],
          'details': v['details'] ?? '',
          'dueDate': v['dueDate'],
        };
        final saved = (h == null ? await api.post('/homework', body) : await api.put('/homework/${h['id']}', body)) as Json;
        await attach.save(api, '${saved['id']}');
        final note = saved['note'];
        if (note != null && mounted) say(context, '$note');
      },
    );
    if (sent) await _reload?.call();
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final api = widget.api;
    final me = (api.me?['user'] as Map?)?['id'];
    return LoadPage<Json>(
      title: 'Homework',
      actions: [IconButton(tooltip: 'Give homework', icon: Icon(Icons.add_circle_outline, color: t.brand), onPressed: _form)],
      load: () async => await api.get('/homework', {'pageSize': '50'}) as Json,
      children: (context, d, reload) {
        _reload = reload;
        final list = rows(d['items']);
        return [
          if (list.isEmpty) const Empty('No homework given yet. Tap + to give some.'),
          for (final h in list)
            CardBox(
              margin: const EdgeInsets.only(bottom: 10),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text('${h['subject']} · ${h['sectionLabel']}', style: inter(12, weight: 700, color: t.brand))),
                  if (h['createdBy'] == me) ...[
                    InkWell(
                      onTap: () async {
                        await _form(h);
                      },
                      child: Icon(Icons.edit_outlined, size: 20, color: t.text3),
                    ),
                    const SizedBox(width: 14),
                    InkWell(
                      onTap: () async {
                        final ok = await showDialog<bool>(
                          context: context,
                          builder: (c) => AlertDialog(
                            title: const Text('Remove this homework?'),
                            content: Text('${h['title']}'),
                            actions: [
                              TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Keep')),
                              TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Remove')),
                            ],
                          ),
                        );
                        if (ok == true && context.mounted) {
                          await attempt(context, () => api.delete('/homework/${h['id']}'), done: 'Removed');
                          await reload();
                        }
                      },
                      child: Icon(Icons.delete_outline, size: 20, color: t.text3),
                    ),
                  ],
                ]),
                const SizedBox(height: 2),
                Text('${h['title']}', style: display(15, weight: 700, color: t.text)),
                if ('${h['details'] ?? ''}'.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text('${h['details']}', style: inter(13.5, color: t.text2)),
                ],
                if (rows(h['files']).isNotEmpty) ...[
                  const SizedBox(height: 8),
                  FileChips(files: rows(h['files']), onOpen: (f) => openFile(context, api, '/homework/files/${f['id']}', f)),
                ],
                const SizedBox(height: 8),
                Text('Due ${date(h['dueDate'])}${h['author'] != null ? ' · ${h['author']}' : ''}${h['editedAt'] != null ? ' · Edited' : ''}', style: inter(12, color: t.text3)),
              ]),
            ),
        ];
      },
    );
  }
}

// ── Timetable ────────────────────────────────────────────────────────────

class TimetableScreen extends StatelessWidget {
  const TimetableScreen({super.key, required this.api});
  final Api api;

  static const _days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return LoadPage<Json>(
      title: 'My timetable',
      load: () async => await api.get('/timetable/mine') as Json,
      children: (context, d, reload) {
        final periods = rows(d['periods']);
        final entries = rows(d['entries']);
        if (entries.isEmpty) return const [Empty('No periods are given to you yet.')];
        final days = entries.map((e) => numberOf(e['day']).toInt()).toSet().toList()..sort();
        final today = DateTime.now().weekday;
        return [
          for (final day in days)
            CardBox(
              margin: const EdgeInsets.only(bottom: 10),
              pad: false,
              child: ExpansionTile(
                shape: const Border(),
                collapsedShape: const Border(),
                title: Text(_days[(day - 1).clamp(0, 6)], style: display(14.5, weight: 700, color: t.text)),
                initiallyExpanded: day == today,
                children: [
                  for (final p in periods)
                    () {
                      final e = entries.where((e) => numberOf(e['day']) == day && e['periodId'] == p['id']).firstOrNull;
                      if (e == null && p['isBreak'] != true) return const SizedBox.shrink();
                      return ListTile(
                        dense: true,
                        leading: Text('${p['startsAt']}\n${p['endsAt']}', style: inter(11.5, color: t.text3)),
                        title: Text(p['isBreak'] == true ? '${p['label']}' : '${e!['sectionLabel']} · ${e['subject']}',
                            style: inter(14, weight: 600, color: p['isBreak'] == true ? t.text3 : t.text)),
                        subtitle: e?['room'] == null ? null : Text('Room ${e!['room']}', style: inter(12, color: t.text3)),
                      );
                    }(),
                ],
              ),
            ),
        ];
      },
    );
  }
}

// ── Notice to the parents of my class ────────────────────────────────────

class NoticeScreen extends StatelessWidget {
  const NoticeScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Notice to parents',
        load: () async => rows(await api.get('/teacher/sections')),
        children: (context, list, reload) => [
          if (list.isEmpty) const Empty('You are not a class teacher. The office sets this under Classes & calendar.'),
          if (list.isNotEmpty) const Heading('Pick the class'),
          for (final s in list)
            Item(
              leading: const Icon(Icons.campaign_outlined),
              title: '${s['label']}',
              subtitle: 'Send a notice to the parents of this class',
              trailing: const Icon(Icons.chevron_right),
              onTap: () => askForm(
                context,
                title: 'Notice · ${s['label']}',
                fields: const [
                  Field('title', 'Title'),
                  Field('body', 'Message', lines: 5),
                  Field('priority', 'Priority', options: ['normal', 'important'], initial: 'normal'),
                ],
                action: 'Send notice',
                send: (v) => api.post('/teacher/notices', {'sectionId': s['id'], 'title': v['title'], 'body': v['body'], 'priority': v['priority']}),
              ),
            ),
        ],
      );
}

// ── Staff leave ──────────────────────────────────────────────────────────

class LeaveScreen extends StatelessWidget {
  const LeaveScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'My leave',
        load: () async => await api.get('/hr/me') as Json,
        children: (context, d, reload) {
          final leaves = rows(d['leaves']);
          final att = rows(d['attendance']);
          final present = att.where((a) => a['status'] == 'P').length;
          return [
            FilledButton.icon(
              icon: const Icon(Icons.add),
              label: const Text('Ask for leave'),
              onPressed: () async {
                final sent = await askForm(
                  context,
                  title: 'Ask for leave',
                  fields: [
                    const Field('kind', 'Kind', options: ['casual', 'sick', 'other'], initial: 'casual'),
                    Field('fromDate', 'From', isDate: true, initial: isoDay(DateTime.now())),
                    Field('toDate', 'To', isDate: true, initial: isoDay(DateTime.now())),
                    const Field('reason', 'Reason', lines: 3),
                  ],
                  send: (v) => api.post('/hr/leaves', v),
                );
                if (sent) await reload();
              },
            ),
            const SizedBox(height: 12),
            if (att.isNotEmpty) Stats([('This month', '$present present'), ('Marked days', '${att.length}')]),
            const Heading('Requests'),
            if (leaves.isEmpty) const Empty('No leave requests yet.'),
            for (final l in leaves)
              Item(
                title: l['fromDate'] == l['toDate'] ? date(l['fromDate']) : '${date(l['fromDate'])} to ${date(l['toDate'])}',
                subtitle: [
                  '${l['kind']} · ${l['reason']}',
                  if (l['decisionNote'] != null) 'Note: ${l['decisionNote']}',
                ].join('\n'),
                trailing: l['status'] == 'pending'
                    ? TextButton(
                        onPressed: () async {
                          await attempt(context, () => api.post('/hr/leaves/${l['id']}/cancel'), done: 'Request cancelled');
                          await reload();
                        },
                        child: const Text('Cancel'),
                      )
                    : Tag('${l['status']}', tone: l['status'] == 'approved' ? Tone.ok : l['status'] == 'rejected' ? Tone.bad : Tone.plain),
              ),
          ];
        },
      );
}
