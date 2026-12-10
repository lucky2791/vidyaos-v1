import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Front office (calls, lost and found, petty cash), fuel and service, and the
/// audit log, as the web app shows them on a phone.

String _time(dynamic v) {
  final d = DateTime.tryParse('${v ?? ''}')?.toLocal();
  return d == null ? '' : '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}

Widget _add(String label, VoidCallback onPressed) =>
    Padding(padding: const EdgeInsets.only(bottom: 10), child: FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: Text(label), onPressed: onPressed));

class FrontOfficeScreen extends StatefulWidget {
  const FrontOfficeScreen({super.key, required this.api});
  final Api api;
  @override
  State<FrontOfficeScreen> createState() => _FrontOfficeScreenState();
}

class _FrontOfficeScreenState extends State<FrontOfficeScreen> {
  late final _tabs = {
    if (widget.api.can('office.manage')) 'calls': 'Calls',
    if (widget.api.can('office.manage')) 'found': 'Lost & found',
    if (widget.api.can('pettycash.manage')) 'cash': 'Petty cash',
  };
  late String _tab = _tabs.keys.firstOrNull ?? 'calls';

  Api get api => widget.api;

  Future<void> _form(String title, List<F> fields, Future<void> Function(Map<String, Object?>) send, Reload reload) async {
    if (await formSheet(context, title: title, fields: fields, send: send)) await reload();
  }

