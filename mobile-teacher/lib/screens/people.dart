import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Messages with parents, staff leave and the staff desk, as the web app shows
/// them on a phone.

// ── Messages ─────────────────────────────────────────────────────────────

class MessagesScreen extends StatefulWidget {
  const MessagesScreen({super.key, required this.api});
  final Api api;
  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
  String _q = '';

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        key: ValueKey(_q),
        title: 'Messages',
        load: () async => rows(await widget.api.get('/messages/threads', {'q': _q})),
        children: (context, threads, reload) {
          final t = Tk.of(context);
          return [
            Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text('Conversations with parents', style: inter(12.5, color: t.text2))),
            SearchBox(hint: 'Find a student to write to their parents', initial: _q, onSearch: (v) => setState(() => _q = v)),
            const SizedBox(height: 12),
            if (threads.isEmpty)
              Empty(_q.isEmpty ? 'No conversations yet. Search for a student above to start one.' : 'No student found. Only students of your own class appear here.')
            else
              CardBox(
                pad: false,
                child: RowList([
                  for (final x in threads)
                    ListRow(
                      leading: Avatar('${x['name']}'),
                      trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                        if (numberOf(x['unread']) > 0) Pill('${x['unread']}', tone: PillTone.bad),
                        Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
                      ]),
                      onTap: () async {
                        await push(context, ChatScreen(api: widget.api, studentId: '${x['studentId']}'));
                        await reload();
                      },
                      child: RowText('${x['name']} · ${x['sectionLabel']}', titleLines: 1, lines: [x['lastBody'] == null ? 'No messages yet' : '${timeAgo(x['lastAt'])} · ${'${x['lastBody']}'.replaceAll('\n', ' ')}']),
                    ),
                ]),
              ),
          ];
        },
      );
}

class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key, required this.api, required this.studentId});
  final Api api;
  final String studentId;
  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final _text = TextEditingController();
  Timer? _poll;
  bool _busy = false;
  final _reload = ValueNotifier<Reload?>(null);

  String get _path => '/messages/students/${widget.studentId}';

  @override
  void initState() {
    super.initState();
    // New replies show up without pulling, as on the web.
    _poll = Timer.periodic(const Duration(seconds: 15), (_) {
      _reload.value?.call();
    });
  }

  @override
  void dispose() {
    _poll?.cancel();
    _text.dispose();
    _reload.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final body = _text.text.trim();
    if (body.isEmpty || _busy) return;
    setState(() => _busy = true);
    if (await attempt(context, () => widget.api.post(_path, {'body': body}))) {
      _text.clear();
      await _reload.value?.call();
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Messages',
        load: () async => await widget.api.get(_path) as Json,
        footer: (reload) {
          final t = Tk.of(context);
          return Container(
            padding: EdgeInsets.fromLTRB(12, 8, 12, 8 + (MediaQuery.viewInsetsOf(context).bottom > 0 ? 0 : MediaQuery.paddingOf(context).bottom)),
            decoration: BoxDecoration(color: t.surface, border: Border(top: BorderSide(color: t.border))),
            child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Expanded(child: TextField(controller: _text, minLines: 1, maxLines: 4, style: inter(16, color: t.text), decoration: const InputDecoration(hintText: 'Write a message'))),
              const SizedBox(width: 8),
              IconButton.filled(tooltip: 'Send', onPressed: _busy ? null : _send, icon: const Icon(Icons.send_rounded)),
            ]),
          );
        },
        children: (context, d, reload) {
          _reload.value = reload;
          final t = Tk.of(context);
          final student = d['student'] as Json? ?? const {};
          final items = rows(d['items']);
          final me = (widget.api.me?['user'] as Map?)?['id'];
          return [
            Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text('${student['name']} · Parents · ${student['sectionLabel']}', style: inter(12.5, color: t.text2))),
            if (items.isEmpty) const Empty('No messages yet. Write the first message below.'),
            for (final m in items)
              () {
                final own = m['senderId'] == me;
                return Align(
                  alignment: own ? Alignment.centerRight : Alignment.centerLeft,
                  child: ConstrainedBox(
                    constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.8),
                    child: Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Column(crossAxisAlignment: own ? CrossAxisAlignment.end : CrossAxisAlignment.start, children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 9),
                          decoration: BoxDecoration(color: own ? t.brand : t.surface, borderRadius: BorderRadius.circular(14), border: Border.all(color: own ? t.brand : t.border)),
                          child: Text('${m['body']}', style: inter(14, color: own ? Colors.white : t.text, height: 1.4)),
                        ),
                        Text('${own ? '' : '${m['senderName'] ?? 'Removed user'} · '}${dateTime(m['createdAt'])}', style: inter(11, color: t.text3)),
                      ]),
                    ),
                  ),
                );
              }(),
          ];
        },
      );
}

