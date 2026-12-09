import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';

/// Parent's view of one child's library loans (same data as the web app's Library page).
class LibraryScreen extends StatelessWidget {
  const LibraryScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Library · ${child['firstName']}',
        load: () async => await api.get('/parent/children/${child['id']}/library') as Json,
        children: (context, d, reload) {
          final out = rows(d['out']);
          final fines = numberOf(d['finesPaise']);
          return [
            Stats([
              ('Borrowed', '${out.length} of ${d['limit']}'),
              ('Read this year', '${d['readThisYear']}'),
              ('Fines', rupees(fines)),
            ]),
            if (fines > 0) const Note('A fine is pending. Please pay it at the school library.', warn: true),
            if (out.isEmpty) const Empty('No books borrowed.'),
            for (final l in out)
              Item(
                leading: const Icon(Icons.menu_book),
                title: '${l['title']}',
                subtitle: numberOf(l['overdueDays']) > 0 ? 'Overdue ${l['overdueDays']} days' : 'Due ${date(l['dueOn'])}',
                trailing: l['canRenew'] == true
                    ? FilledButton.tonal(
                        onPressed: () async {
                          await attempt(context, () => api.post('/parent/children/${child['id']}/library/${l['id']}/renew'),
                              done: '${l['title']} renewed');
                          await reload();
                        },
                        child: const Text('Renew'),
                      )
                    : null,
              ),
          ];
        },
      );
}
