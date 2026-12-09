import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

class MessagesScreen extends StatefulWidget {
  const MessagesScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
  final _text = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Json get _kid => widget.api.activeChildId == null ? widget.child : (widget.api.activeChild ?? widget.child);
  String get _path => '/parent/children/${_kid['id']}/messages';

  Future<void> _send(Reload reload) async {
    final body = _text.text.trim();
    if (body.isEmpty || _busy) return;
    setState(() => _busy = true);
    final sent = await attempt(context, () => widget.api.post(_path, {'body': body}));
    if (!mounted) return;
    if (sent) _text.clear();
    setState(() => _busy = false);
    await reload();
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final kid = _kid;
    return LoadPage<List<Json>>(
      key: ValueKey(kid['id']),
      title: 'Messages',
      sub: 'Class teacher of ${kid['firstName']}',
      load: () async => rows(await widget.api.get(_path)),
      children: (context, list, reload) => [
        ChildSwitcher(kids: widget.api.children, selectedId: kid['id'] as String?, onPick: (k) {
          widget.api.activeChildId = k['id'] as String;
          setState(() {});
        }),
        Surface(
          child: list.isEmpty
              ? const Empty('Write the first message below.')
              : Column(children: [
                  for (final m in list)
                    Align(
                      alignment: m['fromParent'] == true ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 12),
                        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.72),
                        child: Column(crossAxisAlignment: m['fromParent'] == true ? CrossAxisAlignment.end : CrossAxisAlignment.start, children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 9),
                            decoration: BoxDecoration(color: m['fromParent'] == true ? t.brand : t.surface2, borderRadius: BorderRadius.circular(14)),
                            child: Text('${m['body']}', style: inter(13.75, color: m['fromParent'] == true ? Colors.white : t.text)),
                          ),
                          Padding(
                            padding: const EdgeInsets.only(top: 3),
                            child: Text(
                              '${m['fromParent'] == true ? '' : '${m['senderName'] ?? 'School'} · '}${dateTime(m['createdAt'])}',
                              style: inter(11.5, color: t.text2, height: 1.3),
                            ),
                          ),
                        ]),
                      ),
                    ),
                ]),
        ),
      ],
      footer: (reload) => Container(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
        decoration: BoxDecoration(color: t.surface, border: Border(top: BorderSide(color: t.border))),
        child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(
            child: TextField(
              controller: _text,
              minLines: 1,
              maxLines: 4,
              maxLength: 2000,
              style: inter(16, color: t.text),
              decoration: const InputDecoration(hintText: 'Write a message', counterText: ''),
            ),
          ),
          const SizedBox(width: 8),
          SizedBox(
            height: 44,
            child: FilledButton.icon(
              icon: const Icon(Icons.send_rounded, size: 16),
              label: const Text('Send'),
              style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
              onPressed: _busy ? null : () => _send(reload),
            ),
          ),
        ]),
      ),
    );
  }
}

class QuestionsScreen extends StatefulWidget {
  const QuestionsScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  State<QuestionsScreen> createState() => _QuestionsScreenState();
}

class _QuestionsScreenState extends State<QuestionsScreen> {
  Json get _kid => widget.api.activeChildId == null ? widget.child : (widget.api.activeChild ?? widget.child);

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final api = widget.api;
    final kid = _kid;
    final path = '/parent/children/${kid['id']}/doubts';
    return LoadPage<List<Json>>(
      key: ValueKey(kid['id']),
      title: 'Ask a teacher',
      load: () async => rows(await api.get(path)),
      children: (context, list, reload) => [
        ChildSwitcher(kids: api.children, selectedId: kid['id'] as String?, onPick: (k) {
          api.activeChildId = k['id'] as String;
          setState(() {});
        }),
        Align(
          alignment: Alignment.centerLeft,
          child: FilledButton.icon(
            icon: const Icon(Icons.add_rounded, size: 16),
            label: const Text('Ask a question'),
            onPressed: () async {
              final sent = await askForm(
                context,
                title: 'Question for ${kid['firstName']}\'s teacher',
                fields: const [Field('subject', 'Subject'), Field('question', 'Question', lines: 4)],
                send: (v) => api.post(path, v),
              );
              if (sent) await reload();
            },
          ),
        ),
        const SizedBox(height: 12),
        if (list.isEmpty)
          const Empty('No questions yet')
        else
          CardBox(
            pad: false,
            child: RowList([
              for (final q in list)
                ListRow(
                  top: true,
                  trailing: Tag(q['status'] == 'answered' ? 'Answered' : 'Waiting', tone: q['status'] == 'answered' ? Tone.ok : Tone.warn),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${q['question']}', style: inter(14.5, weight: 600, color: t.text, height: 1.35)),
                    Text('${q['subject']} · ${date(q['createdAt'])}', style: inter(12.5, color: t.text2, height: 1.4)),
                    if (q['answer'] != null) Text('Teacher: ${q['answer']}', style: inter(12.5, color: t.text, height: 1.4)),
                  ]),
                ),
            ]),
          ),
      ],
    );
  }
}

