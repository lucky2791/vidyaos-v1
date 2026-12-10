import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact.dart';

export 'approvals.dart';

/// Camel case from the server, snake case from older raw queries: take whichever is there.
dynamic pick(Json? m, String camel, String snake) => m == null ? null : (m[camel] ?? m[snake]);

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
