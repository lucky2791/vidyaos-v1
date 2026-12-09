import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact.dart';

/// Camel case from the server, snake case from older raw queries: take whichever is there.
dynamic pick(Json? m, String camel, String snake) => m == null ? null : (m[camel] ?? m[snake]);

// ── Attendance of the whole school today ─────────────────────────────────

class AttendanceScreen extends StatelessWidget {
  const AttendanceScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return LoadPage<Json>(
      title: 'Attendance',
      load: () async => await api.get('/dashboard') as Json,
      children: (context, d, reload) {
        final a = d['attendance'] as Json?;
        if (a == null) return const [Empty('You cannot see attendance.')];
        final sections = rows(a['sections']);
        final low = rows(a['lowAttendance']);
        return [
          if (a['holiday'] != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Note('School is closed today for ${a['holiday']}.')),
          Stats([
            ('Present today', a['presentPercent'] == null ? '—' : '${a['presentPercent']}%'),
            ('Sections done', '${a['sectionsMarked']} of ${a['sectionsTotal']}'),
            ('Students marked', '${a['studentsMarked']} of ${a['studentsTotal']}'),
          ]),
          const Heading('Sections today'),
          for (final s in sections)
            () {
              final total = numberOf(s['total']).toInt(), marked = numberOf(s['marked']).toInt();
              final done = total > 0 && marked >= total;
              return Item(
                leading: const Icon(Icons.groups_outlined),
                title: '${s['className']}-${s['name']}',
                subtitle: done ? '${s['present']} of $total present' : marked > 0 ? '$marked of $total marked' : '$total students · not marked',
                trailing: Tag(done ? 'Done' : 'Pending', tone: done ? Tone.ok : Tone.warn),
              );
            }(),
          if (low.isNotEmpty) Heading('Low attendance (under ${a['lowThreshold']}%)'),
          for (final s in low)
            Item(
              leading: Icon(Icons.warning_amber_rounded, color: t.warn),
              title: '${s['name'] ?? '${s['firstName'] ?? ''} ${s['lastName'] ?? ''}'}'.trim(),
              subtitle: '${s['className'] ?? s['sectionLabel'] ?? ''}',
              trailing: Tag('${s['percent']}%', tone: Tone.bad),
            ),
        ];
      },
    );
  }
}

// ── Fees ─────────────────────────────────────────────────────────────────

class FeesScreen extends StatelessWidget {
  const FeesScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Fees',
        load: () async => await api.get('/dashboard') as Json,
        children: (context, d, reload) {
          final f = d['fees'] as Json?;
          if (f == null) return const [Empty('You cannot see fees.')];
          String paise(String camel, String snake) => rupees(pick(f, camel, snake));
          final defaulters = rows(f['defaulters']);
          final recent = rows(f['recent']);
          final monthly = rows(f['monthly']);
          return [
            Stats([
              ('Collected today', paise('collectedTodayPaise', 'collected_today_paise')),
              ('Collected this month', paise('collectedMonthPaise', 'collected_month_paise')),
              ('Outstanding', paise('outstandingPaise', 'outstanding_paise')),
              ('Overdue', paise('overduePaise', 'overdue_paise')),
            ]),
            if (monthly.isNotEmpty) ...[
              const Heading('Last 6 months'),
              CardBox(
                child: Column(children: [
                  for (final m in monthly)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(children: [
                        SizedBox(width: 44, child: Text('${m['label']}', style: inter(12.5, color: Tk.of(context).text2))),
                        Expanded(child: Text(rupees(pick(m, 'collectedPaise', 'collected_paise')), style: inter(14, weight: 650, color: Tk.of(context).text))),
                      ]),
                    ),
                ]),
              ),
            ],
            if (defaulters.isNotEmpty) const Heading('Overdue the most'),
            for (final s in defaulters)
              Item(
                leading: const Icon(Icons.person_outline),
                title: '${s['name'] ?? '${s['firstName'] ?? ''} ${s['lastName'] ?? ''}'}'.trim(),
                subtitle: '${s['className'] ?? ''}${s['sectionName'] == null ? '' : '-${s['sectionName']}'}',
                trailing: Tag(rupees(s['duePaise']), tone: Tone.bad),
              ),
            const Heading('Recent payments'),
            if (recent.isEmpty) const Empty('No payments yet.'),
            for (final p in recent)
              Item(
                leading: const Icon(Icons.receipt_long_outlined),
                title: '${p['receiptNo'] ?? 'Payment'} · ${rupees(p['amountPaise'])}',
                subtitle: '${p['method'] ?? ''} · ${dateTime(p['paidAt'])}',
              ),
          ];
        },
      );
}