// ── Staff leave ──────────────────────────────────────────────────────────

String _range(Json l) => l['fromDate'] == l['toDate'] ? date(l['fromDate']) : '${date(l['fromDate'])} – ${date(l['toDate'])}';

PillTone _leaveTone(String s) => switch (s) { 'approved' => PillTone.ok, 'rejected' => PillTone.bad, 'pending' => PillTone.warn, _ => PillTone.plain };

class HrScreen extends StatefulWidget {
  const HrScreen({super.key, required this.api});
  final Api api;
  @override
  State<HrScreen> createState() => _HrScreenState();
}

class _HrScreenState extends State<HrScreen> {
  String _tab = 'mine';
  String _day = isoDay(DateTime.now());
  final _edits = <String, String>{};

  Api get api => widget.api;

  Widget _leave(BuildContext context, Json l, String title, List<Widget> actions) => ListRow(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          RowText(title, lines: ['${l['reason']}', if (l['decisionNote'] != null) 'Note: ${l['decisionNote']}']),
          const SizedBox(height: 6),
          Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Pill('${l['kind']}'),
            Pill('${l['status']}', tone: _leaveTone('${l['status']}')),
            if (l['decidedByName'] != null) Text('by ${l['decidedByName']}', style: inter(11.5, color: Tk.of(context).text3)),
            ...actions,
          ]),
        ]),
      );

  Future<void> _apply(Reload reload) async {
    final today = isoDay(DateTime.now());
    final ok = await formSheet(
      context,
      title: 'Apply for leave',
      action: 'Send request',
      fields: [
        const F('kind', 'Type', kind: Kind.select, options: {'casual': 'Casual', 'sick': 'Sick', 'other': 'Other'}),
        F('fromDate', 'First day', kind: Kind.date, initial: today),
        F('toDate', 'Last day', kind: Kind.date, initial: today),
        const F('reason', 'Reason', kind: Kind.lines),
      ],
      send: (v) => api.post('/hr/leaves', v),
    );
    if (ok) await reload();
  }

  @override
  Widget build(BuildContext context) {
    final manage = api.can('hr.manage');
    return LoadPage<dynamic>(
      key: ValueKey((_tab, _day)),
      title: 'Staff leave',
      load: () async => _tab == 'mine'
          ? await api.get('/hr/me')
          : _tab == 'requests'
              ? await api.get('/hr/leaves')
              : await api.get('/hr/attendance', {'date': _day}),
      children: (context, d, reload) {
        final t = Tk.of(context);
        Future<void> run(Future<dynamic> Function() send, String done) async {
          await attempt(context, send, done: done);
          await reload();
        }

        final out = <Widget>[
          Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text(manage ? 'Leave and staff attendance' : 'My leave and attendance', style: inter(12.5, color: t.text2))),
          if (manage) Tabs(items: const {'mine': 'Mine', 'requests': 'Requests', 'attendance': 'Attendance'}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
        ];
        if (_tab == 'mine') {
          final att = rows((d as Json)['attendance']);
          final leaves = rows(d['leaves']);
          int count(String s) => att.where((a) => a['status'] == s).length;
          out.addAll([
            Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
              Text('This month:', style: inter(12.5, color: t.text2)),
              Pill('${count('P')} present', tone: PillTone.ok),
              Pill('${count('A')} absent', tone: PillTone.bad),
              Pill('${count('L')} late', tone: PillTone.warn),
              Pill('${count('H')} half day', tone: PillTone.info),
            ]),
            const SizedBox(height: 10),
            FilledButton.icon(icon: const Icon(Icons.edit_calendar_outlined, size: 18), label: const Text('Apply for leave'), onPressed: () => _apply(reload)),
            const SizedBox(height: 10),
            if (leaves.isEmpty)
              const Empty('No leave requests')
            else
              CardBox(
                pad: false,
                child: RowList([
                  for (final l in leaves)
                    _leave(context, l, _range(l), [
                      if (l['status'] == 'pending') TextButton(onPressed: () => run(() => api.post('/hr/leaves/${l['id']}/cancel'), 'Request cancelled'), child: const Text('Cancel')),
                    ]),
                ]),
              ),
          ]);
        } else if (_tab == 'requests') {
          final list = rows(d);
          final me = (api.me?['user'] as Map?)?['id'];
          out.add(list.isEmpty
              ? const Empty('No requests from staff')
              : CardBox(
                  pad: false,
                  child: RowList([
                    for (final l in list)
                      _leave(context, l, '${l['name']} · ${_range(l)}', [
                        if (l['status'] == 'pending' && l['userId'] != me) ...[
                          TextButton(onPressed: () => run(() => api.post('/hr/leaves/${l['id']}/decide', {'decision': 'rejected'}), 'Leave rejected'), child: const Text('Reject')),
                          FilledButton(onPressed: () => run(() => api.post('/hr/leaves/${l['id']}/decide', {'decision': 'approved'}), 'Leave approved'), child: const Text('Approve')),
                        ],
                      ]),
                  ]),
                ));
        } else {
          final staff = rows((d as Json)['staff']);
          final unmarked = staff.where((s) => s['status'] == null && !_edits.containsKey('${s['id']}') && s['onLeave'] != true).toList();
          out.addAll([
            DateBox(
              value: _day,
              onChanged: (v) {
                if (v.compareTo(isoDay(DateTime.now())) <= 0) {
                  setState(() {
                    _day = v;
                    _edits.clear();
                  });
                }
              },
            ),
            const SizedBox(height: 8),
            Row(children: [
              if (unmarked.isNotEmpty) ...[
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => setState(() {
                      for (final s in unmarked) {
                        _edits['${s['id']}'] = 'P';
                      }
                    }),
                    child: const Text('Mark rest present'),
                  ),
                ),
                const SizedBox(width: 8),
              ],
              Expanded(
                child: FilledButton(
                  onPressed: _edits.isEmpty
                      ? null
                      : () async {
                          final ok = await attempt(context, () => api.put('/hr/attendance', {'date': _day, 'entries': [for (final e in _edits.entries) {'userId': e.key, 'status': e.value}]}), done: 'Staff attendance saved');
                          if (!ok) return;
                          _edits.clear();
                          await reload();
                        },
                  child: Text('Save${_edits.isEmpty ? '' : ' (${_edits.length})'}'),
                ),
              ),
            ]),
            const SizedBox(height: 10),
            CardBox(
              pad: false,
              child: RowList([
                for (final s in staff)
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${s['name']}', style: inter(14.5, weight: 700, color: t.text)),
                      Text('${s['designation'] ?? ''}${s['onLeave'] == true ? ' · On approved leave' : ''}', style: inter(11.5, color: t.text2)),
                      const SizedBox(height: 8),
                      MarkToggle(value: _edits['${s['id']}'] ?? s['status'] as String?, onPick: (v) => setState(() => _edits['${s['id']}'] = v)),
                    ]),
                  ),
              ]),
            ),
          ]);
        }
        return out;
      },
    );
  }
}

