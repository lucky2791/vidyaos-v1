import 'package:flutter/material.dart';
import 'package:printing/printing.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// The web app's salary screen on a phone: the month worked out from attendance
/// for HR, and everyone's own salary slips.

const _months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
String _monthName(String m) => '${_months[int.parse(m.substring(5)) - 1]} ${m.substring(0, 4)}';

class PayrollScreen extends StatefulWidget {
  const PayrollScreen({super.key, required this.api});
  final Api api;
  @override
  State<PayrollScreen> createState() => _PayrollScreenState();
}

class _PayrollScreenState extends State<PayrollScreen> {
  late String _tab = api.can('hr.manage') ? 'staff' : 'mine';
  String _month = isoDay(DateTime.now()).substring(0, 7);
  Api get api => widget.api;

  void _slip(String id, String month) => openPdf(context, api, '/payroll/payslips/$id/pdf', 'salary-$month.pdf');

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab $_month'),
        title: 'Salary',
        load: () async => _tab == 'mine' ? {'items': await api.get('/payroll/me')} : await api.get('/payroll', {'month': _month}) as Json,
        children: (context, d, reload) => [
          if (api.can('hr.manage')) Tabs(items: const {'staff': 'All staff', 'mine': 'My slips'}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ...(_tab == 'mine' ? _mine(d) : _staff(d, reload)),
        ],
      );

