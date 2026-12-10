import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// The web app's fee screens as a phone shows them: invoices, one invoice,
/// payments and the fee structure.

const methodLabel = {'upi': 'UPI', 'card': 'Card', 'netbanking': 'Net banking', 'cash': 'Cash', 'cheque': 'Cheque', 'bank_transfer': 'Bank transfer'};
const _freq = {'monthly': 'Monthly', 'quarterly': 'Quarterly', 'annual': 'Annual', 'one_time': 'One-time'};

PillTone _tone(String status) => switch (status) {
      'paid' => PillTone.ok,
      'due' => PillTone.info,
      'partial' => PillTone.warn,
      'overdue' => PillTone.bad,
      _ => PillTone.plain,
    };

String _shortDate(dynamic v) {
  final s = date(v);
  return s == '—' ? s : s.substring(0, s.lastIndexOf(' '));
}

const _figures = [FontFeature.tabularFigures()];

Future<void> _push(BuildContext context, Widget page) => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => page));

// ── Invoices ─────────────────────────────────────────────────────────────

class InvoicesScreen extends StatefulWidget {
  const InvoicesScreen({super.key, required this.api});
  final Api api;
  @override
  State<InvoicesScreen> createState() => _InvoicesScreenState();
}

class _InvoicesScreenState extends State<InvoicesScreen> {
  static const _size = 30;
  String _q = '', _status = 'open';
  int _page = 1;

  void _set({String? q, String? status, int? page}) => setState(() {
        _q = q ?? _q;
        _status = status ?? _status;
        _page = page ?? 1;
      });

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return LoadPage<Json>(
      key: ValueKey((_q, _status, _page)),
      title: 'Fees',
      actions: [IconButton(tooltip: 'Fee structure', icon: Icon(Icons.tune_rounded, color: t.text2), onPressed: () => _push(context, FeeStructureScreen(api: widget.api)))],
      load: () async => await widget.api.get('/fees/invoices', {'q': _q, 'status': _status, 'page': '$_page', 'pageSize': '$_size'}) as Json,
      children: (context, d, reload) {
        final items = rows(d['items']);
        final totals = d['totals'] as Json?;
        final billed = numberOf(totals?['billedPaise']);
        return [
          if (totals != null) ...[
            Stats([('Billed', rupeesShort(billed)), ('Balance', rupeesShort(billed - numberOf(totals['paidPaise'])))]),
            const SizedBox(height: 8),
          ],
          SearchBox(hint: 'Student, admission or invoice no.', initial: _q, onSearch: (v) => _set(q: v)),
          const SizedBox(height: 8),
          Chips(options: const {'open': 'Unpaid', 'overdue': 'Overdue', 'partial': 'Part paid', 'paid': 'Paid', '': 'All'}, value: _status, onPick: (v) => _set(status: v)),
          const SizedBox(height: 8),
          if (items.isEmpty)
            const Empty('No invoices match. Change the filters or generate invoices for a new period.')
          else
            CardBox(
              pad: false,
              child: RowList([
                for (final i in items)
                  ListRow(
                    onTap: () async {
                      await _push(context, InvoiceScreen(api: widget.api, id: '${i['id']}'));
                      await reload();
                    },
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                        Text(rupees(numberOf(i['totalPaise']) - numberOf(i['paidPaise'])), style: inter(14.5, weight: 700, color: t.text, height: 1.35).copyWith(fontFeatures: _figures)),
                        const SizedBox(height: 3),
                        Pill('${i['status']}', tone: _tone('${i['status']}')),
                      ]),
                      Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
                    ]),
                    child: RowText(fullName(i), titleLines: 1, lines: ['${i['className']}-${i['sectionName']} · ${i['periodLabel']} · due ${_shortDate(i['dueDate'])}']),
                  ),
              ]),
            ),
          Pager(page: _page, pageSize: _size, total: numberOf(d['total']).toInt(), onPage: (p) => _set(page: p)),
        ];
      },
    );
  }
}

// ── One invoice ──────────────────────────────────────────────────────────

class InvoiceScreen extends StatelessWidget {
  const InvoiceScreen({super.key, required this.api, required this.id});
  final Api api;
  final String id;

  /// Sends a change, then says what happened. The school may ask for an
  /// administrator's approval first.
  Future<bool> _change(BuildContext context, Future<dynamic> Function() send, String done) async {
    final r = await send();
    if (context.mounted) say(context, r is Map && r['pending'] != null && r['pending'] != false ? 'Sent to an administrator for approval' : done);
    return true;
  }