class CounsellorScreen extends StatefulWidget {
  const CounsellorScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  State<CounsellorScreen> createState() => _CounsellorScreenState();
}

class _CounsellorScreenState extends State<CounsellorScreen> {
  Json get _kid => widget.api.activeChildId == null ? widget.child : (widget.api.activeChild ?? widget.child);

  @override
  Widget build(BuildContext context) {
    final api = widget.api;
    final kid = _kid;
    final path = '/parent/children/${kid['id']}/counsellor';
    return LoadPage<Json>(
      key: ValueKey(kid['id']),
      title: 'Counsellor',
      load: () async => await api.get(path) as Json,
      children: (context, d, reload) => [
        ChildSwitcher(kids: api.children, selectedId: kid['id'] as String?, onPick: (k) {
          api.activeChildId = k['id'] as String;
          setState(() {});
        }),
        const Note('What you write here is read only by the school counsellor, not by teachers or the office. Counsellor notes are never shown in this app.', title: 'Private.'),
        const SizedBox(height: 8),
        Align(
          alignment: Alignment.centerLeft,
          child: FilledButton.icon(
            icon: const Icon(Icons.volunteer_activism_outlined, size: 16),
            label: const Text('Ask for a private talk'),
            onPressed: () async {
              final sent = await askForm(
                context,
                title: 'Ask for a private talk',
                action: 'Send to the counsellor',
                fields: const [Field('note', 'Anything you want the counsellor to know (optional)', lines: 4, required: false)],
                send: (v) => api.post(path, v),
              );
              if (sent) await reload();
            },
          ),
        ),
        const SizedBox(height: 12),
        CardBox(
          title: 'Booked',
          pad: false,
          margin: const EdgeInsets.only(bottom: 12),
          child: rows(d['appointments']).isEmpty
              ? const Empty('No appointment booked')
              : RowList([for (final a in rows(d['appointments'])) ListRow(child: RowText('${date(a['onDate'])} at ${a['atTime']}'))]),
        ),
        CardBox(
          title: 'My requests',
          pad: false,
          child: rows(d['requests']).isEmpty
              ? const Empty('No requests yet')
              : RowList([
                  for (final r in rows(d['requests']))
                    ListRow(
                      trailing: Tag(switch (r['status']) { 'new' => 'Waiting', 'seen' => 'Seen', _ => 'Booked' }, tone: r['status'] == 'scheduled' ? Tone.ok : Tone.warn),
                      child: RowText(date(r['createdAt'])),
                    ),
                ]),
        ),
      ],
    );
  }
}

