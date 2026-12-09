import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../config.dart';
import '../theme.dart';
import '../ui.dart';

const _methods = {
  'upi': 'UPI', 'card': 'Card', 'netbanking': 'Net banking', 'cash': 'Cash', 'cheque': 'Cheque', 'bank_transfer': 'Bank transfer',
};

class FeesScreen extends StatefulWidget {
  const FeesScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  State<FeesScreen> createState() => _FeesScreenState();
}

class _FeesScreenState extends State<FeesScreen> {
  int _view = 0; // 0 invoices, 1 receipts

  Api get api => widget.api;
  Json get _kid => api.activeChildId == null ? widget.child : (api.activeChild ?? widget.child);

  Future<(List<Json>, List<Json>)> _load() async {
    final kid = _kid;
    final invoices = rows(await api.get('/parent/children/${kid['id']}/invoices'));
    final payments = rows(await api.get('/parent/payments')).where((p) => p['studentId'] == kid['id']).toList();
    return (invoices, payments);
  }

  /// Online payment runs the payment company's page, which stays in the web app.
  void _pay() => launchUrl(Uri.parse('$webUrl/fees'), mode: LaunchMode.externalApplication);

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final kid = _kid;
    return LoadPage<(List<Json>, List<Json>)>(
      key: ValueKey(kid['id']),
      title: 'Fees',
      load: _load,
      children: (context, data, reload) {
        final (invoices, payments) = data;
        final open = invoices.where((i) => const ['due', 'partial', 'overdue'].contains(i['status'])).toList();
        final due = open.fold<num>(0, (s, i) => s + numberOf(i['balancePaise']));
        final online = (api.me?['settings'] as Map?)?['payments.online_enabled'] == true;
        return [
          ChildSwitcher(kids: api.children, selectedId: kid['id'] as String?, onPick: (k) {
            api.activeChildId = k['id'] as String;
            setState(() {});
          }),
          Surface(
            margin: const EdgeInsets.only(bottom: 12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('Total due for ${kid['firstName']}', style: inter(12.5, color: t.text2, height: 1.4)),
              Text(rupees(due), style: inter(28, weight: 600, color: due > 0 ? t.bad : t.ok, height: 1.25).copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
              Text('${open.length} unpaid invoice${open.length == 1 ? '' : 's'}', style: inter(11.5, color: t.text2, height: 1.4)),
              if (due > 0 && online) ...[
                const SizedBox(height: 12),
                FilledButton.icon(icon: const Icon(Icons.currency_rupee_rounded, size: 16), label: const Text('Pay oldest due'), onPressed: _pay),
              ],
            ]),
          ),
          if (!online) const Note('Online payment is turned off by the school. Please pay at the fee counter.'),
          const SizedBox(height: 8),
          Segmented(value: _view, labels: const ['Invoices', 'Receipts'], onChanged: (i) => setState(() => _view = i)),
          const SizedBox(height: 12),
          if (_view == 0) ...[
            if (invoices.isEmpty) Surface(padding: EdgeInsets.zero, child: const Empty('No invoices yet')),
            if (invoices.isNotEmpty)
              ItemList([
                for (final i in invoices) _invoice(context, i, online),
              ]),
          ] else ...[
            if (payments.isEmpty) Surface(padding: EdgeInsets.zero, child: const Empty('No payments yet')),
            if (payments.isNotEmpty)
              ItemList([
                for (final p in payments)
                  Item(
                    title: '${rupees(p['amountPaise'])} · ${p['periodLabel']}',
                    subtitle: '${_methods[p['method']] ?? p['method']} · ${dateTime(p['paidAt'])}\n${p['receiptNo']}',
                    leading: const Icon(Icons.description_outlined),
                    onTap: () => openPdf(context, api, '/fees/payments/${p['id']}/receipt.pdf', 'receipt-${p['receiptNo']}.pdf'),
                  ),
              ]),
          ],
        ];
      },
    );
  }

  Item _invoice(BuildContext context, Json i, bool online) {
    final t = Tk.of(context);
    final unpaid = numberOf(i['balancePaise']) > 0 && i['status'] != 'cancelled';
    final status = '${i['status']}';
    final tone = switch (status) { 'paid' => Tone.ok, 'overdue' => Tone.bad, 'partial' => Tone.warn, _ => Tone.plain };
    return Item(
      title: '${i['periodLabel']}',
      subtitle: [
        '${i['number']}',
        'due ${date(i['dueDate'])}',
        if (numberOf(i['lateFeePaise']) > 0) 'late fee ${rupees(i['lateFeePaise'])}',
      ].join(' · '),
      trailing: Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
        Text(rupees(unpaid ? i['balancePaise'] : i['totalPaise']), style: inter(13.75, weight: 600, color: t.text, height: 1.3).copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
        const SizedBox(height: 2),
        Tag(status == 'partial' ? 'part paid' : status, tone: tone),
      ]),
      onTap: () => openPdf(context, api, '/fees/invoices/${i['id']}/invoice.pdf', 'invoice-${i['number']}.pdf'),
    );
  }
}