// ── Staff desk ───────────────────────────────────────────────────────────

class StaffDeskScreen extends StatefulWidget {
  const StaffDeskScreen({super.key, required this.api});
  final Api api;
  @override
  State<StaffDeskScreen> createState() => _StaffDeskScreenState();
}

class _StaffDeskScreenState extends State<StaffDeskScreen> {
  String _tab = 'me';
  Api get api => widget.api;

  Future<(dynamic, dynamic, dynamic)> _load() async => switch (_tab) {
        'documents' => (await api.get('/hr/documents'), null, null),
        'appraisals' => (await api.get('/hr/appraisals'), null, null),
        'claims' => (await api.get('/hr/claims'), null, null),
        _ => (await api.get('/hr/claims/me'), await api.get('/hr/training/me'), await api.get('/hr/appraisals/me')),
      };

  Future<Map<String, String>> _staff() async {
    final r = await api.get('/users', {'pageSize': '200'});
    return {for (final u in rows(r is Map ? r['items'] : r)) '${u['id']}': '${u['name']}'};
  }

  @override
  Widget build(BuildContext context) => LoadPage<(dynamic, dynamic, dynamic)>(
        key: ValueKey(_tab),
        title: 'Staff desk',
        load: _load,
        children: (context, data, reload) {
          final t = Tk.of(context);
          Future<void> run(Future<dynamic> Function() send, [String? done]) async {
            await attempt(context, send, done: done);
            await reload();
          }

          Future<void> form(String title, List<F> fields, Future<void> Function(Map<String, Object?>) send) async {
            if (await formSheet(context, title: title, fields: fields, send: send)) await reload();
          }

          final out = <Widget>[
            if (api.can('hr.manage')) Tabs(items: const {'me': 'My desk', 'documents': 'Documents', 'appraisals': 'Appraisals', 'claims': 'Claims'}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ];
          if (_tab == 'me') {
            final claims = data.$1 as Json;
            final training = data.$2 as Json;
            for (final a in rows(data.$3)) {
              out.addAll([
                CardBox(
                  title: 'Appraisal · ${a['period']}',
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    for (final g in rows(a['goals'])) Detail('${g['title']}', '${g['rating']}/5'),
                    Detail('Overall', '${a['overall'] ?? '—'}'),
                    Detail('Status', '${a['status']}'),
                    if (a['teacherComment'] != null) Text('Your comment: ${a['teacherComment']}', style: inter(12.5, color: t.text2)),
                    if (a['status'] == 'shared')
                      OutlinedButton(
                        onPressed: () => form('Your comment', [F('comment', 'Comment', kind: Kind.lines, initial: a['teacherComment'])], (v) => api.post('/hr/appraisals/${a['id']}/comment', v)),
                        child: Text(a['teacherComment'] == null ? 'Add comment' : 'Edit comment'),
                      ),
                  ]),
                ),
                const SizedBox(height: 12),
              ]);
            }
            final done = numberOf(training['doneHours']), target = numberOf(training['targetHours']);
            out.addAll([
              CardBox(
                title: 'Training this year',
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text('$done of $target hours · ${training['leftHours']} left (CBSE)', style: inter(13.5, weight: 600, color: t.text)),
                  const SizedBox(height: 8),
                  Meter(target == 0 ? 0 : 100 * done / target),
                  for (final c in rows(training['items']))
                    Row(children: [
                      Expanded(child: Text('${c['title']} · ${c['hours']} h', style: inter(13, color: t.text))),
                      c['status'] == 'done'
                          ? const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Pill('Done', tone: PillTone.ok))
                          : TextButton(onPressed: () => run(() => api.post('/hr/training/${c['id']}/complete')), child: const Text('Mark done')),
                    ]),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.add, size: 18),
                    label: const Text('Add course'),
                    onPressed: () => form('Add a course', const [F('title', 'Course'), F('hours', 'Hours', kind: Kind.number), F('done', 'Already done', kind: Kind.check)], (v) => api.post('/hr/training', v)),
                  ),
                ]),
              ),
              const SizedBox(height: 12),
              Stats([('Paid with salary', rupees(claims['paidPaise'])), ('Pending', rupees(claims['pendingPaise']))]),
              const SizedBox(height: 8),
              FilledButton.icon(
                icon: const Icon(Icons.add, size: 18),
                label: const Text('New claim'),
                onPressed: () => form(
                  'New expense claim',
                  [
                    const F('kind', 'Type', kind: Kind.select, options: {'Local travel': 'Local travel', 'Materials': 'Materials', 'Food': 'Food', 'Other': 'Other'}),
                    const F('purpose', 'Purpose'),
                    F('amountPaise', 'Amount ₹', kind: Kind.money, hint: 'Local travel above ${rupees(claims['travelLimitPaise'])} needs the Principal.'),
                  ],
                  (v) => api.post('/hr/claims', v),
                ),
              ),
              const Heading('Expense claims'),
              if (rows(claims['items']).isEmpty) const Empty('No claims yet'),
              for (final c in rows(claims['items']))
                Item(
                  title: '${c['purpose']}',
                  subtitle: '${c['kind']} · ${date(c['claimDate'])} · ${rupees(c['amountPaise'])}',
                  trailing: Pill('${c['status']}', tone: _leaveTone('${c['status']}')),
                ),
            ]);
          } else if (_tab == 'documents') {
            final d = data.$1 as Json;
            final due = numberOf(d['expired']).toInt() + numberOf(d['soon']).toInt();
            final blocked = (d['blocked'] as List? ?? const []);
            out.addAll([
              Stats([('Expired', '${d['expired']}'), ('< 30 days', '${d['soon']}'), ('< 90 days', '${d['later']}')]),
              if (blocked.isNotEmpty) Note('${blocked.join(', ')} — a document has expired. Do not assign duty until it is renewed.', title: 'Blocked from duty', tone: Tone.bad),
              const SizedBox(height: 8),
              Row(children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () async {
                      final staff = await _staff();
                      await form('Add document', [F('userId', 'Staff member', kind: Kind.select, options: staff), const F('kind', 'Document', hint: 'Police verification'), const F('expiresOn', 'Expires on', kind: Kind.date)], (v) => api.post('/hr/documents', v));
                    },
                    child: const Text('Add document'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(child: FilledButton(onPressed: due == 0 ? null : () => run(() => api.post('/hr/documents/remind'), 'Staff reminded'), child: Text('Remind $due'))),
              ]),
              const SizedBox(height: 10),
              if (rows(d['items']).isEmpty) const Empty('Nothing expiring in 90 days'),
              for (final x in rows(d['items']))
                Item(
                  title: '${x['kind']}',
                  subtitle: '${x['name']} · ${date(x['expiresOn'])}',
                  trailing: Pill(x['state'] == 'expired' ? 'Expired' : '${x['daysLeft']} d', tone: switch (x['state']) { 'expired' => PillTone.bad, 'soon' => PillTone.warn, _ => PillTone.info }),
                ),
            ]);
          } else if (_tab == 'appraisals') {
            final list = rows(data.$1);
            out.addAll([
              FilledButton.icon(
                icon: const Icon(Icons.add, size: 18),
                label: const Text('New appraisal'),
                onPressed: () async {
                  final staff = await _staff();
                  const ratings = {'1': '1', '2': '2', '3': '3', '4': '4', '5': '5'};
                  await form('New appraisal', [
                    F('userId', 'Staff member', kind: Kind.select, options: staff),
                    const F('period', 'Period', hint: 'Mid-year 2026-27'),
                    const F('g1', 'Goal 1'),
                    const F('r1', 'Rating 1', kind: Kind.select, options: ratings),
                    const F('g2', 'Goal 2', optional: true),
                    const F('r2', 'Rating 2', kind: Kind.select, options: ratings),
                  ], (v) => api.put('/hr/appraisals', {
                        'userId': v['userId'],
                        'period': v['period'],
                        'goals': [
                          {'title': v['g1'], 'rating': int.parse('${v['r1']}')},
                          if (v['g2'] != null) {'title': v['g2'], 'rating': int.parse('${v['r2']}')},
                        ],
                      }));
                },
              ),
              const SizedBox(height: 10),
              if (list.isEmpty) const Empty('No appraisals yet'),
              if (list.isNotEmpty)
                CardBox(
                  pad: false,
                  child: RowList([
                    for (final a in list)
                      ListRow(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          RowText('${a['name']} · ${a['period']}', lines: ['Overall ${a['overall'] ?? '—'}${a['teacherComment'] == null ? '' : ' · “${a['teacherComment']}”'}']),
                          Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                            Pill('${a['status']}', tone: a['status'] == 'signed' ? PillTone.ok : a['status'] == 'shared' ? PillTone.info : PillTone.plain),
                            if (a['status'] == 'draft') TextButton(onPressed: () => run(() => api.post('/hr/appraisals/${a['id']}/share'), 'Shared for comments'), child: const Text('Share for comments')),
                            if (a['status'] == 'shared') TextButton(onPressed: () => run(() => api.post('/hr/appraisals/${a['id']}/sign'), 'Signed off'), child: const Text('Sign off')),
                          ]),
                        ]),
                      ),
                  ]),
                ),
            ]);
          } else {
            final list = rows(data.$1);
            out.addAll([
              const Heading('Claims to decide'),
              if (list.isEmpty) const Empty('Nothing waiting'),
              if (list.isNotEmpty)
                CardBox(
                  pad: false,
                  child: RowList([
                    for (final c in list)
                      ListRow(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          RowText('${c['name']} · ${rupees(c['amountPaise'])}', lines: ['${c['purpose']} · ${c['kind']} · ${date(c['claimDate'])}']),
                          Wrap(spacing: 8, children: [
                            OutlinedButton(onPressed: () => run(() => api.post('/hr/claims/${c['id']}/decide', {'decision': 'rejected'}), 'Rejected'), child: const Text('Reject')),
                            FilledButton(onPressed: () => run(() => api.post('/hr/claims/${c['id']}/decide', {'decision': 'approved'}), 'Approved. It goes with the next salary.'), child: const Text('Approve')),
                          ]),
                        ]),
                      ),
                  ]),
                ),
            ]);
          }
          return out;
        },
      );
}