  Future<void> _mark(Json item, String status, Reload reload) async {
    final path = '/office/found/${item['id']}/status';
    if (status == 'claimed') {
      return _form('Collected', const [F('claimedBy', 'Who collected it?')], (v) => api.post(path, {'status': status, ...v}), reload);
    }
    await attempt(context, () => api.post(path, {'status': status}), done: 'Updated');
    await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey(_tab),
        title: 'Front office',
        load: () async => await api.get(switch (_tab) { 'found' => '/office/found', 'cash' => '/office/petty-cash', _ => '/office/calls' }) as Json,
        children: (context, d, reload) {
          final items = rows(d['items']);
          return [
            Tabs(items: _tabs, value: _tab, onChanged: (v) => setState(() => _tab = v)),
            if (_tab == 'calls') ...[
              Stats([('Calls today', '${d['calls']}'), ('Missed', '${d['missed']}'), ('Leads', '${d['leads']}')]),
              const SizedBox(height: 10),
              _add('Log a call', () => _form(
                    'Log a call',
                    const [
                      F('caller', 'Caller'),
                      F('phone', 'Phone', kind: Kind.phone, optional: true),
                      F('purpose', 'Purpose', kind: Kind.select, options: {'admission': 'Admission', 'fees': 'Fees', 'transport': 'Transport', 'complaint': 'Complaint', 'other': 'Other'}),
                      F('status', 'Outcome', kind: Kind.select, options: {'done': 'Done', 'lead': 'New lead', 'later': 'Call back later', 'missed': 'Missed'}),
                      F('note', 'Note', kind: Kind.lines, optional: true),
                    ],
                    (v) => api.post('/office/calls', {'phone': '', 'note': '', ...v}),
                    reload,
                  )),
              if (items.isEmpty) const Empty('No calls logged today'),
              for (final c in items)
                Item(
                  title: '${c['caller']}',
                  subtitle: [_time(c['createdAt']), c['purpose'], c['note']].where((x) => x != null && '$x'.isNotEmpty).join(' · '),
                  trailing: Pill('${c['status']}', tone: switch (c['status']) { 'done' => PillTone.ok, 'lead' => PillTone.info, 'later' => PillTone.warn, _ => PillTone.bad }),
                ),
            ],
            if (_tab == 'found') ...[
              Row(children: [
                Expanded(child: OutlinedButton(onPressed: () => _form('Found item', const [F('description', 'What is it?'), F('place', 'Where was it found?', optional: true)], (v) => api.post('/office/found', {'place': '', ...v}), reload), child: const Text('Found item'))),
                const SizedBox(width: 8),
                Expanded(child: OutlinedButton(onPressed: () => _form('Reported lost', const [F('description', 'What was lost?'), F('reporter', 'Parent or student name'), F('phone', 'Phone', kind: Kind.phone, optional: true)], (v) => api.post('/office/lost', {'phone': '', ...v}), reload), child: const Text('Reported lost'))),
              ]),
              const SizedBox(height: 10),
              for (final m in rows(d['matches']))
                Note('“${m['found']}” may be what ${m['reporter']} lost: “${m['lost']}”. Phone ${m['phone'] ?? '—'}. Check with them before handing over.', title: 'Possible match', warn: true),
              if (items.isEmpty)
                const Empty('Nothing recorded')
              else
                CardBox(
                  pad: false,
                  child: RowList([
                    for (final i in items)
                      ListRow(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          RowText('${i['description']}', lines: [
                            [i['place'], date(i['foundOn']), if (i['claimedBy'] != null) 'collected by ${i['claimedBy']}'].where((x) => x != null && '$x'.isNotEmpty).join(' · '),
                          ]),
                          const SizedBox(height: 6),
                          Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                            Pill('${i['status']}'.replaceAll('_', ' '), tone: i['status'] == 'claimed' ? PillTone.ok : i['status'] == 'owner_told' ? PillTone.info : PillTone.plain),
                            if (i['status'] == 'unclaimed') TextButton(onPressed: () => _mark(i, 'owner_told', reload), child: const Text('Owner told')),
                            if (i['status'] != 'claimed') TextButton(onPressed: () => _mark(i, 'claimed', reload), child: const Text('Collected')),
                          ]),
                        ]),
                      ),
                  ]),
                ),
            ],
            if (_tab == 'cash') ...[
              Stats([('Balance', rupees(d['balancePaise'])), ('Spent this month', rupees(d['spentThisMonthPaise'])), ('Entries', '${d['entriesThisMonth']}'), ('Limit', rupees(d['limitPaise']))]),
              if (d['low'] == true) const Note('Cash is low. Ask for a top-up.', warn: true),
              const SizedBox(height: 10),
              Row(children: [
                for (final k in const [('spend', 'Add spend'), ('topup', 'Top-up')])
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: OutlinedButton(
                        onPressed: () => _form(
                          k.$2,
                          [
                            F('head', 'Head', hint: k.$1 == 'spend' ? 'Courier, tea, photocopy…' : 'Bank'),
                            const F('amountPaise', 'Amount ₹', kind: Kind.money),
                            if (k.$1 == 'spend') const F('billRef', 'Bill number'),
                            const F('note', 'Note', optional: true),
                          ],
                          (v) => api.post('/office/petty-cash', {'kind': k.$1, 'note': '', ...v}),
                          reload,
                        ),
                        child: Text(k.$2),
                      ),
                    ),
                  ),
              ]),
              const SizedBox(height: 10),
              if (items.isEmpty) const Empty('No entries yet'),
              for (final e in items)
                Item(
                  title: '${e['head']}',
                  subtitle: [date(e['entryDate']), if (e['billRef'] != null) 'bill ${e['billRef']}', e['note']].where((x) => x != null && '$x'.isNotEmpty).join(' · '),
                  trailing: Text('${e['kind'] == 'topup' ? '+' : '−'}${rupees(e['amountPaise'])}', style: inter(14, weight: 700, color: e['kind'] == 'topup' ? Tk.of(context).ok : Tk.of(context).text)),
                ),
            ],
          ];
        },
      );
}

class FuelScreen extends StatefulWidget {
  const FuelScreen({super.key, required this.api});
  final Api api;
  @override
  State<FuelScreen> createState() => _FuelScreenState();
}

