import 'package:flutter/material.dart';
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

  String get _path => '/parent/children/${widget.child['id']}/messages';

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
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Class teacher · ${widget.child['firstName']}',
        load: () async => rows(await widget.api.get(_path)),
        children: (context, list, reload) => [
          if (list.isEmpty) const Empty('Write to the class teacher below.'),
          for (final m in list)
            Align(
              alignment: m['fromParent'] == true ? Alignment.centerRight : Alignment.centerLeft,
              child: Card(
                color: m['fromParent'] == true ? Theme.of(context).colorScheme.primaryContainer : null,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 300),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${m['body']}'),
                      const SizedBox(height: 4),
                      Text(
                        '${m['fromParent'] == true ? '' : '${m['senderName'] ?? 'School'} · '}${dateTime(m['createdAt'])}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ]),
                  ),
                ),
              ),
            ),
        ],
        footer: (reload) => Padding(
          padding: const EdgeInsets.all(8),
          child: Row(children: [
            Expanded(
              child: TextField(
                controller: _text,
                minLines: 1,
                maxLines: 4,
                maxLength: 2000,
                decoration: const InputDecoration(hintText: 'Message', counterText: '', border: OutlineInputBorder()),
              ),
            ),
            IconButton(tooltip: 'Send', icon: const Icon(Icons.send), onPressed: _busy ? null : () => _send(reload)),
          ]),
        ),
      );
}

class QuestionsScreen extends StatelessWidget {
  const QuestionsScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) {
    final path = '/parent/children/${child['id']}/doubts';
    return LoadPage<List<Json>>(
      title: 'Ask a teacher',
      load: () async => rows(await api.get(path)),
      children: (context, list, reload) => [
        FilledButton.icon(
          icon: const Icon(Icons.add),
          label: const Text('Ask a question'),
          onPressed: () async {
            final sent = await askForm(
              context,
              title: 'Question for ${child['firstName']}\'s teacher',
              fields: const [Field('subject', 'Subject'), Field('question', 'Question', lines: 4)],
              send: (v) => api.post(path, v),
            );
            if (sent) await reload();
          },
        ),
        if (list.isEmpty) const Empty('No questions yet.'),
        for (final q in list)
          Item(
            title: '${q['question']}',
            subtitle: [
              '${q['subject']} · ${date(q['createdAt'])}',
              if (q['answer'] != null) 'Teacher: ${q['answer']}',
            ].join('\n'),
            trailing: q['status'] == 'answered' ? const Tag('Answered', tone: Tone.ok) : const Tag('Waiting', tone: Tone.warn),
          ),
      ],
    );
  }
}

class CounsellorScreen extends StatelessWidget {
  const CounsellorScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) {
    final path = '/parent/children/${child['id']}/counsellor';
    return LoadPage<Json>(
      title: 'Counsellor',
      load: () async => await api.get(path) as Json,
      children: (context, d, reload) => [
        const Note('What you write here is read only by the school counsellor, not by teachers or the office.'),
        FilledButton.icon(
          icon: const Icon(Icons.volunteer_activism),
          label: const Text('Ask for a private talk'),
          onPressed: () async {
            final sent = await askForm(
              context,
              title: 'Ask for a private talk',
              action: 'Send to the counsellor',
              fields: const [Field('note', 'Anything the counsellor should know (optional)', lines: 4, required: false)],
              send: (v) => api.post(path, v),
            );
            if (sent) await reload();
          },
        ),
        const Heading('Booked'),
        if (rows(d['appointments']).isEmpty) const Empty('No appointment booked.'),
        for (final a in rows(d['appointments'])) Item(title: '${date(a['onDate'])} at ${a['atTime']}'),
        const Heading('My requests'),
        if (rows(d['requests']).isEmpty) const Empty('No requests yet.'),
        for (final r in rows(d['requests']))
          Item(
            title: date(r['createdAt']),
            trailing: Tag(switch (r['status']) { 'new' => 'Waiting', 'seen' => 'Seen', _ => 'Booked' }),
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
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(children: [
                Text('${p['personName']} (${p['relation']}) · ${date(p['validOn'])}'),
                const SizedBox(height: 8),
                SelectableText('${p['code']}', style: Theme.of(context).textTheme.displaySmall?.copyWith(letterSpacing: 6)),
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

class CircularsScreen extends StatelessWidget {
  const CircularsScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Circulars',
        load: () async => await api.get('/circulars', {'pageSize': '50'}) as Json,
        children: (context, d, reload) => [
          if (rows(d['items']).isEmpty) const Empty('No circulars yet.'),
          for (final c in rows(d['items']))
            Item(
              leading: Icon(c['readAt'] == null ? Icons.mark_email_unread : Icons.campaign),
              title: '${c['title']}',
              subtitle: '${date(c['publishedAt'])} · ${c['preview']}',
              onTap: () async {
                await Navigator.push(context, MaterialPageRoute<void>(builder: (_) => CircularScreen(api: api, id: c['id'] as String)));
                await reload();
              },
            ),
        ],
      );
}

class CircularScreen extends StatelessWidget {
  const CircularScreen({super.key, required this.api, required this.id});
  final Api api;
  final String id;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Circular',
        load: () async => await api.get('/circulars/$id') as Json,
        children: (context, c, reload) => [
          Text('${c['title']}', style: Theme.of(context).textTheme.titleLarge),
          Text('${date(c['publishedAt'])} · ${c['author'] ?? 'School'}', style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 12),
          SelectableText('${c['body']}'),
        ],
      );
}

class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Notifications',
        load: () async => await api.get('/notifications', {'pageSize': '50'}) as Json,
        children: (context, d, reload) => [
          if (numberOf(d['unread']) > 0)
            TextButton(
              onPressed: () async {
                await attempt(context, () => api.post('/notifications/read-all'));
                await reload();
              },
              child: const Text('Mark all read'),
            ),
          if (rows(d['items']).isEmpty) const Empty('Nothing yet.'),
          for (final n in rows(d['items']))
            Item(
              leading: Icon(n['readAt'] == null ? Icons.notifications_active : Icons.notifications_none),
              title: '${n['title']}',
              subtitle: '${n['body'] ?? ''}\n${dateTime(n['createdAt'])}',
              onTap: n['readAt'] != null
                  ? null
                  : () async {
                      await attempt(context, () => api.post('/notifications/${n['id']}/read'));
                      await reload();
                    },
            ),
        ],
      );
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