  Future<void> _collect(BuildContext context, Json inv, Reload reload) async {
    final amount = TextEditingController(text: '${numberOf(inv['balancePaise']) / 100}'.replaceFirst(RegExp(r'\.0$'), ''));
    final reference = TextEditingController();
    var method = 'cash';
    String? paymentId;
    final saved = await showSheet(
      context,
      title: 'Collect payment',
      action: 'Record & print receipt',
      body: (context, refresh) => [
        Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: Text('${fullName(inv)} · ${inv['number']} · balance ${rupees(inv['balancePaise'])}', style: inter(12.5, color: Tk.of(context).text2)),
        ),
        Labelled('Amount (₹)', Input(amount, number: true)),
        Labelled(
          'Method',
          Pick(
            value: method,
            options: const {'cash': 'Cash', 'upi': 'UPI (counter QR)', 'card': 'Card (POS)', 'cheque': 'Cheque', 'bank_transfer': 'Bank transfer'},
            onChanged: (v) => refresh(() => method = v),
          ),
        ),
        if (method != 'cash') Labelled(method == 'cheque' ? 'Cheque no. & bank' : 'Transaction reference', Input(reference)),
      ],
      save: () async {
        final paise = paiseOf(amount.text);
        if (paise == null || paise <= 0) throw ApiException(0, 'Please enter the amount.');
        final ref = reference.text.trim();
        if (ref.isEmpty && (method == 'cheque' || method == 'bank_transfer')) throw ApiException(0, 'Please enter the reference.');
        return _change(context, () async {
          final r = await api.post('/fees/invoices/$id/payments', {'amountPaise': paise, 'method': method, if (method != 'cash' && ref.isNotEmpty) 'reference': ref});
          if (r is Map) paymentId = r['paymentId'] as String?;
          return r;
        }, 'Payment recorded');
      },
    );
    if (!saved) return;
    await reload();
    if (paymentId != null && context.mounted) await openPdf(context, api, '/fees/payments/$paymentId/receipt.pdf', 'receipt.pdf');
  }

  Future<void> _concession(BuildContext context, Json inv, Reload reload) async {
    final amount = TextEditingController(text: numberOf(inv['discountPaise']) == 0 ? '' : '${numberOf(inv['discountPaise']) / 100}'.replaceFirst(RegExp(r'\.0$'), ''));
    final reason = TextEditingController();
    final saved = await showSheet(
      context,
      title: 'Concession / discount',
      action: 'Apply',
      body: (context, refresh) => [
        Labelled('Concession amount (₹)', Input(amount, number: true), hint: 'Replaces any earlier concession on this invoice.'),
        Labelled('Reason (saved in the audit log)', Input(reason, hint: 'Sibling concession, staff ward…')),
      ],
      save: () async {
        final paise = paiseOf(amount.text);
        if (paise == null) throw ApiException(0, 'Please enter the amount.');
        if (reason.text.trim().length < 3) throw ApiException(0, 'Please give the reason.');
        return _change(context, () => api.post('/fees/invoices/$id/discount', {'amountPaise': paise, 'reason': reason.text.trim()}), 'Concession applied');
      },
    );
    if (saved) await reload();
  }

  Future<void> _cancel(BuildContext context, Json inv, Reload reload) async {
    final reason = TextEditingController();
    final saved = await showSheet(
      context,
      title: 'Cancel invoice',
      action: 'Cancel invoice',
      cancel: 'Keep invoice',
      danger: true,
      body: (context, refresh) => [
        Padding(padding: const EdgeInsets.only(bottom: 12), child: Note('The parent will no longer see ${inv['number']}. This cannot be undone.', warn: true)),
        Labelled('Reason', Input(reason)),
      ],
      save: () async {
        if (reason.text.trim().length < 3) throw ApiException(0, 'Please give the reason.');
        return _change(context, () => api.post('/fees/invoices/$id/cancel', {'reason': reason.text.trim()}), 'Invoice cancelled');
      },
    );
    if (saved) await reload();
  }

  Future<void> _reverse(BuildContext context, Json p, Reload reload) async {
    // Money taken online did arrive: it can only be given back.
    final online = p['gateway'] != null;
    final kinds = {
      if (!online && p['method'] == 'cheque') 'bounced': 'Cheque bounced',
      if (!online) 'mistake': 'Wrong entry',
      'refunded': 'Money returned',
    };
    var kind = kinds.keys.first;
    var refundMethod = online ? '${p['method']}' : 'cash';
    final reference = TextEditingController();
    final reason = TextEditingController();
    final saved = await showSheet(
      context,
      title: 'Reverse ${p['receiptNo']}',
      action: 'Reverse ${rupees(p['amountPaise'])}',
      cancel: 'Keep payment',
      danger: true,
      body: (context, refresh) => [
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Note('The bill becomes unpaid by this amount and the parent is told. This cannot be undone.${online ? ' No money is sent from here: return it from your payment gateway first.' : ''}', warn: true),
        ),
        Labelled('What happened', Pick(value: kind, options: kinds, onChanged: (v) => refresh(() => kind = v))),
        if (kind == 'refunded') ...[
          Labelled('Returned by', Pick(value: refundMethod, options: methodLabel, onChanged: (v) => refresh(() => refundMethod = v))),
          Labelled('Refund reference', Input(reference)),
        ],
        Labelled('Reason', Input(reason)),
      ],
      save: () async {
        if (reason.text.trim().length < 3) throw ApiException(0, 'Please give the reason.');
        return _change(
          context,
          () => api.post('/fees/payments/${p['id']}/reverse', {
            'kind': kind,
            'reason': reason.text.trim(),
            if (kind == 'refunded') 'refundMethod': refundMethod,
            if (kind == 'refunded' && reference.text.trim().isNotEmpty) 'refundReference': reference.text.trim(),
          }),
          'Payment reversed',
        );
      },
    );
    if (saved) await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Invoice',
        load: () async => await api.get('/fees/invoices/$id') as Json,
        children: (context, inv, reload) {
          final t = Tk.of(context);
          final open = !const ['paid', 'cancelled'].contains(inv['status']);
          final payments = rows(inv['payments']);
          final balance = numberOf(inv['balancePaise']);

          Widget line(String a, String b, {bool bold = false, Color? color, double size = 13.75}) => Padding(
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
                child: Row(children: [
                  Expanded(child: Text(a, style: inter(13.75, weight: bold ? 700 : 400, color: t.text, height: 1.35))),
                  Text(b, style: inter(size, weight: bold ? 700 : 500, color: color ?? t.text, height: 1.35).copyWith(fontFeatures: _figures)),
                ]),
              );
          Widget fact(String k, String v) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(k, style: inter(12.5, color: t.text2, height: 1.4)),
                Text(v, style: inter(13.5, weight: 700, color: t.text, height: 1.4)),
              ]);

          return [
            Padding(
              padding: const EdgeInsets.fromLTRB(2, 0, 2, 12),
              child: Row(children: [
                Expanded(child: Text('${inv['number']} · ${inv['periodLabel']} · ${fullName(inv)} · ${inv['className']}-${inv['sectionName']}', style: inter(12.5, color: t.text2, height: 1.4))),
                const SizedBox(width: 8),
                Pill('${inv['status']}', tone: _tone('${inv['status']}')),
              ]),
            ),
            Wrap(spacing: 8, runSpacing: 8, children: [
              if (open && api.can('fees.collect')) FilledButton.icon(icon: const Icon(Icons.currency_rupee, size: 18), label: const Text('Collect payment'), onPressed: () => _collect(context, inv, reload)),
              OutlinedButton.icon(icon: const Icon(Icons.print_outlined, size: 18), label: const Text('Print invoice'), onPressed: () => openPdf(context, api, '/fees/invoices/$id/invoice.pdf', '${inv['number']}.pdf')),
              if (open && api.can('fees.write')) OutlinedButton.icon(icon: const Icon(Icons.percent_rounded, size: 18), label: const Text('Concession'), onPressed: () => _concession(context, inv, reload)),
              if (open && api.can('fees.write') && numberOf(inv['paidPaise']) == 0) OutlinedButton.icon(icon: const Icon(Icons.block, size: 18), label: const Text('Cancel'), onPressed: () => _cancel(context, inv, reload)),
            ]),
            const SizedBox(height: 12),
            CardBox(
              title: 'Invoice',
              pad: false,
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(18, 14, 18, 8),
                  child: Wrap(spacing: 20, runSpacing: 10, children: [
                    fact('Student', '${fullName(inv)}  ${inv['admissionNo'] ?? ''}'),
                    fact('Issued', date(inv['issueDate'])),
                    fact('Due', date(inv['dueDate'])),
                  ]),
                ),
                RowList([
                  for (final l in rows(inv['lines'])) line('${l['description']}', rupees(l['amountPaise'])),
                  if (numberOf(inv['lateFeePaise']) > 0) line('Late fee', rupees(inv['lateFeePaise']), color: t.bad),
                  if (numberOf(inv['discountPaise']) > 0) line('Concession', '−${rupees(inv['discountPaise'])}', color: t.ok),
                  line('Total', rupees(inv['totalPaise']), bold: true),
                  line('Paid', rupees(inv['paidPaise'])),
                  line('Balance', rupees(balance), bold: true, color: balance > 0 ? t.bad : t.ok, size: 16),
                ]),
              ]),
            ),
            const SizedBox(height: 12),
            CardBox(
              title: 'Payments',
              pad: false,
              child: payments.isEmpty
                  ? const Empty('No payments yet')
                  : RowList([
                      for (final p in payments)
                        ListRow(
                          trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                            IconButton(tooltip: 'Receipt', icon: Icon(Icons.description_outlined, color: t.brand), onPressed: () => openPdf(context, api, '/fees/payments/${p['id']}/receipt.pdf', '${p['receiptNo']}.pdf')),
                            if (api.can('fees.write')) IconButton(tooltip: 'Reverse', icon: Icon(Icons.undo_rounded, color: t.text2), onPressed: () => _reverse(context, p, reload)),
                          ]),
                          child: RowText(rupees(p['amountPaise']), lines: [
                            '${methodLabel[p['method']] ?? p['method']} · ${dateTime(p['paidAt'])}${p['receivedByName'] == null ? '' : ' · ${p['receivedByName']}'}',
                            '${p['receiptNo']}',
                          ]),
                        ),
                    ]),
            ),
          ];
        },
      );
}