// ── Students ─────────────────────────────────────────────────────────────

class StudentsScreen extends StatefulWidget {
  const StudentsScreen({super.key, required this.api});
  final Api api;

  @override
  State<StudentsScreen> createState() => _StudentsScreenState();
}

class _StudentsScreenState extends State<StudentsScreen> {
  final _q = TextEditingController();
  String _search = '';

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return LoadPage<Json>(
      key: ValueKey(_search),
      title: 'Students',
      load: () async => await widget.api.get('/students', {'pageSize': '40', if (_search.isNotEmpty) 'q': _search}) as Json,
      children: (context, d, reload) {
        final list = rows(d['items']);
        return [
          TextField(
            controller: _q,
            style: inter(16, color: t.text),
            textInputAction: TextInputAction.search,
            onSubmitted: (v) => setState(() => _search = v.trim()),
            decoration: InputDecoration(
              hintText: 'Search by name or admission number',
              prefixIcon: const Icon(Icons.search),
              suffixIcon: _search.isEmpty ? null : IconButton(icon: const Icon(Icons.close), onPressed: () => setState(() { _q.clear(); _search = ''; })),
            ),
          ),
          const SizedBox(height: 8),
          Padding(padding: const EdgeInsets.only(left: 2, bottom: 8), child: Text('${d['total']} students', style: inter(12.5, color: t.text2))),
          if (list.isEmpty) const Empty('No student found.'),
          for (final s in list)
            Item(
              leading: Avatar('${s['firstName']} ${s['lastName']}'),
              title: '${s['firstName']} ${s['lastName']}',
              subtitle: '${s['className'] ?? ''}${s['sectionName'] == null ? '' : '-${s['sectionName']}'} · Adm ${s['admissionNo']}${s['rollNo'] == null ? '' : ' · Roll ${s['rollNo']}'}',
              trailing: s['status'] == 'active' ? null : Tag('${s['status']}'),
            ),
        ];
      },
    );
  }
}

// ── Leave approvals: students and staff ──────────────────────────────────

class ApprovalsScreen extends StatefulWidget {
  const ApprovalsScreen({super.key, required this.api});
  final Api api;

  @override
  State<ApprovalsScreen> createState() => _ApprovalsScreenState();
}

class _ApprovalsScreenState extends State<ApprovalsScreen> {
  int _tab = 0;

  Future<void> _decide(BuildContext context, String path, String decision, Reload reload) async {
    final note = await showDialog<String>(context: context, builder: (c) => _NoteDialog(approve: decision == 'approved'));
    if (note == null || !context.mounted) return;
    await attempt(context, () => widget.api.post(path, {'decision': decision, 'note': note}), done: 'Leave $decision');
    await reload();
  }

