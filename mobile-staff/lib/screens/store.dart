import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Store and maintenance: stock, purchase requests, goods receipt, assets,
/// tickets and parent orders, as the web app shows them on a phone.

const _gap = SizedBox(height: 10);

Widget _add(String label, VoidCallback onPressed) =>
    Padding(padding: const EdgeInsets.only(bottom: 10), child: FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: Text(label), onPressed: onPressed));

class StoreScreen extends StatefulWidget {
  const StoreScreen({super.key, required this.api});
  final Api api;
  @override
  State<StoreScreen> createState() => _StoreScreenState();
}

class _StoreScreenState extends State<StoreScreen> {
  String _tab = 'stock';
  String _tag = '';
  /// "Arrived" boxes of the goods receipt, by order line.
  final _received = <String, TextEditingController>{};
  Api get api => widget.api;

  @override
  void dispose() {
    for (final c in _received.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<dynamic> _load() async {
    switch (_tab) {
      case 'requests':
        return api.get('/store/requests');
      case 'orders':
        return api.get('/store/pos');
      case 'tickets':
        return api.get('/store/tickets');
      case 'shop':
        return api.get('/store/orders', {'status': 'all'});
      case 'assets':
        if (_tag.length < 3) return null;
        try {
          return await api.get('/store/assets/by-tag/${Uri.encodeComponent(_tag)}');
        } on ApiException catch (e) {
          if (e.status == 404) return null;
          rethrow;
        }
      default:
        return api.get('/store/items');
    }
  }

  Future<void> _form(String title, List<F> fields, Future<void> Function(Map<String, Object?>) send, Reload reload, {String action = 'Save'}) async {
    if (await formSheet(context, title: title, fields: fields, send: send, action: action)) await reload();
  }

  Future<void> _post(String path, Object? body, Reload reload) async {
    await attempt(context, () => api.post(path, body));
    await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<dynamic>(
        key: ValueKey('$_tab $_tag'),
        title: 'Store & maintenance',
        load: _load,
        children: (context, d, reload) => [
          Tabs(
            items: const {'stock': 'Stock', 'requests': 'Requests', 'orders': 'Goods receipt', 'assets': 'Assets', 'tickets': 'Tickets', 'shop': 'Parent orders'},
            value: _tab,
            onChanged: (v) => setState(() => _tab = v),
          ),
          ...switch (_tab) {
            'requests' => _requests(rows(d), reload),
            'orders' => _orders(rows(d), reload),
            'assets' => _assets(d as Json?, reload),
            'tickets' => _tickets(rows(d), reload),
            'shop' => _shop(rows(d), reload),
            _ => _stock(d as Json, reload),
          },
        ],
      );

  // ── Stock ──

  List<Widget> _stock(Json d, Reload reload) {
    final items = rows(d['items']), low = rows(d['low']);
    return [
      if (low.isNotEmpty) Note(low.map((i) => '${i['name']} (${i['stock']} ${i['unit']})').join(' · '), title: 'Below re-order level', warn: true),
      Row(children: [
        Expanded(
          child: FilledButton(
            onPressed: items.isEmpty
                ? null
                : () => _form(
                      'Issue stock',
                      [
                        const F('department', 'To department', hint: 'Science labs'),
                        const F('receivedBy', 'Received by'),
                        F('itemId', 'Item', kind: Kind.select, options: {for (final i in items) '${i['id']}': '${i['name']} (${i['stock']})'}),
                        const F('qty', 'Quantity', kind: Kind.number),
                      ],
                      (v) async {
                        final r = await api.post('/store/issues', {
                          'department': v['department'],
                          'receivedBy': v['receivedBy'],
                          'lines': [{'itemId': v['itemId'], 'qty': v['qty']}],
                        }) as Json;
                        final under = (r['belowReorder'] as List? ?? const []).join(', ');
                        if (mounted) say(context, under.isEmpty ? 'Issued' : 'Issued. $under is below re-order level.');
                      },
                      reload,
                    ),
            child: const Text('Issue stock'),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: OutlinedButton(
            onPressed: () => _form(
              'Add item',
              const [
                F('name', 'Name'),
                F('unit', 'Unit', optional: true, hint: 'pcs, packs, boxes'),
                F('stock', 'Opening stock', kind: Kind.number, optional: true),
                F('reorderLevel', 'Re-order level', kind: Kind.number, optional: true),
                F('hazard', 'Hazard item (labs only)', kind: Kind.check, optional: true),
              ],
              (v) => api.post('/store/items', {'unit': 'pcs', 'stock': 0, 'reorderLevel': 0, ...v}),
              reload,
            ),
            child: const Text('Add item'),
          ),
        ),
      ]),
      _gap,
      if (items.isEmpty)
        const Empty('No items yet')
      else
        CardBox(
          pad: false,
          child: RowList([
            for (final i in items)
              ListRow(
                trailing: TextButton(
                  onPressed: () => _form(
                    'Price of ${i['name']}',
                    [
                      F('pricePaise', 'Price per unit ₹', kind: Kind.money, initial: i['pricePaise']),
                      F('sellable', 'Parents can order it', kind: Kind.check, initial: i['sellable'], optional: true),
                    ],
                    (v) => api.put('/store/items/${i['id']}/price', v),
                    reload,
                  ),
                  child: const Text('Price'),
                ),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  RowText('${i['name']}', lines: ['${i['stock']} ${i['unit']} in stock · re-order at ${i['reorderLevel']}']),
                  const SizedBox(height: 4),
                  Wrap(spacing: 6, runSpacing: 4, children: [
                    if (i['sellable'] == true && i['pricePaise'] != null) Pill('Parents: ${rupees(i['pricePaise'])}', tone: PillTone.ok),
                    if (i['hazard'] == true) const Pill('Hazard · lab only', tone: PillTone.bad),
                    if (i['low'] == true) const Pill('Low', tone: PillTone.warn),
                  ]),
                ]),
              ),
          ]),
        ),
    ];
  }

  // ── Purchase requests ──

  List<Widget> _requests(List<Json> items, Reload reload) => [
        _add(
          'New request',
          () => _form(
            'Purchase request',
            const [
              F('itemName', 'Item'),
              F('qty', 'Quantity', kind: Kind.number),
              F('estPaise', 'Estimated cost ₹', kind: Kind.money),
              F('neededBy', 'Needed by', kind: Kind.date, optional: true),
              F('reason', 'Reason', kind: Kind.lines, optional: true),
            ],
            (v) => api.post('/store/requests', {'reason': '', ...v}),
            reload,
          ),
        ),
        if (items.isEmpty)
          const Empty('No requests')
        else
          CardBox(
            pad: false,
            child: RowList([
              for (final r in items)
                ListRow(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    RowText('${r['itemName']} × ${r['qty']} · ${rupees(r['estPaise'])}', lines: ['${'${r['reason'] ?? ''}'.isEmpty ? '—' : r['reason']} · approver: ${r['approver']}']),
                    const SizedBox(height: 6),
                    if (r['status'] == 'pending')
                      Wrap(spacing: 8, children: [
                        OutlinedButton(onPressed: () => _post('/store/requests/${r['id']}/decide', {'decision': 'rejected'}, reload), child: const Text('Reject')),
                        FilledButton(onPressed: () => _post('/store/requests/${r['id']}/decide', {'decision': 'approved'}, reload), child: const Text('Approve')),
                      ])
                    else
                      Pill('${r['status']}', tone: r['status'] == 'approved' ? PillTone.ok : PillTone.bad),
                  ]),
                ),
            ]),
          ),
      ];

