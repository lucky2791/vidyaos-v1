import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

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
