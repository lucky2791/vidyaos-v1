import 'package:flutter/material.dart';

import '../api.dart';
import 'library.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.api, required this.onSignedOut});
  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late Future<Map<String, dynamic>> _home = _load();

  Future<Map<String, dynamic>> _load() async {
    try {
      return (await widget.api.get('/parent/home')) as Map<String, dynamic>;
    } on ApiException catch (e) {
      if (e.status == 401 || e.status == 403) widget.onSignedOut();
      rethrow;
    }
  }

  String _rupees(num paise) => '₹${(paise / 100).toStringAsFixed(paise % 100 == 0 ? 0 : 2)}';

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('My children'), actions: [
        IconButton(
          tooltip: 'Sign out',
          icon: const Icon(Icons.logout),
          onPressed: () async { await widget.api.signOut(); widget.onSignedOut(); },
        ),
      ]),
      body: RefreshIndicator(
        onRefresh: () async => setState(() => _home = _load()),
        child: FutureBuilder<Map<String, dynamic>>(
          future: _home,
          builder: (context, s) {
            if (s.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
            if (s.hasError) return ListView(children: [Padding(padding: const EdgeInsets.all(24), child: Text('${s.error}'))]);
            final kids = (s.data!['children'] as List).cast<Map<String, dynamic>>();
            if (kids.isEmpty) return ListView(children: const [Padding(padding: EdgeInsets.all(24), child: Text('No children are linked to this account.'))]);
            return ListView(children: [
              for (final k in kids)
                Card(
                  margin: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${k['firstName']} ${k['lastName']}', style: Theme.of(context).textTheme.titleMedium),
                      Text('${k['className']}-${k['sectionName']}'),
                      const SizedBox(height: 8),
                      Text('Attendance this year: ${k['yearPercent'] ?? '—'}%'),
                      if ((k['duePaise'] as num) > 0) Text('Fees due: ${_rupees(k['duePaise'] as num)}'),
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        icon: const Icon(Icons.menu_book),
                        label: const Text('Library'),
                        onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => LibraryScreen(api: widget.api, childId: k['id'] as String, name: '${k['firstName']}'))),
                      ),
                    ]),
                  ),
                ),
            ]);
          },
        ),
      ),
    );
  }
}