// ── Payments ─────────────────────────────────────────────────────────────

class PaymentsScreen extends StatefulWidget {
  const PaymentsScreen({super.key, required this.api});
  final Api api;
  @override
  State<PaymentsScreen> createState() => _PaymentsScreenState();
}

class _PaymentsScreenState extends State<PaymentsScreen> {
  static const _size = 25;
  late String _from = '${isoDay(DateTime.now()).substring(0, 8)}01';
  String _to = isoDay(DateTime.now()), _q = '', _method = '';
  int _page = 1;

  void _set(VoidCallback change) => setState(() {
        _page = 1;
        change();
      });

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey((_q, _from, _to, _method, _page)),
        title: 'Payments',
        load: () async => await widget.api.get('/fees/payments', {'q': _q, 'from': _from, 'to': _to, 'method': _method, 'page': '$_page', 'pageSize': '$_size'}) as Json,
        children: (context, d, reload) {
          final t = Tk.of(context);
          final items = rows(d['items']);
          final total = numberOf(d['total']).toInt();
          return [
            Padding(
              padding: const EdgeInsets.fromLTRB(2, 0, 2, 12),
              child: Text('$total payments · ${rupees((d['totals'] as Json?)?['amountPaise'])} collected', style: inter(12.5, color: t.text2, height: 1.4)),
            ),
            SearchBox(hint: 'Receipt no., student', initial: _q, onSearch: (v) => _set(() => _q = v)),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(child: DateBox(value: _from, onChanged: (v) => _set(() => _from = v))),
              const SizedBox(width: 8),
              Expanded(child: DateBox(value: _to, onChanged: (v) => _set(() => _to = v))),
            ]),
            const SizedBox(height: 8),
            Pick(value: _method, options: const {'': 'All methods', ...methodLabel}, onChanged: (v) => _set(() => _method = v)),
            const SizedBox(height: 12),
            if (items.isEmpty)
              const Empty('No payments in this period')
            else
              CardBox(
                pad: false,
                child: RowList([
                  for (final p in items)
                    ListRow(
                      onTap: () => openPdf(context, widget.api, '/fees/payments/${p['id']}/receipt.pdf', '${p['receiptNo']}.pdf'),
                      trailing: Text(rupees(p['amountPaise']), style: inter(14.5, weight: 700, color: t.text).copyWith(fontFeatures: _figures)),
                      child: RowText(fullName(p), lines: ['${methodLabel[p['method']] ?? p['method']} · ${dateTime(p['paidAt'])}', '${p['receiptNo']}']),
                    ),
                ]),
              ),
            Pager(page: _page, pageSize: _size, total: total, onPage: (v) => setState(() => _page = v)),
          ];
        },
      );
}