class _FuelScreenState extends State<FuelScreen> {
  String _vehicle = '';

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey(_vehicle),
        title: 'Fuel & service',
        load: () async => _vehicle.length < 3 ? <String, dynamic>{} : await widget.api.get('/transport/fuel', {'vehicleNo': _vehicle}) as Json,
        children: (context, d, reload) {
          final t = Tk.of(context);
          final trend = rows(d['trend']);
          final entries = rows(d['entries']);
          final best = trend.fold<num>(1, (m, x) => numberOf(x['kmPerLitre']) > m ? numberOf(x['kmPerLitre']) : m);
          return [
            Labelled('Vehicle number', SearchBox(hint: 'UP32 KT 4471', initial: _vehicle, onSearch: (v) => setState(() => _vehicle = v))),
            if (_vehicle.length < 3)
              const Empty('Enter a vehicle number to see mileage, cost per km and when it is next due for service.')
            else ...[
              _add('Add entry', () async {
                final ok = await formSheet(
                  context,
                  title: 'Add entry',
                  fields: const [
                    F('kind', 'Type', kind: Kind.select, options: {'fuel': 'Fuel', 'service': 'Service / repair'}),
                    F('odometerKm', 'Odometer (km)', kind: Kind.number),
                    F('litres', 'Litres (fuel only)', kind: Kind.number, optional: true),
                    F('amountPaise', 'Amount ₹', kind: Kind.money),
                    F('note', 'Note', optional: true),
                  ],
                  send: (v) => widget.api.post('/transport/fuel', {'vehicleNo': _vehicle, 'note': '', ...v}),
                );
                if (ok) await reload();
              }),
              Stats([
                ('Mileage', d['kmPerLitre'] == null ? '—' : '${d['kmPerLitre']} km/L'),
                ('Cost / km', d['costPerKmPaise'] == null ? '—' : rupees(d['costPerKmPaise'])),
                ('Next service in', d['nextServiceInKm'] == null ? '—' : '${d['nextServiceInKm']} km'),
              ]),
              if (trend.isNotEmpty)
                CardBox(
                  title: 'Mileage trend',
                  child: SizedBox(
                    height: 80,
                    child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                      for (final x in trend)
                        Expanded(
                          child: Tooltip(
                            message: '${date(x['onDate'])}: ${x['kmPerLitre']} km/L',
                            child: Container(height: 80 * numberOf(x['kmPerLitre']) / best, margin: const EdgeInsets.symmetric(horizontal: 3), decoration: BoxDecoration(color: t.brand, borderRadius: BorderRadius.circular(4))),
                          ),
                        ),
                    ]),
                  ),
                ),
              const SizedBox(height: 10),
              if (entries.isEmpty) const Empty('No entries yet'),
              for (final e in entries)
                Item(
                  title: '${e['kind'] == 'fuel' ? 'Diesel ${e['litres']} L' : 'Service'} · ${rupees(e['amountPaise'])}',
                  subtitle: [date(e['onDate']), 'odometer ${e['odometerKm']}', e['note']].where((x) => x != null && '$x'.isNotEmpty).join(' · '),
                  trailing: e['kind'] == 'service' ? const Pill('Service', tone: PillTone.ok) : null,
                ),
            ],
          ];
        },
      );
}

class AuditScreen extends StatefulWidget {
  const AuditScreen({super.key, required this.api});
  final Api api;
  @override
  State<AuditScreen> createState() => _AuditScreenState();
}

class _AuditScreenState extends State<AuditScreen> {
  String _action = '', _from = '', _to = '';
  int _page = 1;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey((_action, _from, _to, _page)),
        title: 'Audit log',
        load: () async => await widget.api.get('/audit', {'action': _action, 'from': _from, 'to': _to, 'page': '$_page', 'pageSize': '40'}) as Json,
        children: (context, d, reload) {
          final t = Tk.of(context);
          final items = rows(d['items']);
          return [
            Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text('Every change in this school — who, what and when. Entries cannot be edited or deleted.', style: inter(12.5, color: t.text2))),
            Pick(value: _action, options: {'': 'All areas', for (final a in (d['actions'] as List? ?? const [])) '$a': '$a'}, onChanged: (v) => setState(() { _action = v; _page = 1; })),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(child: DateBox(value: _from, onChanged: (v) => setState(() { _from = v; _page = 1; }))),
              const SizedBox(width: 8),
              Expanded(child: DateBox(value: _to, onChanged: (v) => setState(() { _to = v; _page = 1; }))),
            ]),
            const SizedBox(height: 12),
            if (items.isEmpty)
              const Empty('No entries')
            else
              CardBox(
                pad: false,
                child: RowList([
                  for (final a in items)
                    ListRow(
                      child: RowText('${a['action']}', lines: [
                        '${a['userName'] ?? 'System'} · ${dateTime(a['createdAt'])}',
                        (a['meta'] as Map? ?? const {}).entries.where((e) => e.value != null && e.value is! Map && e.value is! List).map((e) => '${e.key}: ${e.value}').join(' · '),
                      ]),
                    ),
                ]),
              ),
            Pager(page: _page, pageSize: 40, total: numberOf(d['total']).toInt(), onPage: (p) => setState(() => _page = p)),
          ];
        },
      );
}