class PickupScreen extends StatelessWidget {
  const PickupScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) {
    final path = '/parent/children/${child['id']}/pickup-passes';
    return LoadPage<List<Json>>(
      title: 'Pickup pass · ${child['firstName']}',
      load: () async => rows(await api.get(path)),
      children: (context, list, reload) => [
        FilledButton.icon(
          icon: const Icon(Icons.add),
          label: const Text('Make a pass'),
          onPressed: () async {
            final sent = await askForm(
              context,
              title: 'New pickup pass',
              action: 'Make pass',
              fields: [
                const Field('personName', 'Who will collect?'),
                const Field('relation', 'Relation to the child'),
                const Field('phone', 'Their phone (optional)', required: false),
                Field('validOn', 'Day', isDate: true, initial: isoDay(DateTime.now())),
              ],
              send: (v) => api.post(path, v),
            );
            if (sent) await reload();
          },
        ),
        const Note('Give the 6-digit code to the person collecting. The school gate checks it.'),
        if (list.isEmpty) const Empty('No passes from today.'),
        for (final p in list)
          CardBox(
            margin: const EdgeInsets.only(bottom: 10),
            child: Center(
              child: Column(children: [
                Text('${p['personName']} (${p['relation']}) · ${date(p['validOn'])}', style: inter(13, color: Tk.of(context).text2)),
                const SizedBox(height: 8),
                SelectableText('${p['code']}', style: display(34, weight: 800, color: Tk.of(context).brand).copyWith(letterSpacing: 6)),
                if (p['usedAt'] != null)
                  Tag('Used ${dateTime(p['usedAt'])}', tone: Tone.ok)
                else
                  TextButton(
                    onPressed: () async {
                      await attempt(context, () => api.post('/parent/pickup-passes/${p['id']}/cancel'), done: 'Pass cancelled');
                      await reload();
                    },
                    child: const Text('Cancel pass'),
                  ),
              ]),
            ),
          ),
      ],
    );
  }
}

class BusScreen extends StatelessWidget {
  const BusScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'School bus · ${child['firstName']}',
        load: () async => await api.get('/parent/children/${child['id']}/bus') as Json,
        children: (context, d, reload) {
          final route = d['route'] as Json?;
          final trip = d['trip'] as Json?;
          if (route == null) return const [Empty('Your child is not on a bus route.')];
          return [
            Item(
              leading: const Icon(Icons.directions_bus),
              title: '${route['routeName']}',
              subtitle: [
                'Vehicle ${route['vehicleNo'] ?? '—'}',
                if (route['driverName'] != null) 'Driver ${route['driverName']}',
                if (route['stopName'] != null) 'Stop ${route['stopName']}',
              ].join('\n'),
            ),
            if (trip == null)
              const Note('The bus is not on a trip right now.')
            else ...[
              Note('Trip running since ${dateTime(trip['startedAt'])}.'),
              if (trip['childStatus'] != null)
                Item(title: '${child['firstName']}: ${trip['childStatus']}', subtitle: dateTime(trip['markedAt'])),
              if (trip['lat'] == null)
                const Empty('Waiting for the bus location.')
              else
                FilledButton.icon(
                  icon: const Icon(Icons.map),
                  label: Text('See on map (as of ${dateTime(trip['locatedAt'])})'),
                  onPressed: () => launchUrl(
                    Uri.parse('https://www.google.com/maps/search/?api=1&query=${trip['lat']},${trip['lng']}'),
                    mode: LaunchMode.externalApplication,
                  ),
                ),
              const Empty('Pull down to refresh.'),
            ],
          ];
        },
      );
}

class CircularsScreen extends StatefulWidget {
  const CircularsScreen({super.key, required this.api});
  final Api api;

  @override
  State<CircularsScreen> createState() => _CircularsScreenState();
}

