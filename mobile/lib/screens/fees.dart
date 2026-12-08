import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../config.dart';
import '../ui.dart';

const _methods = {
  'upi': 'UPI', 'card': 'Card', 'netbanking': 'Net banking', 'cash': 'Cash', 'cheque': 'Cheque', 'bank_transfer': 'Bank transfer',
};

class FeesScreen extends StatelessWidget {
  const FeesScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  Future<(List<Json>, List<Json>)> _load() async {
    final invoices = rows(await api.get('/parent/children/${child['id']}/invoices'));
    final payments = rows(await api.get('/parent/payments')).where((p) => p['studentId'] == child['id']).toList();
    return (invoices, payments);
  }

  @override
  Widget build(BuildContext context) => LoadPage<(List<Json>, List<Json>)>(
        title: 'Fees · ${child['firstName']}',
        load: _load,
        children: (context, data, reload) {
          final (invoices, payments) = data;
          final due = invoices
              .where((i) => const ['due', 'partial', 'overdue'].contains(i['status']))
              .fold<num>(0, (t, i) => t + numberOf(i['balancePaise']));
          final online = (api.me?['settings'] as Map?)?['payments.online_enabled'] == true;
          return [
            Stats([('Total due', rupees(due))]),
            if (due > 0 && online) ...[
              // Online payment runs the payment company's page, which stays in the web app.
              FilledButton.icon(
                icon: const Icon(Icons.open_in_new),
                label: const Text('Pay online (opens the school website)'),
                onPressed: () => launchUrl(Uri.parse('$webUrl/fees'), mode: LaunchMode.externalApplication),
              ),
            ],
            if (due > 0 && !online) const Note('Please pay at the school fee counter.'),
            const Heading('Invoices'),
            if (invoices.isEmpty) const Empty('No invoices yet.'),
            for (final i in invoices)
              Item(
                title: '${i['periodLabel']} · ${rupees(numberOf(i['balancePaise']) > 0 ? i['balancePaise'] : i['totalPaise'])}',
                subtitle: [
                  '${i['number']}',
                  'due ${date(i['dueDate'])}',
                  if (numberOf(i['lateFeePaise']) > 0) 'late fee ${rupees(i['lateFeePaise'])}',
                ].join(' · '),
                leading: const Icon(Icons.picture_as_pdf),
                trailing: Tag(
                  i['status'] == 'partial' ? 'part paid' : '${i['status']}',
                  tone: switch (i['status']) { 'paid' => Tone.ok, 'overdue' => Tone.bad, _ => Tone.warn },
                ),
                onTap: () => openPdf(context, api, '/fees/invoices/${i['id']}/invoice.pdf', 'invoice-${i['number']}.pdf'),
              ),
            const Heading('Receipts'),
            if (payments.isEmpty) const Empty('No payments yet.'),
            for (final p in payments)
              Item(
                title: '${rupees(p['amountPaise'])} · ${p['periodLabel']}',
                subtitle: '${_methods[p['method']] ?? p['method']} · ${dateTime(p['paidAt'])} · ${p['receiptNo']}',
                leading: const Icon(Icons.receipt_long),
                onTap: () => openPdf(context, api, '/fees/payments/${p['id']}/receipt.pdf', 'receipt-${p['receiptNo']}.pdf'),
              ),
          ];
        },
      );
}
