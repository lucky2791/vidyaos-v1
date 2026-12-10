import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// The counsellor's desk and the academic desk, as the web app shows them on a phone.

const _gap = SizedBox(height: 10);

Widget _list(List<Widget> items, String none) => items.isEmpty ? Empty(none) : CardBox(pad: false, child: RowList(items));

// ── Counsellor desk ──────────────────────────────────────────────────────

class CounsellorScreen extends StatefulWidget {
  const CounsellorScreen({super.key, required this.api});
  final Api api;
  @override
  State<CounsellorScreen> createState() => _CounsellorScreenState();
}

class _CounsellorScreenState extends State<CounsellorScreen> {
  String _tab = 'cases';
  String _openId = '';
  Json? _kid;
  Api get api => widget.api;

  Future<void> _post(String path, Object? body, Reload reload, {String? done}) async {
    await attempt(context, () => api.post(path, body), done: done);
    await reload();
  }

  Future<void> _openCase(Object? studentId, Reload reload) async {
    try {
      final r = await api.post('/counsellor/cases', {'studentId': studentId}) as Json;
      _kid = null;
      if (mounted) say(context, 'Case ${r['code']} opened');
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    }
    await reload();
  }

  Future<Json> _load() async => switch (_tab) {
        'requests' => {'items': await api.get('/counsellor/requests', {'status': 'all'})},
        'signals' => await api.get('/counsellor/signals') as Json,
        'appointments' => {'items': await api.get('/counsellor/appointments')},
        _ => {
            'items': await api.get('/counsellor/cases'),
            // Opening a case is recorded by the server, so it is asked for only when chosen.
            'one': _openId.isEmpty ? null : await api.get('/counsellor/cases/$_openId'),
          },
      };

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab $_openId'),
        title: 'Counsellor desk',
        load: _load,
        children: (context, d, reload) => [
          const Note('Notes are stored encrypted, cases show a code until you open one, and every opening is recorded.', title: 'Private to counsellors.'),
          _gap,
          Tabs(
            items: const {'cases': 'Cases', 'requests': 'Requests', 'signals': 'Check-in prompts', 'appointments': 'Appointments'},
            value: _tab,
            onChanged: (v) => setState(() {
              _tab = v;
              _openId = '';
              _kid = null;
            }),
          ),
          ...switch (_tab) { 'requests' => _requests(rows(d['items']), reload), 'signals' => _signals(rows(d['items']), reload), 'appointments' => _appointments(rows(d['items']), reload), _ => _cases(d, reload) },
        ],
      );

  List<Widget> _cases(Json d, Reload reload) {
    final t = Tk.of(context);
    final one = d['one'] as Json?;
    return [
      if (one != null) ...[
        CardBox(
          title: '${one['code']} · ${fullName(one)} · ${one['classLabel']}',
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Wrap(spacing: 8, runSpacing: 6, children: [
              FilledButton(
                onPressed: () async {
                  final ok = await formSheet(
                    context,
                    title: 'Session note',
                    fields: [
                      F('sessionOn', 'Session date', kind: Kind.date, initial: isoDay(DateTime.now())),
                      const F('body', 'Note (stored encrypted)', kind: Kind.lines),
                      const F('followUpOn', 'Follow up on', kind: Kind.date, optional: true),
                    ],
                    send: (v) => api.post('/counsellor/cases/$_openId/notes', v),
                  );
                  if (ok) await reload();
                },
                child: const Text('Add session note'),
              ),
              OutlinedButton(
                onPressed: () async {
                  if (await attempt(context, () => api.post('/counsellor/cases/$_openId/close')) && mounted) setState(() => _openId = '');
                },
                child: const Text('Close case'),
              ),
              TextButton(onPressed: () => setState(() => _openId = ''), child: const Text('Hide')),
            ]),
            if (rows(one['notes']).isEmpty) const Empty('No notes yet'),
            for (final n in rows(one['notes']))
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(date(n['sessionOn']), style: inter(12, color: t.text2)),
                  Text('${n['body']}', style: inter(14, color: t.text, height: 1.45)),
                ]),
              ),
          ]),
        ),
        _gap,
      ],
      CardBox(
        title: 'Open a case',
        child: _kid == null
            ? StudentFind(api: api, onPick: (k) => setState(() => _kid = k))
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Picked(_kid!, onChange: () => setState(() => _kid = null)),
                _gap,
                FilledButton(onPressed: () => _openCase(_kid!['id'], reload), child: const Text('Open case')),
              ]),
      ),
      const Heading('Open cases'),
      _list([
        for (final c in rows(d['items']))
          ListRow(
            onTap: () => setState(() => _openId = '${c['id']}'),
            trailing: c['followUpOn'] == null ? null : Pill('Follow up ${date(c['followUpOn'])}', tone: '${c['followUpOn']}'.compareTo(isoDay(DateTime.now())) <= 0 ? PillTone.warn : PillTone.plain),
            child: RowText('${c['code']}', lines: ['${c['classLabel']}${c['lastSession'] != null ? ' · last session ${date(c['lastSession'])}' : ''}']),
          ),
      ], 'No open cases'),
    ];
  }

  List<Widget> _requests(List<Json> items, Reload reload) => [
        _list([
          for (final r in items)
            ListRow(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                RowText('${fullName(r)} · ${r['className']}-${r['sectionName']}', lines: ['${r['note'] ?? 'No note'} · ${date(r['createdAt'])}']),
                const SizedBox(height: 6),
                Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  if (r['status'] == 'new') OutlinedButton(onPressed: () => _post('/counsellor/requests/${r['id']}/seen', null, reload), child: const Text('Seen')),
                  if (r['status'] == 'scheduled')
                    const Pill('Booked', tone: PillTone.ok)
                  else
                    FilledButton(
                      onPressed: () async {
                        final ok = await formSheet(
                          context,
                          title: 'Book a time',
                          action: 'Book and tell the parent',
                          fields: [F('onDate', 'Date', kind: Kind.date, initial: isoDay(DateTime.now())), const F('atTime', 'Time', kind: Kind.time, initial: '11:00')],
                          send: (v) => api.post('/counsellor/requests/${r['id']}/schedule', v),
                        );
                        if (ok) await reload();
                      },
                      child: const Text('Book a time'),
                    ),
                ]),
              ]),
            ),
        ], 'No requests'),
      ];

  List<Widget> _signals(List<Json> items, Reload reload) => [
        const Note('These come from attendance, marks, leave and exam incidents. Many children on this list are fine.', title: 'A prompt to look, not a diagnosis.', warn: true),
        _gap,
        _list([
          for (final s in items)
            ListRow(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                RowText('${s['name']} · ${s['classLabel']}', lines: [(s['why'] as List? ?? const []).join(' · ')]),
                const SizedBox(height: 6),
                OutlinedButton(onPressed: () => _openCase(s['studentId'], reload), child: const Text('Open a case')),
              ]),
            ),
        ], 'Nobody stands out right now'),
      ];

  List<Widget> _appointments(List<Json> items, Reload reload) => [
        _list([
          for (final a in items)
            ListRow(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                RowText(fullName(a), lines: ['${date(a['onDate'])} at ${a['atTime']}']),
                const SizedBox(height: 6),
                Wrap(spacing: 8, children: [
                  OutlinedButton(onPressed: () => _post('/counsellor/appointments/${a['id']}/cancelled', null, reload), child: const Text('Cancel')),
                  FilledButton(onPressed: () => _post('/counsellor/appointments/${a['id']}/done', null, reload), child: const Text('Done')),
                ]),
              ]),
            ),
        ], 'No appointments booked'),
      ];
}