class _CircularsScreenState extends State<CircularsScreen> {
  final _q = TextEditingController();
  String _search = '';
  bool _unread = false;

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final api = widget.api;
    return LoadPage<Json>(
      key: ValueKey('$_search|$_unread'),
      title: 'Circulars',
      load: () async => await api.get('/circulars', {'pageSize': '50', if (_search.isNotEmpty) 'q': _search, if (_unread) 'unread': 'true'}) as Json,
      children: (context, d, reload) {
        final items = rows(d['items']);
        return [
          Padding(
            padding: const EdgeInsets.only(left: 2, bottom: 12),
            child: Text('${numberOf(d['unread']).toInt()} unread', style: inter(12.5, color: t.text2)),
          ),
          Row(children: [
            Expanded(
              child: TextField(
                controller: _q,
                style: inter(16, color: t.text),
                textInputAction: TextInputAction.search,
                onSubmitted: (v) => setState(() => _search = v.trim()),
                decoration: InputDecoration(hintText: 'Search circulars', prefixIcon: Icon(Icons.search_rounded, size: 16, color: t.text3)),
              ),
            ),
          ]),
          const SizedBox(height: 10),
          Segmented(value: _unread ? 1 : 0, labels: const ['All', 'Unread'], onChanged: (i) => setState(() => _unread = i == 1)),
          const SizedBox(height: 12),
          CardBox(
            pad: false,
            child: items.isEmpty
                ? Empty(_unread ? 'All caught up. You have read every circular.' : 'No circulars. Circulars from school appear here.')
                : RowList([
                    for (final c in items)
                      ListRow(
                        top: true,
                        leading: IconBox(Icons.campaign_outlined, color: c['priority'] == 'urgent' ? t.bad : null, bg: c['priority'] == 'urgent' ? t.badBg : null),
                        trailing: Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
                        onTap: () async {
                          await Navigator.push(context, MaterialPageRoute<void>(builder: (_) => CircularScreen(api: api, id: c['id'] as String)));
                          await reload();
                        },
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            Flexible(child: Text('${c['title']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: inter(14.5, weight: c['readAt'] == null ? 700 : 550, color: t.text, height: 1.35))),
                            if (c['readAt'] == null) Container(width: 7, height: 7, margin: const EdgeInsets.only(left: 6), decoration: BoxDecoration(color: t.brand, shape: BoxShape.circle)),
                          ]),
                          Text('${c['preview'] ?? ''}', maxLines: 2, overflow: TextOverflow.ellipsis, style: inter(12.5, color: t.text2, height: 1.4)),
                          const SizedBox(height: 4),
                          Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                            Text('${timeAgo(c['publishedAt'])}${c['author'] != null ? ' · ${c['author']}' : ''}', style: inter(11.5, color: t.text2, height: 1.3)),
                            if (c['priority'] != null && c['priority'] != 'normal') Tag('${c['priority']}', tone: c['priority'] == 'urgent' ? Tone.bad : Tone.warn),
                          ]),
                        ]),
                      ),
                  ]),
          ),
        ];
      },
    );
  }
}

class CircularScreen extends StatelessWidget {
  const CircularScreen({super.key, required this.api, required this.id});
  final Api api;
  final String id;

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return LoadPage<Json>(
      title: 'Circular',
      load: () async => await api.get('/circulars/$id') as Json,
      children: (context, c, reload) => [
        Surface(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Wrap(spacing: 6, runSpacing: 6, children: [
              if (c['priority'] != null && c['priority'] != 'normal') Tag('${c['priority']}', tone: c['priority'] == 'urgent' ? Tone.bad : Tone.warn),
              if (c['audience'] != null) Tag(_audience[c['audience']] ?? '${c['audience']}'),
            ]),
            const SizedBox(height: 12),
            Text('${c['title']}', style: display(21, weight: 700, color: t.text)),
            const SizedBox(height: 4),
            Text('${dateTime(c['publishedAt'])}${c['author'] != null ? ' · ${c['author']}' : ''}', style: inter(12.5, color: t.text2, height: 1.4)),
            const SizedBox(height: 16),
            SelectableText('${c['body']}', style: inter(15, color: t.text, height: 1.7)),
          ]),
        ),
        const SizedBox(height: 12),
        OutlinedButton.icon(
          icon: const Icon(Icons.copy_rounded, size: 16),
          label: const Text('Copy text'),
          onPressed: () {
            Clipboard.setData(ClipboardData(text: '${c['title']}\n\n${c['body']}'));
            say(context, 'Copied to clipboard');
          },
        ),
      ],
    );
  }
}

const _audience = {'all': 'Everyone', 'parents': 'All parents', 'staff': 'Staff only', 'classes': 'Selected classes'};