  List<Widget> _mine(Json d) {
    final slips = rows(d['items']);
    final t = Tk.of(context);
    if (slips.isEmpty) return [const Empty('No salary slip yet')];
    return [
      CardBox(
        pad: false,
        child: RowList([
          for (final s in slips)
            ListRow(
              onTap: () => _slip('${s['id']}', '${s['month']}'),
              trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                Text(rupees(s['netPaise']), style: inter(14, weight: 700, color: t.text)),
                const SizedBox(width: 6),
                Icon(Icons.picture_as_pdf_outlined, size: 19, color: t.text3),
              ]),
              child: RowText(_monthName('${s['month']}'), lines: [if (numberOf(s['lopPaise']) > 0) 'Cut for absence ${rupees(s['lopPaise'])}']),
            ),
        ]),
      ),
    ];
  }

  List<Widget> _staff(Json d, Reload reload) {
    final t = Tk.of(context);
    final items = rows(d['items']);
    final due = items.where((i) => i['status'] == 'due').toList();
    final done = items.where((i) => i['status'] == 'final').toList();
    num sum(List<Json> list) => list.fold<num>(0, (n, i) => n + numberOf(i['netPaise']));
    final now = DateTime.now();
    final months = [for (var i = 0; i < 12; i++) isoDay(DateTime(now.year, now.month - i)).substring(0, 7)];
    return [
      Labelled('Month', Pick(value: _month, options: {for (final m in months) m: _monthName(m)}, onChanged: (v) => setState(() => _month = v))),
      Labelled(
        'Late marks',
        Pick(
          value: '${d['latesPerDay']}',
          options: {'0': 'Late costs nothing', for (var n = 2; n <= 5; n++) '$n': "$n late = 1 day's pay cut"},
          onChanged: (v) async {
            await attempt(context, () => api.put('/payroll/rules', {'latesPerDay': int.parse(v)}), done: 'Rule saved');
            await reload();
          },
        ),
      ),
      Stats([('Still to finalise', rupees(sum(due))), ('Final', rupees(sum(done))), ('Salary not set', '${items.where((i) => i['status'] == 'unset').length}')]),
      const SizedBox(height: 10),
      const Note("A month's pay is counted as 30 days. Absent days and half days are cut; approved leave and unmarked days are not."),
      Row(children: [
        Expanded(
          child: OutlinedButton.icon(
            icon: const Icon(Icons.download, size: 18),
            label: const Text('Bank list'),
            onPressed: done.isEmpty
                ? null
                : () => attempt(context, () async {
                      await Printing.sharePdf(bytes: await api.bytes('/payroll/bank.csv?month=$_month'), filename: 'salary-$_month.csv');
                    }),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: FilledButton(
            onPressed: due.isEmpty
                ? null
                : () async {
                    final ok = await confirmSheet(context, title: 'Finalise ${_monthName(_month)}?', body: '${due.length} salaries, ${rupees(sum(due))} in total. Staff can then see their slips.', action: 'Finalise', run: () => api.post('/payroll/finalise', {'month': _month}));
                    if (ok) await reload();
                  },
            child: const Text('Finalise all due'),
          ),
        ),
      ]),
      const SizedBox(height: 10),
      CardBox(
        pad: false,
        child: RowList([
          for (final i in items)
            ListRow(
              onTap: () => _open(i, reload),
              trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                if (i['status'] != 'unset') Text(rupees(i['netPaise']), style: inter(14, weight: 700, color: t.text)),
                const SizedBox(width: 6),
                Pill(
                  switch (i['status']) { 'final' => 'Final', 'due' => 'Due', _ => 'Not set' },
                  tone: switch (i['status']) { 'final' => PillTone.ok, 'due' => PillTone.warn, _ => PillTone.plain },
                ),
              ]),
              child: RowText('${i['name']}', lines: [_line(i)]),
            ),
        ]),
      ),
    ];
  }

  String _line(Json i) {
    if (i['status'] == 'unset') return '${i['designation']}'.isEmpty ? 'Tap to set the salary' : '${i['designation']}';
    final c = i['counts'] as Json;
    return '${c['absent']} absent, ${c['halfDay']} half, ${c['late']} late${numberOf(i['lopDays']) > 0 ? ' · cut ${rupees(i['lopPaise'])}' : ''}';
  }

  /// What can be done for one person depends on whether the month is final.
  Future<void> _open(Json i, Reload reload) async {
    if (i['status'] == 'unset') return _salary(i, reload);
    final id = '${i['payslipId']}';
    final choice = await showModalBottomSheet<String>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(title: Text('${i['name']}'), subtitle: Text('${_monthName(_month)} · ${rupees(i['netPaise'])}')),
          if (i['status'] == 'final') ...[
            ListTile(leading: const Icon(Icons.picture_as_pdf_outlined), title: const Text('Salary slip'), onTap: () => Navigator.pop(context, 'slip')),
            ListTile(leading: const Icon(Icons.undo), title: const Text('Reopen'), onTap: () => Navigator.pop(context, 'reopen')),
          ] else ...[
            ListTile(leading: const Icon(Icons.check_circle_outline), title: const Text('Finalise'), onTap: () => Navigator.pop(context, 'finalise')),
            ListTile(leading: const Icon(Icons.edit_outlined), title: const Text('Change salary'), onTap: () => Navigator.pop(context, 'salary')),
          ],
        ]),
      ),
    );
    if (!mounted) return;
    switch (choice) {
      case 'slip':
        _slip(id, _month);
      case 'salary':
        await _salary(i, reload);
      case 'finalise':
        await _finalise(i, reload);
      case 'reopen':
        if (await confirmSheet(context, title: "Reopen ${i['name']}'s salary?", body: 'The slip is removed and the salary is worked out again.', action: 'Reopen', danger: true, run: () => api.delete('/payroll/payslips/$id'))) await reload();
    }
  }

  Future<void> _salary(Json i, Reload reload) async {
    final salary = i['salary'] as Json?;
    List<({TextEditingController name, TextEditingController amount})> typed(dynamic list) => [
          for (final l in rows(list)) (name: TextEditingController(text: '${l['name']}'), amount: TextEditingController(text: '${numberOf(l['amountPaise']) ~/ 100}')),
        ];
    ({TextEditingController name, TextEditingController amount}) blank([String name = '']) => (name: TextEditingController(text: name), amount: TextEditingController());
    final earnings = salary == null ? [blank('Basic'), blank('HRA')] : typed(salary['earnings']);
    final deductions = salary == null ? <({TextEditingController name, TextEditingController amount})>[] : typed(salary['deductions']);
    final account = TextEditingController(text: '${salary?['bankAccount'] ?? ''}');
    final ifsc = TextEditingController(text: '${salary?['bankIfsc'] ?? ''}');

    List<Map<String, Object>> filled(List<({TextEditingController name, TextEditingController amount})> list) => [
          for (final l in list)
            if (l.name.text.trim().isNotEmpty && paiseOf(l.amount.text) != null) {'name': l.name.text.trim(), 'amountPaise': paiseOf(l.amount.text)!},
        ];

    final saved = await showSheet(
      context,
      title: 'Salary of ${i['name']}',
      action: 'Save',
      body: (context, refresh) {
        Widget section(String title, List<({TextEditingController name, TextEditingController amount})> list) => Labelled(
              title,
              Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                for (final l in list)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Row(children: [
                      Expanded(child: Input(l.name, hint: 'Name')),
                      const SizedBox(width: 8),
                      Expanded(child: Input(l.amount, hint: '₹ per month', number: true)),
                      IconButton(tooltip: 'Remove', icon: const Icon(Icons.delete_outline), onPressed: () => refresh(() => list.remove(l))),
                    ]),
                  ),
                if (list.length < 10) OutlinedButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('Add'), onPressed: () => refresh(() => list.add(blank()))),
              ]),
            );
        return [
          section('Earnings each month', earnings),
          section('Fixed deductions (PF, ESI, TDS)', deductions),
          Labelled('Bank account number', Input(account)),
          Labelled('IFSC', Input(ifsc)),
        ];
      },
      save: () async {
        if (filled(earnings).isEmpty) throw ApiException(0, 'Write at least one earning, such as Basic.');
        await api.put('/payroll/salaries/${i['userId']}', {'earnings': filled(earnings), 'deductions': filled(deductions), 'bankAccount': account.text.trim(), 'bankIfsc': ifsc.text.trim().toUpperCase()});
        return true;
      },
    );
    if (saved == true) await reload();
  }

  Future<void> _finalise(Json i, Reload reload) async {
    final extra = TextEditingController(), note = TextEditingController();
    final saved = await showSheet(
      context,
      title: '${i['name']} · ${_monthName(_month)}',
      action: 'Finalise',
      body: (context, refresh) => [
        Text('${rupees(i['netPaise'])} before any change below.', style: inter(13.5, color: Tk.of(context).text2)),
        const SizedBox(height: 10),
        Labelled('Extra or less this month (₹)', Input(extra, number: true), hint: 'Bonus as a plus, advance recovery as a minus.'),
        Labelled('Reason', Input(note)),
      ],
      save: () async {
        final paise = extra.text.trim().isEmpty ? 0 : paiseOf(extra.text);
        if (paise == null) throw ApiException(0, 'The extra amount must be a number.');
        await api.post('/payroll/finalise', {'month': _month, 'userId': i['userId'], 'adjustmentPaise': paise, 'note': note.text.trim()});
        return true;
      },
    );
    if (saved == true) await reload();
  }
}
