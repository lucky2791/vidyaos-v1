import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

/// Conversations with the parents of the students this teacher looks after.
class MessagesScreen extends StatefulWidget {
  const MessagesScreen({super.key, required this.api});
  final Api api;

  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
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
    final api = widget.api;
    return LoadPage<List<Json>>(
      key: ValueKey(_search),
      title: 'Messages',
      load: () async => rows(await api.get('/messages/threads', {if (_search.isNotEmpty) 'q': _search})),
      children: (context, list, reload) => [
        TextField(
          controller: _q,
          style: inter(16, color: t.text),
          textInputAction: TextInputAction.search,
          onSubmitted: (v) => setState(() => _search = v.trim()),
          decoration: InputDecoration(
            hintText: 'Search a student to write to their parents',
            prefixIcon: const Icon(Icons.search),
            suffixIcon: _search.isEmpty ? null : IconButton(icon: const Icon(Icons.close), onPressed: () => setState(() { _q.clear(); _search = ''; })),
          ),
        ),
        const SizedBox(height: 12),
        if (list.isEmpty) Empty(_search.isEmpty ? 'No conversation yet. Search a student above to start one.' : 'No student found.'),
        for (final c in list)
          Item(
            leading: Avatar('${c['name']}'),
            title: '${c['name']}',
            subtitle: '${c['sectionLabel']}${c['lastBody'] == null ? '' : ' · ${c['lastBody']}'}',
            trailing: numberOf(c['unread']) > 0 ? Tag('${c['unread']} new', tone: Tone.warn) : null,
            onTap: () async {
              await Navigator.push(context, MaterialPageRoute<void>(builder: (_) => ThreadScreen(api: api, studentId: '${c['studentId']}', name: '${c['name']}')));
              await reload();
            },
          ),
      ],
    );
  }
}

class ThreadScreen extends StatefulWidget {
  const ThreadScreen({super.key, required this.api, required this.studentId, required this.name});
  final Api api;
  final String studentId, name;

  @override
  State<ThreadScreen> createState() => _ThreadScreenState();
}

class _ThreadScreenState extends State<ThreadScreen> {
  final _text = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _send(Reload reload) async {
    final body = _text.text.trim();
    if (body.isEmpty || _busy) return;
    setState(() => _busy = true);
    final sent = await attempt(context, () => widget.api.post('/messages/students/${widget.studentId}', {'body': body}));
    if (!mounted) return;
    if (sent) _text.clear();
    setState(() => _busy = false);
    await reload();
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return LoadPage<Json>(
      title: widget.name,
      sub: 'Parents',
      load: () async => await widget.api.get('/messages/students/${widget.studentId}') as Json,
      children: (context, d, reload) {
        final list = rows(d['items']);
        return [
          Surface(
            child: list.isEmpty
                ? const Empty('Write the first message below.')
                : Column(children: [
                    for (final m in list)
                      Align(
                        alignment: m['fromParent'] == true ? Alignment.centerLeft : Alignment.centerRight,
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 12),
                          constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.72),
                          child: Column(crossAxisAlignment: m['fromParent'] == true ? CrossAxisAlignment.start : CrossAxisAlignment.end, children: [
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 9),
                              decoration: BoxDecoration(color: m['fromParent'] == true ? t.surface2 : t.brand, borderRadius: BorderRadius.circular(14)),
                              child: Text('${m['body']}', style: inter(13.75, color: m['fromParent'] == true ? t.text : Colors.white)),
                            ),
                            Padding(
                              padding: const EdgeInsets.only(top: 3),
                              child: Text(
                                '${m['fromParent'] == true ? 'Parent' : m['senderName'] ?? 'You'} · ${dateTime(m['createdAt'])}',
                                style: inter(11.5, color: t.text2, height: 1.3),
                              ),
                            ),
                          ]),
                        ),
                      ),
                  ]),
          ),
        ];
      },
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