// ── Academic desk ────────────────────────────────────────────────────────

const _areas = {'planning': 'Planning', 'delivery': 'Delivery', 'engagement': 'Engagement', 'assessment': 'Assessment', 'management': 'Class management'};

class AcademicScreen extends StatefulWidget {
  const AcademicScreen({super.key, required this.api});
  final Api api;
  @override
  State<AcademicScreen> createState() => _AcademicScreenState();
}

class _AcademicScreenState extends State<AcademicScreen> {
  late final _tabs = {
    if (widget.api.can('marks.enter')) ...{'doubts': 'Questions', 'remedial': 'Support groups'},
    if (widget.api.can('exams.manage')) 'promotion': 'Promotion',
    'observations': 'Observations',
  };
  late String _tab = _tabs.keys.first;
  String _section = '', _subject = '', _below = '40';
  /// Students left out of a new support group.
  final _out = <String>{};
  Api get api => widget.api;

  Future<void> _send(Future<void> Function() change, Reload reload, {String? done}) async {
    await attempt(context, change, done: done);
    await reload();
  }

  Future<Json> _load() async {
    switch (_tab) {
      case 'doubts':
        return {'items': await api.get('/academic/doubts')};
      case 'remedial':
        return {
          'sections': await api.get('/academic/sections'),
          'groups': await api.get('/academic/remedial'),
          'suggest': _section.isEmpty || _subject.length < 2 ? null : await api.get('/academic/remedial/suggest', {'sectionId': _section, 'subject': _subject, 'threshold': _below}),
        };
      case 'promotion':
        return {'sections': await api.get('/academic/sections'), 'plan': _section.isEmpty ? null : await api.get('/academic/promotion', {'sectionId': _section})};
      default:
        return {'mine': await api.get('/academic/observations/me'), 'all': api.can('observation.manage') ? await api.get('/academic/observations') : const []};
    }
  }

