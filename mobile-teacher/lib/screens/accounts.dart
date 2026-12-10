import 'package:flutter/material.dart';
import 'package:printing/printing.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';
import 'fees.dart' show methodLabel;

/// Day book, income and expense, fee statements, reports, cash closing and
/// approvals, as the web app shows them on a phone.

const _gap = SizedBox(height: 10);

const _suggested = {
  'expense': ['Salary', 'Rent', 'Electricity', 'Stationery', 'Maintenance', 'Transport', 'Events'],
  'income': ['Donation', 'Admission form', 'Books and uniform', 'Hall rent', 'Interest'],
};

String _method(dynamic m) => methodLabel['$m'] ?? '${m ?? ''}';

String _join(List<dynamic> parts) => parts.where((p) => p != null && '$p'.isNotEmpty).join(' · ');

Widget _rows(List<Widget> items, String none, {String? title}) => items.isEmpty
    ? CardBox(title: title, margin: const EdgeInsets.only(bottom: 10), pad: false, child: Empty(none))
    : CardBox(title: title, margin: const EdgeInsets.only(bottom: 10), pad: false, child: RowList(items));

class AccountsScreen extends StatefulWidget {
  const AccountsScreen({super.key, required this.api});
  final Api api;
  @override
  State<AccountsScreen> createState() => _AccountsScreenState();
}

class _AccountsScreenState extends State<AccountsScreen> {
  late final _tabs = {
    if (widget.api.can('reports.read')) ...{'daybook': 'Day book', 'entries': 'Income & expense', 'statement': 'Fee statement', 'heads': 'Fee heads', 'ageing': 'Dues by age', 'registers': 'Registers'} else 'entries': 'Income & expense',
    if (widget.api.can('fees.collect') || widget.api.can('reports.read')) 'cash': 'Cash closing',
    if (widget.api.can('fees.write') || widget.api.can('settings.write')) 'approvals': 'Approvals',
  };
  late String _tab = _tabs.keys.first;
  String _from = '', _to = '', _classId = '';
  Json? _student;
  List<Json> _classes = const [];
  Api get api => widget.api;

  @override
  void initState() {
    super.initState();
    _loadClasses();
  }

  Future<void> _loadClasses() async {
    try {
      final c = await loadClasses(api);
      if (mounted) setState(() => _classes = c);
    } on ApiException {
      // Only the class filter of "Dues by age" is left empty.
    }
  }

  /// The report behind a tab: where it comes from and what is asked of it.
  (String, Map<String, String>) _ask() {
    final dates = {if (_from.isNotEmpty) 'from': _from, if (_to.isNotEmpty) 'to': _to};
    final today = isoDay(DateTime.now());
    return switch (_tab) {
      // With no dates chosen the day book shows today.
      'daybook' => ('/reports/day-book', dates.isEmpty ? {'from': today, 'to': today} : {'from': _from, 'to': _to.isEmpty ? _from : _to}),
      'entries' => ('/accounts/entries', dates),
      'statement' => ('/reports/student-ledger', {'studentId': '${_student?['id'] ?? ''}'}),
      'heads' => ('/reports/fee-heads', dates),
      'ageing' => ('/reports/ageing', {if (_classId.isNotEmpty) 'classId': _classId}),
      'registers' => ('/reports/adjustments', dates),
      'cash' => ('/accounts/closings', const <String, String>{}),
      _ => ('/approvals/fees', const <String, String>{}),
    };
  }

