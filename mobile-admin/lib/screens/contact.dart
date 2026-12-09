import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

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