  Widget _sectionPick(Json d) => Labelled(
        'Section',
        Pick(
          value: _section,
          options: {'': 'Choose a section', for (final s in rows(d['sections'])) '${s['id']}': '${s['label']}'},
          onChanged: (v) => setState(() {
            _section = v;
            _out.clear();
          }),
        ),
      );

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab $_section $_subject $_below'),
        title: 'Academic desk',
        load: _load,
        children: (context, d, reload) => [
          Tabs(items: _tabs, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ...switch (_tab) { 'doubts' => _doubts(d, reload), 'remedial' => _remedial(d, reload), 'promotion' => _promotion(d, reload), _ => _observations(d, reload) },
        ],
      );

  List<Widget> _doubts(Json d, Reload reload) => [
        _list([
          for (final q in rows(d['items']))
            ListRow(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                RowText('${q['question']}', lines: ['${q['subject']} · ${fullName(q)} · ${date(q['createdAt'])}']),
                const SizedBox(height: 6),
                FilledButton(
                  onPressed: () async {
                    final ok = await formSheet(
                      context,
                      title: 'Answer',
                      action: 'Send to parent',
                      note: '${q['question']}',
                      fields: const [F('answer', 'Answer', kind: Kind.lines)],
                      send: (v) => api.post('/academic/doubts/${q['id']}/answer', v),
                    );
                    if (ok) await reload();
                  },
                  child: const Text('Answer'),
                ),
              ]),
            ),
        ], 'No open questions'),
      ];

  List<Widget> _remedial(Json d, Reload reload) {
    final t = Tk.of(context);
    final sug = d['suggest'] as Json?;
    final items = rows(sug?['items']);
    final chosen = items.where((i) => !_out.contains('${i['studentId']}')).toList();
    return [
      CardBox(
        title: 'Who needs help? (from published marks)',
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          _sectionPick(d),
          Labelled(
            'Subject',
            SearchBox(
              hint: 'Maths',
              initial: _subject,
              onSearch: (v) => setState(() {
                _subject = v;
                _out.clear();
              }),
            ),
            hint: 'Press search after typing the subject.',
          ),
          Labelled('Below (percent)', Pick(value: _below, options: {for (final p in const [33, 35, 40, 50, 60, 70, 75]) '$p': '$p%'}, onChanged: (v) => setState(() => _below = v))),
          if (sug != null && items.isEmpty) Empty(sug['exam'] != null ? 'Nobody is below the line' : 'No published marks for this subject yet'),
          if (items.isNotEmpty) ...[
            Text('Latest paper: ${sug!['exam']}', style: inter(12.5, color: t.text2)),
            for (final i in items)
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                controlAffinity: ListTileControlAffinity.leading,
                value: !_out.contains('${i['studentId']}'),
                onChanged: (v) => setState(() => v == true ? _out.remove('${i['studentId']}') : _out.add('${i['studentId']}')),
                title: Text('${i['name']}', style: inter(14, weight: 600, color: t.text)),
                subtitle: Text('${i['marks']}/${i['maxMarks']} · ${i['percent']}%', style: inter(12.5, color: t.text2)),
              ),
            FilledButton(
              onPressed: chosen.isEmpty
                  ? null
                  : () async {
                      final ok = await formSheet(
                        context,
                        title: 'New support group',
                        action: 'Create and tell parents',
                        fields: [F('name', 'Name', hint: '$_subject support'), const F('meets', 'When it meets', optional: true, hint: 'Tue 3:30')],
                        send: (v) => api.post('/academic/remedial', {
                          'meets': '',
                          ...v,
                          'subject': _subject,
                          'sectionId': _section,
                          'threshold': int.parse(_below),
                          'studentIds': [for (final c in chosen) c['studentId']],
                        }),
                      );
                      if (!ok || !context.mounted) return;
                      _out.clear();
                      say(context, 'Group created. The parents have been told.');
                      await reload();
                    },
              child: Text('Make a group of ${chosen.length}'),
            ),
          ],
        ]),
      ),
      const Heading('My support groups'),
      _list([
        for (final g in rows(d['groups'])) ListRow(child: RowText('${g['name']}', lines: ['${g['subject']} · ${g['members']} students${'${g['meets'] ?? ''}'.isNotEmpty ? ' · ${g['meets']}' : ''}'])),
      ], 'No groups yet'),
    ];
  }

  List<Widget> _promotion(Json d, Reload reload) {
    final plan = d['plan'] as Json?;
    final rules = plan?['rules'] as Json?;
    final items = rows(plan?['items']);
    return [
      _sectionPick(d),
      if (plan != null) ...[
        Note(
          'A suggestion is only a suggestion. A hold needs your reason, and the parent is not told automatically, so speak to the family first. Held back: ${rules!['minAttendance']}% attendance or 3 failed papers (below ${rules['passPercent']}%).',
          title: 'Year ${plan['year']}',
        ),
        _gap,
        Stats([('Decided', '${plan['decided']} of ${items.length}')]),
        _gap,
        _list([
          for (final i in items)
            ListRow(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                RowText('${i['name']}', lines: ['Attendance ${i['attendancePercent'] ?? '—'}% · average ${i['averagePercent'] ?? '—'}% · ${i['failedPapers']} failed papers${i['remark'] != null ? ' · ${i['remark']}' : ''}']),
                const SizedBox(height: 6),
                Wrap(spacing: 6, runSpacing: 4, children: [
                  Pill('${i['suggestion']}', tone: switch (i['suggestion']) { 'promote' => PillTone.ok, 'review' => PillTone.warn, _ => PillTone.bad }),
                  if (i['decision'] != null) Pill(i['decision'] == 'promote' ? 'Promoted' : 'Held back', tone: i['decision'] == 'promote' ? PillTone.ok : PillTone.bad),
                ]),
                Wrap(spacing: 8, children: [
                  OutlinedButton(onPressed: () => _send(() => api.put('/academic/promotion/${i['studentId']}', {'decision': 'promote'}), reload), child: const Text('Promote')),
                  TextButton(
                    onPressed: () async {
                      final ok = await formSheet(
                        context,
                        title: 'Hold back ${i['name']}',
                        fields: const [F('remark', 'Reason', kind: Kind.lines)],
                        send: (v) => api.put('/academic/promotion/${i['studentId']}', {'decision': 'hold', ...v}),
                      );
                      if (ok) await reload();
                    },
                    child: const Text('Hold back'),
                  ),
                ]),
              ]),
            ),
        ], 'No students in this section'),
      ],
    ];
  }

  Future<void> _observe(Reload reload) async {
    final List<Json> staff;
    try {
      staff = rows(await api.get('/academic/staff'));
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
      return;
    }
    if (!mounted) return;
    const marks = {'1': '1', '2': '2', '3': '3', '4': '4'};
    final ok = await formSheet(
      context,
      title: 'Class observation',
      fields: [
        F('teacherId', 'Teacher', kind: Kind.select, options: {for (final s in staff) '${s['id']}': '${s['name']}'}),
        const F('subject', 'Subject', optional: true),
        F('observedOn', 'Date', kind: Kind.date, initial: isoDay(DateTime.now())),
        for (final a in _areas.entries) F(a.key, '${a.value} (1 to 4)', kind: Kind.select, options: marks, initial: '3'),
        const F('strengths', 'Strengths', kind: Kind.lines, optional: true),
        const F('nextSteps', 'Next steps', kind: Kind.lines, optional: true),
      ],
      send: (v) => api.post('/academic/observations', {
        'teacherId': v['teacherId'],
        'subject': v['subject'] ?? '',
        'observedOn': v['observedOn'],
        'strengths': v['strengths'] ?? '',
        'nextSteps': v['nextSteps'] ?? '',
        'ratings': {for (final k in _areas.keys) k: int.parse('${v[k]}')},
      }),
    );
    if (ok) await reload();
  }

  List<Widget> _observations(Json d, Reload reload) => [
        if (api.can('observation.manage')) ...[
          FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('New observation'), onPressed: () => _observe(reload)),
          const Heading('Written by us'),
          _list([
            for (final o in rows(d['all']))
              ListRow(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  RowText('${o['teacherName']} · ${'${o['subject'] ?? ''}'.isEmpty ? 'Class' : o['subject']}', lines: ['${date(o['observedOn'])} · overall ${o['overall']}/4']),
                  const SizedBox(height: 6),
                  if (o['status'] == 'draft')
                    FilledButton(onPressed: () => _send(() => api.post('/academic/observations/${o['id']}/share'), reload, done: 'Shared with the teacher'), child: const Text('Share with teacher'))
                  else
                    const Pill('Shared', tone: PillTone.ok),
                ]),
              ),
          ], 'No observations yet'),
        ],
        const Heading('Shared with me'),
        _list([
          for (final o in rows(d['mine']))
            ListRow(
              child: RowText('${'${o['subject'] ?? ''}'.isEmpty ? 'Class' : o['subject']} · ${date(o['observedOn'])} · overall ${o['overall']}/4',
                  lines: ['Strengths: ${'${o['strengths'] ?? ''}'.isEmpty ? '—' : o['strengths']} · Next: ${'${o['nextSteps'] ?? ''}'.isEmpty ? '—' : o['nextSteps']}']),
            ),
        ], 'Nothing shared with you'),
      ];
}
