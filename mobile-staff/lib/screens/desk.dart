import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';

// ── Staff leave ──────────────────────────────────────────────────────────

class LeaveScreen extends StatelessWidget {
  const LeaveScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'My leave',
        load: () async => await api.get('/hr/me') as Json,
        children: (context, d, reload) {
          final leaves = rows(d['leaves']);
          final att = rows(d['attendance']);
          final present = att.where((a) => a['status'] == 'P').length;
          return [
            FilledButton.icon(
              icon: const Icon(Icons.add),
              label: const Text('Ask for leave'),
              onPressed: () async {
                final sent = await askForm(
                  context,
                  title: 'Ask for leave',
                  fields: [
                    const Field('kind', 'Kind', options: ['casual', 'sick', 'other'], initial: 'casual'),
                    Field('fromDate', 'From', isDate: true, initial: isoDay(DateTime.now())),
                    Field('toDate', 'To', isDate: true, initial: isoDay(DateTime.now())),
                    const Field('reason', 'Reason', lines: 3),
                  ],
                  send: (v) => api.post('/hr/leaves', v),
                );
                if (sent) await reload();
              },
            ),
            const SizedBox(height: 12),
            if (att.isNotEmpty) Stats([('This month', '$present present'), ('Marked days', '${att.length}')]),
            const Heading('Requests'),
            if (leaves.isEmpty) const Empty('No leave requests yet.'),
            for (final l in leaves)
              Item(
                title: l['fromDate'] == l['toDate'] ? date(l['fromDate']) : '${date(l['fromDate'])} to ${date(l['toDate'])}',
                subtitle: [
                  '${l['kind']} · ${l['reason']}',
                  if (l['decisionNote'] != null) 'Note: ${l['decisionNote']}',
                ].join('\n'),
                trailing: l['status'] == 'pending'
                    ? TextButton(
                        onPressed: () async {
                          await attempt(context, () => api.post('/hr/leaves/${l['id']}/cancel'), done: 'Request cancelled');
                          await reload();
                        },
                        child: const Text('Cancel'),
                      )
                    : Tag('${l['status']}', tone: l['status'] == 'approved' ? Tone.ok : l['status'] == 'rejected' ? Tone.bad : Tone.plain),
              ),
          ];
        },
      );
}

// ── Payments (accounts) ──────────────────────────────────────────────────

class PaymentsScreen extends StatelessWidget {
  const PaymentsScreen({super.key, required this.api});
  final Api api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Payments',
        load: () async => await api.get('/fees/payments', {'pageSize': '40'}) as Json,
        children: (context, d, reload) {
          final list = rows(d['items']);
          final totals = d['totals'] as Json?;
          return [
            Stats([('Payments', '${d['total']}'), ('Amount', rupees(totals?['amountPaise']))]),
            const Heading('Latest'),
            if (list.isEmpty) const Empty('No payments yet.'),
            for (final p in list)
              Item(
                leading: const Icon(Icons.receipt_long_outlined),
                title: '${p['firstName']} ${p['lastName']} · ${rupees(p['amountPaise'])}',
                subtitle: '${p['receiptNo']} · ${p['className']}-${p['sectionName']} · ${p['method']} · ${dateTime(p['paidAt'])}',
              ),
          ];
        },
      );
}