  Future<void> _export() => attempt(context, () async {
        final (path, query) = _ask();
        final q = {...query, 'format': 'csv'}.entries.map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value)}').join('&');
        final bytes = await api.bytes('$path?$q');
        await Printing.sharePdf(bytes: bytes, filename: '$_tab.csv');
      });

  List<Widget> _bar(Json d, {bool dates = true}) => [
        if (dates)
          Row(children: [
            Expanded(child: Labelled('From', DateBox(value: _from.isEmpty ? '${d['from'] ?? ''}' : _from, onChanged: (v) => setState(() => _from = v)))),
            const SizedBox(width: 8),
            Expanded(child: Labelled('To', DateBox(value: _to.isEmpty ? '${d['to'] ?? ''}' : _to, onChanged: (v) => setState(() => _to = v)))),
          ]),
        OutlinedButton.icon(icon: const Icon(Icons.download, size: 18), label: const Text('Export CSV'), onPressed: _export),
        _gap,
      ];

  Widget _money(dynamic paise, {bool bad = false}) => Text(rupees(paise), style: inter(14, weight: 700, color: bad ? Tk.of(context).bad : Tk.of(context).text));

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab $_from $_to $_classId ${_student?['id']}'),
        title: 'Accounts',
        sub: 'Day book, expenses, statements and registers',
        load: () async {
          if (_tab == 'statement' && _student == null) return const {};
          final (path, query) = _ask();
          return await api.get(path, query.isEmpty ? null : query) as Json;
        },
        children: (context, d, reload) => [
          Tabs(items: _tabs, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ...switch (_tab) {
            'daybook' => _daybook(d),
            'entries' => _entries(d, reload),
            'statement' => _statement(d),
            'heads' => _heads(d),
            'ageing' => _ageing(d),
            'registers' => _registers(d),
            'cash' => _cash(d, reload),
            _ => _approvals(d, reload),
          },
        ],
      );

  List<Widget> _daybook(Json d) {
    final total = d['total'] as Json;
    Widget totals(String title, List<Json> list, String Function(String) name) => _rows([
          for (final r in list) ListRow(child: RowText(name('${r['name']}'), bold: false, lines: ['In ${rupees(r['inPaise'])} · Out ${rupees(r['outPaise'])}'])),
        ], 'Nothing', title: title);
    return [
      ..._bar(d),
      Stats([('Money in', rupees(total['inPaise'])), ('Money out', rupees(total['outPaise'])), ('Net', rupees(total['netPaise']))]),
      _gap,
      totals('By payment method', rows(d['byMethod']), _method),
      totals('By person', rows(d['byPerson']), (n) => n),
      _rows([
        for (final r in rows(d['items']))
          ListRow(
            trailing: numberOf(r['inPaise']) > 0 ? _money(r['inPaise']) : _money(-numberOf(r['outPaise']), bad: true),
            child: RowText(_join([r['party'], r['ledger']]), lines: [_join([date(r['date']), r['type'], r['voucherNo'], _method(r['method'])]), _join([r['narration'], r['by']])]),
          ),
      ], 'No money moved on these dates', title: 'Day book'),
    ];
  }

  Future<void> _addEntry(Json d, Reload reload) async {
    final amount = TextEditingController(), category = TextEditingController(), party = TextEditingController(), reference = TextEditingController(), note = TextEditingController();
    var kind = 'expense', method = 'cash', day = isoDay(DateTime.now());
    final ok = await showSheet(
      context,
      title: 'Add income or expense',
      action: 'Save',
      body: (context, refresh) {
        final past = {
          for (final c in rows(d['categories']))
            if (c['kind'] == kind) '${c['category']}',
          ..._suggested[kind]!,
        };
        return [
          Labelled('Type', Pick(value: kind, options: const {'expense': 'Expense', 'income': 'Income'}, onChanged: (v) => refresh(() => kind = v))),
          Labelled('Date', DateBox(value: day, onChanged: (v) => refresh(() => day = v))),
          Labelled('Category', Input(category)),
          Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: Chips(options: {for (final c in past) c: c}, value: category.text, onPick: (v) => refresh(() => category.text = v)),
          ),
          Labelled('Amount (₹)', Input(amount, number: true)),
          Labelled('Method', Pick(value: method, options: {for (final m in const ['cash', 'bank_transfer', 'cheque', 'upi', 'card']) m: _method(m)}, onChanged: (v) => refresh(() => method = v))),
          Labelled(kind == 'expense' ? 'Paid to' : 'Received from', Input(party)),
          Labelled('Reference (optional)', Input(reference)),
          Labelled('Note (optional)', Input(note)),
        ];
      },
      save: () async {
        final paise = paiseOf(amount.text);
        if (category.text.trim().length < 2) throw ApiException(0, 'Please fill in: Category');
        if (paise == null || paise <= 0) throw ApiException(0, 'Amount: enter a number.');
        await api.post('/accounts/entries', {
          'kind': kind,
          'entryDate': day,
          'category': category.text.trim(),
          'amountPaise': paise,
          'method': method,
          'party': party.text.trim(),
          if (reference.text.trim().isNotEmpty) 'reference': reference.text.trim(),
          if (note.text.trim().isNotEmpty) 'note': note.text.trim(),
        });
        return true;
      },
    );
    if (!ok || !mounted) return;
    say(context, 'Entry saved');
    await reload();
  }

  List<Widget> _entries(Json d, Reload reload) {
    final write = api.can('fees.write');
    return [
      ..._bar(d),
      if (write) FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('Add entry'), onPressed: () => _addEntry(d, reload)),
      _gap,
      const Note('Salaries, bills and other money that is not a student\'s fee. Fee payments come into the day book by themselves.'),
      _gap,
      Stats([('Other income', rupees(d['incomePaise'])), ('Expenses', rupees(d['expensePaise']))]),
      _gap,
      _rows([
        for (final r in rows(d['items']))
          ListRow(
            trailing: _money(r['amountPaise'], bad: r['kind'] == 'expense'),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              RowText(_join([r['category'], r['party']]), lines: [_join([date(r['entryDate']), r['voucherNo'], _method(r['method']), r['reference']])]),
              if (r['cancelledAt'] != null)
                const Padding(padding: EdgeInsets.only(top: 6), child: Pill('cancelled', tone: PillTone.bad))
              else if (write)
                TextButton(
                  onPressed: () async {
                    final ok = await formSheet(
                      context,
                      title: 'Cancel ${r['voucherNo']}',
                      action: 'Cancel entry',
                      danger: true,
                      fields: const [F('reason', 'Reason')],
                      send: (v) => api.post('/accounts/entries/${r['id']}/cancel', v),
                    );
                    if (ok) await reload();
                  },
                  child: const Text('Cancel'),
                ),
            ]),
          ),
      ], 'No entries on these dates'),
    ];
  }

  List<Widget> _statement(Json d) {
    final s = _student;
    if (s == null) {
      return [CardBox(child: StudentFind(api: api, onPick: (k) => setState(() => _student = k))), const Empty('Choose a student')];
    }
    return [
      CardBox(child: Picked(s, onChange: () => setState(() => _student = null), note: '${s['admissionNo'] ?? ''}')),
      _gap,
      ..._bar(d, dates: false),
      Stats([('Billed', rupees(d['debitPaise'])), ('Paid and conceded', rupees(d['creditPaise'])), ('Balance', rupees(d['balancePaise']))]),
      _gap,
      _rows([
        for (final r in rows(d['items']))
          ListRow(
            trailing: numberOf(r['debitPaise']) > 0 ? _money(r['debitPaise']) : Text('− ${rupees(r['creditPaise'])}', style: inter(14, weight: 700, color: Tk.of(context).ok)),
            child: RowText('${r['particulars']}', lines: [_join([date(r['date']), r['ref']]), 'Balance ${rupees(r['balancePaise'])}']),
          ),
      ], 'No bills yet'),
    ];
  }

  List<Widget> _heads(Json d) => [
        ..._bar(d),
        Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('For bills issued between these dates. A part payment is not split between heads.', style: inter(12, color: Tk.of(context).text3))),
        Stats([('Billed (+ ${rupees(d['lateFeePaise'])} late fees)', rupees(d['billedPaise'])), ('Concessions', rupees(d['discountPaise'])), ('Paid', rupees(d['paidPaise'])), ('Still owed', rupees(d['balancePaise']))]),
        _gap,
        _rows([
          for (final r in rows(d['items'])) ListRow(trailing: _money(r['billedPaise']), child: RowText('${r['head']}', lines: ['${r['invoices']} bills'])),
        ], 'No bills issued on these dates'),
      ];

  List<Widget> _ageing(Json d) {
    final total = d['total'] as Json;
    return [
      Labelled('Class', Pick(value: _classId, options: {'': 'All classes', ...classOptions(_classes)}, onChanged: (v) => setState(() => _classId = v))),
      ..._bar(d, dates: false),
      Stats([('All unpaid fees', rupees(total['totalPaise'])), ('Not yet due', rupees(total['notDuePaise'])), ('Over 90 days late', rupees(total['olderPaise']))]),
      _gap,
      _rows([
        for (final r in rows(d['items']))
          ListRow(
            trailing: _money(r['totalPaise']),
            child: RowText('${r['className']} · ${r['students']} students', lines: [
              [
                for (final (label, key) in const [('Not due', 'notDuePaise'), ('1–30 days', 'd30Paise'), ('31–60', 'd60Paise'), ('61–90', 'd90Paise'), ('Over 90', 'olderPaise')])
                  if (numberOf(r[key]) > 0) '$label ${rupees(r[key])}',
              ].join(' · '),
            ]),
          ),
      ], 'Nothing is unpaid'),
    ];
  }

  List<Widget> _registers(Json d) => [
        ..._bar(d),
        Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('Concessions, late fees and cancelled bills go by the bill\'s date; reversed payments by the day they were reversed.', style: inter(12, color: Tk.of(context).text3))),
        if (rows(d['totals']).isNotEmpty) ...[Stats([for (final t in rows(d['totals'])) ('${t['kind']} · ${t['count']}', rupees(t['amountPaise']))]), _gap],
        _rows([
          for (final r in rows(d['items']))
            ListRow(
              trailing: _money(r['amountPaise']),
              child: RowText('${r['student']} (${r['admissionNo']})', lines: [_join([date(r['date']), r['kind'], r['ref']]), _join([r['reason'], r['by']])]),
            ),
        ], 'Nothing on these dates'),
      ];

  List<Widget> _cash(Json d, Reload reload) => [
        Stats([('Cash you should have today', rupees(d['expectedPaise']))]),
        Padding(padding: const EdgeInsets.fromLTRB(2, 6, 2, 10), child: Text('Cash received, less cash refunded and spent by you', style: inter(12, color: Tk.of(context).text3))),
        if (api.can('fees.collect'))
          FilledButton(
            onPressed: () async {
              final ok = await formSheet(
                context,
                title: 'Count and close the day',
                action: 'Close today',
                fields: const [F('countedPaise', 'Cash counted (₹)', kind: Kind.money), F('note', 'Note (who received it, any difference)', optional: true)],
                send: (v) => api.post('/accounts/closings', {'note': '', ...v}),
              );
              if (!ok || !mounted) return;
              say(context, 'Day closed');
              await reload();
            },
            child: const Text('Count and close the day'),
          ),
        _gap,
        _rows([
          for (final c in rows(d['items']))
            ListRow(
              trailing: () {
                final diff = numberOf(c['countedPaise']) - numberOf(c['expectedPaise']);
                return Pill(diff == 0 ? 'matches' : '${diff > 0 ? '+' : '−'}${rupees(diff.abs())}', tone: diff == 0 ? PillTone.ok : PillTone.bad);
              }(),
              child: RowText('${date(c['closingDate'])} · ${c['userName']}', lines: ['Expected ${rupees(c['expectedPaise'])}, counted ${rupees(c['countedPaise'])}${'${c['note'] ?? ''}'.isNotEmpty ? ' · ${c['note']}' : ''}']),
            ),
        ], 'None yet', title: 'Earlier closings'),
      ];

  List<Widget> _approvals(Json d, Reload reload) {
    final decides = d['canDecide'] == true;
    Future<void> decide(Json r, bool approve) async {
      final ok = await confirmSheet(
        context,
        title: approve ? 'Approve this?' : 'Reject this?',
        body: '${r['summary']}',
        action: approve ? 'Approve' : 'Reject',
        danger: !approve,
        run: () => api.post('/approvals/fees/${r['id']}', {'approve': approve}),
      );
      if (!ok || !mounted) return;
      say(context, approve ? 'Approved and done' : 'Rejected');
      await reload();
    }

    return [
      Note('Switch approvals on under Settings → Fees. ${decides ? 'Nothing changes until you approve it.' : 'An administrator decides your requests.'}'),
      _gap,
      _rows([
        for (final r in rows(d['items']))
          ListRow(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              RowText('${r['summary']}', lines: [_join([r['requestedByName'], dateTime(r['createdAt']), if (r['decidedByName'] != null) 'decided by ${r['decidedByName']}', r['note']])]),
              const SizedBox(height: 6),
              if (r['status'] != 'pending')
                Pill('${r['status']}', tone: r['status'] == 'approved' ? PillTone.ok : PillTone.bad)
              else if (decides)
                Wrap(spacing: 8, children: [
                  FilledButton(onPressed: () => decide(r, true), child: const Text('Approve')),
                  OutlinedButton(onPressed: () => decide(r, false), child: const Text('Reject')),
                ])
              else
                const Pill('waiting', tone: PillTone.warn),
            ]),
          ),
      ], 'Nothing is waiting'),
    ];
  }
}