  // ── Goods receipt ──

  Future<void> _receive(Json po, Reload reload) async {
    final lines = [
      for (final l in rows(po['lines']))
        if (num.tryParse(_received['${l['id']}']?.text.trim() ?? '') case final n? when n > 0) {'lineId': l['id'], 'received': n},
    ];
    if (lines.isEmpty) return say(context, 'Type how many arrived.');
    try {
      final r = await api.post('/store/pos/${po['id']}/grn', {'lines': lines}) as Json;
      for (final l in rows(po['lines'])) {
        _received['${l['id']}']?.clear();
      }
      if (mounted) say(context, '${r['status'] == 'closed' ? 'Fully received' : 'Partly received'}. The bill is payable for ${rupees(r['payablePaise'])}.');
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    }
    await reload();
  }

  List<Widget> _orders(List<Json> orders, Reload reload) {
    final t = Tk.of(context);
    return [
      _add(
        'Record purchase order',
        () => _form(
          'Purchase order',
          const [F('number', 'PO number'), F('vendor', 'Vendor'), F('itemName', 'Item'), F('qty', 'Quantity', kind: Kind.number), F('unitPaise', 'Price per unit ₹', kind: Kind.money, optional: true)],
          (v) => api.post('/store/pos', {
            'number': v['number'],
            'vendor': v['vendor'],
            'lines': [{'itemName': v['itemName'], 'qty': v['qty'], 'unitPaise': v['unitPaise'] ?? 0}],
          }),
          reload,
        ),
      ),
      if (orders.isEmpty) const Empty('No purchase orders'),
      for (final po in orders)
        CardBox(
          title: '${po['number']} · ${po['vendor']}',
          margin: const EdgeInsets.only(bottom: 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Align(alignment: Alignment.centerLeft, child: Pill('${po['status']}', tone: po['status'] == 'closed' ? PillTone.ok : PillTone.warn)),
            for (final l in rows(po['lines']))
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Row(children: [
                  Expanded(child: Text('${l['itemName']} · ${l['receivedQty']} of ${l['orderedQty']}', style: inter(13.5, color: t.text))),
                  if (numberOf(l['receivedQty']) < numberOf(l['orderedQty']) && po['status'] != 'closed')
                    SizedBox(width: 100, child: Input(_received.putIfAbsent('${l['id']}', TextEditingController.new), number: true, hint: 'Arrived')),
                ]),
              ),
            if (po['status'] != 'closed') ...[_gap, FilledButton(onPressed: () => _receive(po, reload), child: const Text('Post goods receipt'))],
          ]),
        ),
    ];
  }

  // ── Assets ──

  List<Widget> _assets(Json? a, Reload reload) {
    final t = Tk.of(context);
    Widget cell(String label, String value) => Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: inter(11.5, color: t.text3)),
            Text(value, style: inter(13.5, weight: 700, color: t.text)),
          ]),
        );
    return [
      SearchBox(hint: 'Asset tag, e.g. AST-0841', initial: _tag, onSearch: (v) => setState(() => _tag = v)),
      _gap,
      _add(
        'Register asset',
        () => _form(
          'Register asset',
          const [
            F('tag', 'Tag'),
            F('name', 'Name'),
            F('location', 'Location', optional: true),
            F('costPaise', 'Cost ₹', kind: Kind.money),
            F('purchasedOn', 'Purchased on', kind: Kind.date),
            F('warrantyUntil', 'Warranty until', kind: Kind.date, optional: true),
          ],
          (v) async {
            await api.post('/store/assets', {'location': '', ...v});
            _tag = '${v['tag']}';
            if (mounted) {
              say(context, 'Asset registered');
              setState(() {});
            }
          },
          reload,
        ),
      ),
      if (a == null)
        Empty(_tag.length >= 3 ? 'No asset with this tag' : 'Type a tag and press search')
      else ...[
        CardBox(
          title: '${a['name']} · ${a['tag']}',
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Align(alignment: Alignment.centerLeft, child: Pill('${a['status']}'.replaceAll('_', ' '), tone: a['status'] == 'in_use' ? PillTone.ok : a['status'] == 'repair' ? PillTone.warn : PillTone.plain)),
            const SizedBox(height: 6),
            Text('${a['location'] ?? ''}'.isEmpty ? 'No location' : '${a['location']}', style: inter(12.5, color: t.text2)),
            _gap,
            Row(children: [
              cell('Cost', rupees(a['costPaise'])),
              cell('Book value', rupees(a['bookValuePaise'])),
              cell('Warranty', a['warrantyUntil'] == null ? '—' : '${a['warrantyEnded'] == true ? 'Ended ' : ''}${date(a['warrantyUntil'])}'),
            ]),
            _gap,
            Wrap(spacing: 8, runSpacing: 6, children: [
              OutlinedButton(onPressed: () => _form('Move asset', const [F('location', 'New location')], (v) => api.post('/store/assets/${a['id']}/move', v), reload), child: const Text('Move location')),
              OutlinedButton(
                onPressed: () => _form('Log service', const [F('note', 'What was done'), F('costPaise', 'Cost ₹', kind: Kind.money, optional: true)], (v) => api.post('/store/assets/${a['id']}/service', {'costPaise': 0, ...v}), reload),
                child: const Text('Log service'),
              ),
              FilledButton.icon(
                icon: const Icon(Icons.build_outlined, size: 18),
                label: const Text('Raise ticket'),
                onPressed: () => _form('Raise ticket', const [F('title', 'Problem'), F('detail', 'Details', kind: Kind.lines, optional: true)], (v) async {
                  await api.post('/store/tickets', {'detail': '', ...v, 'assetId': a['id']});
                  if (mounted) say(context, 'Ticket raised');
                }, reload),
              ),
            ]),
          ]),
        ),
        _gap,
        CardBox(
          title: 'History',
          pad: false,
          child: rows(a['history']).isEmpty
              ? const Empty('No history yet')
              : RowList([
                  for (final h in rows(a['history'])) ListRow(child: RowText('${h['note']}', lines: ['${date(h['onDate'])}${numberOf(h['costPaise']) > 0 ? ' · ${rupees(h['costPaise'])}' : ''}'])),
                ]),
        ),
      ],
    ];
  }

  // ── Tickets and parent orders ──

  List<Widget> _tickets(List<Json> items, Reload reload) => [
        if (items.isEmpty)
          const Empty('No tickets')
        else
          CardBox(
            pad: false,
            child: RowList([
              for (final x in items)
                ListRow(
                  trailing: x['status'] == 'open'
                      ? OutlinedButton(onPressed: () => _post('/store/tickets/${x['id']}/done', null, reload), child: const Text('Mark done'))
                      : const Pill('Done', tone: PillTone.ok),
                  child: RowText('${x['title']}', lines: ['${'${x['detail'] ?? ''}'.isEmpty ? '—' : x['detail']} · from ${x['source']}']),
                ),
            ]),
          ),
      ];

  List<Widget> _shop(List<Json> items, Reload reload) => [
        if (items.isEmpty)
          const Empty('No orders from parents')
        else
          CardBox(
            pad: false,
            child: RowList([
              for (final o in items)
                ListRow(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    RowText('${fullName(o)} · ${rupees(o['totalPaise'])}', lines: ['${rows(o['lines']).map((l) => '${l['name']} × ${l['qty']}').join(', ')} · ${date(o['createdAt'])}']),
                    const SizedBox(height: 6),
                    if (o['status'] == 'placed')
                      FilledButton(onPressed: () => _post('/store/orders/${o['id']}/ready', null, reload), child: const Text('Pack (takes stock)'))
                    else if (o['status'] == 'ready')
                      FilledButton(onPressed: () => _post('/store/orders/${o['id']}/collected', null, reload), child: const Text('Handed over, paid'))
                    else
                      Pill('${o['status']}', tone: o['status'] == 'cancelled' ? PillTone.bad : PillTone.ok),
                  ]),
                ),
            ]),
          ),
      ];
}