// ── Fee structure ────────────────────────────────────────────────────────

class FeeStructureScreen extends StatelessWidget {
  const FeeStructureScreen({super.key, required this.api});
  final Api api;

  Future<void> _headForm(BuildContext context, Json? head, Reload reload) async {
    final name = TextEditingController(text: '${head?['name'] ?? ''}');
    final code = TextEditingController(text: '${head?['code'] ?? ''}');
    var frequency = '${head?['frequency'] ?? 'monthly'}';
    var active = head?['isActive'] != false;
    final saved = await showSheet(
      context,
      title: head == null ? 'Add fee head' : 'Edit fee head',
      action: 'Save',
      body: (context, refresh) => [
        Labelled('Name', Input(name)),
        Labelled('Code', Input(code), hint: 'Capital letters, e.g. TRANSPORT'),
        Labelled('Billed', Pick(value: frequency, options: _freq, onChanged: (v) => refresh(() => frequency = v))),
        Labelled('Status', Pick(value: active ? '1' : '0', options: const {'1': 'Active', '0': 'Inactive'}, onChanged: (v) => refresh(() => active = v == '1'))),
      ],
      save: () async {
        final c = code.text.toUpperCase().replaceAll(RegExp(r'[^A-Z0-9_]'), '');
        if (name.text.trim().isEmpty || c.isEmpty) throw ApiException(0, 'Please fill in the name and code.');
        final body = {'name': name.text.trim(), 'code': c, 'frequency': frequency, 'isActive': active};
        head == null ? await api.post('/fees/heads', body) : await api.put('/fees/heads/${head['id']}', body);
        return true;
      },
    );
    if (saved) await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<(Json, List<Json>)>(
        title: 'Fee structure',
        load: () async => (await api.get('/fees/structure') as Json, rows(await api.get('/fees/heads'))),
        children: (context, data, reload) {
          final (s, heads) = data;
          final t = Tk.of(context);
          final editable = api.can('fees.write');
          final columns = rows(s['heads']);
          final amounts = {for (final a in rows(s['amounts'])) '${a['classId']}|${a['feeHeadId']}': numberOf(a['amountPaise'])};
          Widget cell(String text, {bool bold = false, bool right = true}) =>
              Text(text, textAlign: right ? TextAlign.right : TextAlign.left, style: inter(13, weight: bold ? 700 : 400, color: t.text, height: 1.35).copyWith(fontFeatures: _figures));
          return [
            Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text('Academic year ${(s['year'] as Map?)?['name'] ?? ''} · amounts per installment', style: inter(12.5, color: t.text2))),
            if (editable) ...[
              OutlinedButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('Add fee head'), onPressed: () => _headForm(context, null, reload)),
              const SizedBox(height: 12),
            ],
            CardBox(
              title: 'Fee heads',
              pad: false,
              child: RowList([
                for (final h in heads)
                  ListRow(
                    onTap: editable ? () => _headForm(context, h, reload) : null,
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      Pill(h['isActive'] == true ? 'Active' : 'Inactive', tone: h['isActive'] == true ? PillTone.ok : PillTone.plain),
                      if (editable) ...[const SizedBox(width: 8), Icon(Icons.edit_outlined, size: 18, color: t.text3)],
                    ]),
                    child: RowText('${h['name']}', lines: ['${h['code']} · ${_freq[h['frequency']] ?? h['frequency']}']),
                  ),
              ]),
            ),
            const SizedBox(height: 12),
            if (editable) const Note('Edit amounts on a laptop for the full class × fee grid. You can still review them here.'),
            const SizedBox(height: 8),
            CardBox(
              title: 'Amounts by class (₹)',
              pad: false,
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  columnSpacing: 20,
                  horizontalMargin: 14,
                  columns: [
                    DataColumn(label: cell('Class', bold: true, right: false)),
                    for (final h in columns) DataColumn(numeric: true, label: cell('${h['name']}\n${_freq[h['frequency']] ?? ''}', bold: true)),
                    DataColumn(numeric: true, label: cell('Monthly total', bold: true)),
                  ],
                  rows: [
                    for (final c in rows(s['classes']))
                      DataRow(cells: [
                        DataCell(cell('${c['name']}', bold: true, right: false)),
                        for (final h in columns) DataCell(cell(amounts['${c['id']}|${h['id']}'] == null ? '—' : rupees(amounts['${c['id']}|${h['id']}']))),
                        DataCell(cell(rupees(columns.where((h) => h['frequency'] == 'monthly').fold<num>(0, (sum, h) => sum + (amounts['${c['id']}|${h['id']}'] ?? 0))), bold: true)),
                      ]),
                  ],
                ),
              ),
            ),
          ];
        },
      );
}