class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key, required this.api});
  final Api api;

  static const _icons = {
    'attendance.absent': Icons.event_busy_outlined,
    'circular': Icons.campaign_outlined,
    'payment': Icons.currency_rupee_rounded,
    'fee.reminder': Icons.currency_rupee_rounded,
  };

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return LoadPage<Json>(
      title: 'Notifications',
      load: () async => await api.get('/notifications', {'pageSize': '50'}) as Json,
      actions: null,
      children: (context, d, reload) {
        final items = rows(d['items']);
        return [
          Row(children: [
            Expanded(child: Padding(padding: const EdgeInsets.only(left: 2), child: Text('${numberOf(d['unread']).toInt()} unread', style: inter(12.5, color: t.text2)))),
            if (numberOf(d['unread']) > 0)
              TextButton.icon(
                icon: const Icon(Icons.done_all_rounded, size: 16),
                label: const Text('Mark all read'),
                onPressed: () async {
                  await attempt(context, () => api.post('/notifications/read-all'), done: 'All marked as read');
                  await reload();
                },
              ),
          ]),
          const SizedBox(height: 4),
          CardBox(
            pad: false,
            child: items.isEmpty
                ? const Empty('No notifications. Absence alerts, payments and circulars will appear here.')
                : RowList([
                    for (final n in items)
                      ListRow(
                        top: true,
                        tint: n['readAt'] == null ? t.brand50 : null,
                        leading: IconBox(_icons[n['kind']] ?? Icons.notifications_none_rounded),
                        onTap: n['readAt'] != null
                            ? null
                            : () async {
                                await attempt(context, () => api.post('/notifications/${n['id']}/read'));
                                await reload();
                              },
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text('${n['title']}', style: inter(14.5, weight: n['readAt'] == null ? 700 : 550, color: t.text, height: 1.35)),
                          if ('${n['body'] ?? ''}'.isNotEmpty) Text('${n['body']}', style: inter(12.5, color: t.text2, height: 1.4)),
                          Text(timeAgo(n['createdAt']), style: inter(11.5, color: t.text2, height: 1.4)),
                        ]),
                      ),
                  ]),
          ),
        ];
      },
    );
  }
}

const _areas = {
  'Teaching': 'teaching', 'Communication': 'communication', 'Transport': 'transport', 'Canteen': 'canteen',
  'Safety': 'safety', 'Fees': 'fees', 'Something else': 'other',
};

class FeedbackCard extends StatefulWidget {
  const FeedbackCard({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  State<FeedbackCard> createState() => _FeedbackCardState();
}

class _FeedbackCardState extends State<FeedbackCard> {
  final _body = TextEditingController();
  String _area = _areas.keys.first;
  int _rating = 0;
  bool _busy = false;

  @override
  void dispose() {
    _body.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() => _busy = true);
    final sent = await attempt(
      context,
      () => widget.api.post('/parent/feedback', {
        'category': _areas[_area],
        'rating': _rating,
        'body': _body.text.trim(),
        'studentId': widget.child['id'],
      }),
      done: 'Thank you. The school leadership reads this.',
    );
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (sent) {
        _rating = 0;
        _body.clear();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Surface(
      padding: EdgeInsets.zero,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          constraints: const BoxConstraints(minHeight: 54),
          padding: const EdgeInsets.symmetric(horizontal: 18),
          alignment: Alignment.centerLeft,
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: t.border))),
          child: Text('How are we doing?', style: display(14.5, weight: 700, color: t.text)),
        ),
        Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            DropdownButtonFormField<String>(
              initialValue: _area,
              isExpanded: true,
              icon: Icon(Icons.keyboard_arrow_down_rounded, color: t.text3),
              style: inter(16, color: t.text),
              items: [for (final a in _areas.keys) DropdownMenuItem(value: a, child: Text(a))],
              onChanged: (v) => setState(() => _area = v ?? _area),
            ),
            const SizedBox(height: 8),
            Row(children: [
              for (var i = 1; i <= 5; i++)
                IconButton(
                  tooltip: '$i of 5',
                  iconSize: 24,
                  icon: Icon(i <= _rating ? Icons.star_rounded : Icons.star_outline_rounded, color: i <= _rating ? t.brand : t.text2),
                  onPressed: () => setState(() => _rating = i),
                ),
            ]),
            TextField(
              controller: _body,
              minLines: 2,
              maxLines: 3,
              maxLength: 500,
              style: inter(16, color: t.text),
              decoration: const InputDecoration(hintText: 'Anything to add? (optional)', counterText: ''),
            ),
            const SizedBox(height: 8),
            FilledButton(onPressed: _rating == 0 || _busy ? null : _send, child: const Text('Send')),
          ]),
        ),
      ]),
    );
  }
}

class FeedbackScreen extends StatelessWidget {
  const FeedbackScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Tk.of(context).bg,
        body: Column(children: [
          const PageHeader(title: 'How are we doing?'),
          Expanded(child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 40), children: [FeedbackCard(api: api, child: child)])),
        ]),
      );
}