  @override
  Widget build(BuildContext context) {
    final api = widget.api;
    final t = Tk.of(context);
    return LoadPage<List<Json>>(
      key: ValueKey(_tab),
      title: 'Leave requests',
      load: () async {
        if (_tab == 0) return rows((await api.get('/leaves', {'status': 'pending', 'pageSize': '50'}) as Json)['items']);
        return rows(await api.get('/hr/leaves')).where((l) => l['status'] == 'pending').toList();
      },
      children: (context, list, reload) => [
        Segmented(value: _tab, labels: const ['Student leave', 'Staff leave'], onChanged: (i) => setState(() => _tab = i)),
        const SizedBox(height: 12),
        if (list.isEmpty) const Empty('Nothing is waiting for you.'),
        for (final l in list)
          CardBox(
            margin: const EdgeInsets.only(bottom: 10),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(_tab == 0 ? '${l['firstName']} ${l['lastName']} · ${l['sectionLabel']}' : '${l['name']}${l['designation'] == null ? '' : ' · ${l['designation']}'}',
                  style: display(15, weight: 700, color: t.text)),
              const SizedBox(height: 2),
              Text(l['fromDate'] == l['toDate'] ? date(l['fromDate']) : '${date(l['fromDate'])} to ${date(l['toDate'])}${_tab == 1 ? ' · ${l['kind']}' : ''}', style: inter(12.5, color: t.text2)),
              const SizedBox(height: 6),
              Text('${l['reason']}', style: inter(13.5, color: t.text)),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _decide(context, _tab == 0 ? '/leaves/${l['id']}/decide' : '/hr/leaves/${l['id']}/decide', 'rejected', reload),
                    child: const Text('Reject'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton(
                    onPressed: () => _decide(context, _tab == 0 ? '/leaves/${l['id']}/decide' : '/hr/leaves/${l['id']}/decide', 'approved', reload),
                    child: const Text('Approve'),
                  ),
                ),
              ]),
            ]),
          ),
      ],
    );
  }
}

// ── Publish a circular ───────────────────────────────────────────────────

class PublishScreen extends StatelessWidget {
  const PublishScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Circulars',
        load: () async => await api.get('/circulars', {'pageSize': '30'}) as Json,
        actions: [
          Builder(
            builder: (context) => IconButton(
              tooltip: 'New circular',
              icon: Icon(Icons.add_circle_outline, color: Tk.of(context).brand),
              onPressed: () async {
                final sent = await askForm(
                  context,
                  title: 'New circular',
                  fields: const [
                    Field('title', 'Title'),
                    Field('body', 'Message', lines: 6),
                    Field('audience', 'Send to', options: ['all', 'parents', 'staff'], initial: 'all'),
                    Field('priority', 'Priority', options: ['normal', 'important', 'urgent'], initial: 'normal'),
                  ],
                  action: 'Publish',
                  send: (v) => api.post('/circulars', {'title': v['title'], 'body': v['body'], 'audience': v['audience'], 'priority': v['priority']}),
                );
                if (sent && context.mounted) say(context, 'Circular published. Pull down to refresh.');
              },
            ),
          ),
        ],
        children: (context, d, reload) {
          final list = rows(d['items']);
          return [
            if (list.isEmpty) const Empty('No circulars yet. Tap + to publish one.'),
            for (final c in list)
              Item(
                leading: const Icon(Icons.campaign_outlined),
                title: '${c['title']}',
                subtitle: '${timeAgo(c['publishedAt'])} · ${c['preview'] ?? ''}',
                trailing: c['priority'] == 'normal' ? null : Tag('${c['priority']}', tone: c['priority'] == 'urgent' ? Tone.bad : Tone.warn),
                onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => CircularScreen(api: api, id: c['id'] as String))),
              ),
          ];
        },
      );
}

/// Asks for the optional note. Owns its controller, so it is freed only once the dialog is gone.
class _NoteDialog extends StatefulWidget {
  const _NoteDialog({required this.approve});
  final bool approve;
  @override
  State<_NoteDialog> createState() => _NoteDialogState();
}

class _NoteDialogState extends State<_NoteDialog> {
  final _note = TextEditingController();

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(widget.approve ? 'Approve this leave?' : 'Reject this leave?'),
        content: TextField(controller: _note, maxLength: 300, decoration: const InputDecoration(hintText: 'Note (optional)')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(context, _note.text.trim()), child: Text(widget.approve ? 'Approve' : 'Reject')),
        ],
      );
}
