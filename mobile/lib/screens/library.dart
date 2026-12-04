import 'package:flutter/material.dart';

import '../api.dart';

/// Parent's view of one child's library loans (same data as the web app's Library page).
class LibraryScreen extends StatefulWidget {
  const LibraryScreen({super.key, required this.api, required this.childId, required this.name});
  final Api api;
  final String childId;
  final String name;

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  late Future<Map<String, dynamic>> _data = _load();
  String? _busyId;

  Future<Map<String, dynamic>> _load() async =>
      (await widget.api.get('/parent/children/${widget.childId}/library')) as Map<String, dynamic>;

  Future<void> _renew(Map<String, dynamic> loan) async {
    setState(() => _busyId = loan['id'] as String);
    try {
      await widget.api.post('/parent/children/${widget.childId}/library/${loan['id']}/renew');
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('${loan['title']} renewed')));
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() { _busyId = null; _data = _load(); });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('Library · ${widget.name}')),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _data,
        builder: (context, s) {
          if (s.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
          if (s.hasError) return Center(child: Text('${s.error}'));
          final d = s.data!;
          final out = (d['out'] as List).cast<Map<String, dynamic>>();
          final fines = d['finesPaise'] as num;
          return ListView(padding: const EdgeInsets.all(16), children: [
            Row(children: [
              Expanded(child: _Stat('Borrowed', '${out.length} of ${d['limit']}')),
              Expanded(child: _Stat('Read this year', '${d['readThisYear']}')),
              Expanded(child: _Stat('Fines', '₹${(fines / 100).toStringAsFixed(0)}')),
            ]),
            if (fines > 0) const Padding(padding: EdgeInsets.only(top: 12), child: Text('A fine is pending. Please pay it at the school library.')),
            const SizedBox(height: 12),
            if (out.isEmpty) const Text('No books borrowed.'),
            for (final l in out)
              Card(
                child: ListTile(
                  leading: const Icon(Icons.menu_book),
                  title: Text('${l['title']}'),
                  subtitle: Text((l['overdueDays'] as num) > 0 ? 'Overdue ${l['overdueDays']} days' : 'Due ${l['dueOn']}'),
                  trailing: l['canRenew'] == true
                      ? FilledButton.tonal(onPressed: _busyId == l['id'] ? null : () => _renew(l), child: const Text('Renew'))
                      : null,
                ),
              ),
          ]);
        },
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(label, style: Theme.of(context).textTheme.bodySmall), Text(value, style: Theme.of(context).textTheme.titleLarge)]),
        ),
      );
}
