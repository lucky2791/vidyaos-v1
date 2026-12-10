import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Canteen menu and stock, pre-orders and sales, as the web app shows them on a phone.

const _gap = SizedBox(height: 10);

class CanteenScreen extends StatefulWidget {
  const CanteenScreen({super.key, required this.api});
  final Api api;
  @override
  State<CanteenScreen> createState() => _CanteenScreenState();
}

class _CanteenScreenState extends State<CanteenScreen> {
  String _tab = 'menu';
  String _day = isoDay(DateTime.now());
  Json? _kid;
  Api get api => widget.api;

  Future<void> _change(Future<void> Function() change, Reload reload, {String? done}) async {
    await attempt(context, change, done: done);
    await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab $_day'),
        title: 'Canteen',
        load: () async => await api.get(
              switch (_tab) { 'orders' => '/canteen/preorders', 'sales' => '/canteen/summary', _ => '/canteen/items' },
              _tab == 'menu' ? null : {'date': _day},
            ) as Json,
        children: (context, d, reload) => [
          Tabs(
            items: const {'menu': 'Menu & stock', 'orders': 'Pre-orders', 'sales': 'Sales'},
            value: _tab,
            onChanged: (v) => setState(() {
              _tab = v;
              _day = isoDay(DateTime.now());
            }),
          ),
          if (_tab != 'menu') Labelled('Day', DateBox(value: _day, onChanged: (v) => setState(() => _day = v))),
          ...switch (_tab) { 'orders' => _orders(d, reload), 'sales' => _sales(d), _ => _menu(d, reload) },
        ],
      );

  List<Widget> _menu(Json d, Reload reload) {
    final items = rows(d['items']), reorder = rows(d['reorder']);
    return [
      if (reorder.isNotEmpty) Note(reorder.map((r) => '${r['name']} (${r['stock']} left)').join(' · '), title: 'Stock to re-order', warn: true),
      FilledButton.icon(
        icon: const Icon(Icons.add, size: 18),
        label: const Text('Add item'),
        onPressed: () async {
          final ok = await formSheet(
            context,
            title: 'Add item',
            action: 'Add',
            fields: const [
              F('name', 'Name'),
              F('category', 'Category', initial: 'Snacks'),
              F('pricePaise', 'Price ₹', kind: Kind.money),
              F('stock', 'Stock', kind: Kind.number, initial: 20),
              F('allergen', 'Allergen (if any)', optional: true),
              F('healthy', 'Counts as a healthy item', kind: Kind.check, optional: true),
            ],
            send: (v) => api.post('/canteen/items', {'allergen': '', ...v}),
          );
          if (ok) await reload();
        },
      ),
      _gap,
      if (items.isEmpty)
        const Empty('No items yet. Add the menu to start selling.')
      else
        CardBox(title: 'Menu', pad: false, child: RowList([for (final i in items) _item(i, reload)])),
    ];
  }

  Widget _item(Json i, Reload reload) {
    final on = i['available'] == true;
    final stock = numberOf(i['stock']).toInt();
    Future<void> sell(String method) async {
      try {
        final r = await api.post('/canteen/sales', {'itemId': i['id'], 'qty': 1, 'method': method}) as Json;
        if (mounted) say(context, '${i['name']} · ${rupees(r['amountPaise'])} · ${r['left']} left');
      } on ApiException catch (e) {
        if (mounted) say(context, e.message);
      }
      await reload();
    }

    Future<void> patch(Json body, {String? done}) => _change(() => api.patch('/canteen/items/${i['id']}', body), reload, done: done);

    return ListRow(
      top: true,
      leading: const IconBox(Icons.restaurant_outlined),
      trailing: Switch(value: on, onChanged: (v) => patch({'available': v})),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        RowText('${i['name']} · ${rupees(i['pricePaise'])}', lines: ['${on ? '$stock left' : 'Switched off'}${'${i['allergen'] ?? ''}'.isNotEmpty ? ' · Allergen: ${i['allergen']}' : ''}']),
        const SizedBox(height: 6),
        Wrap(spacing: 6, children: [if (i['healthy'] == true) const Pill('Healthy', tone: PillTone.ok), if (stock <= 10) const Pill('Low', tone: PillTone.warn)]),
        Wrap(spacing: 8, children: [
          OutlinedButton(onPressed: on && stock > 0 ? () => sell('cash') : null, child: const Text('Sell cash')),
          FilledButton(onPressed: on && stock > 0 ? () => sell('wallet') : null, child: const Text('Sell wallet')),
          TextButton(onPressed: () => patch({'stock': stock + 12}, done: '+12 added to stock'), child: const Text('+12 stock')),
        ]),
      ]),
    );
  }

  Future<void> _newOrder(Reload reload) async {
    final List<Json> menu;
    try {
      menu = rows((await api.get('/canteen/items') as Json)['items']).where((i) => i['available'] == true).toList();
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
      return;
    }
    if (!mounted) return;
    final ok = await formSheet(
      context,
      title: 'Pre-order for ${fullName(_kid!)}',
      action: 'Place order',
      note: 'For ${date(_day)}. Paid at the counter when collected.',
      fields: [
        F('itemId', 'Item', kind: Kind.select, options: {for (final i in menu) '${i['id']}': '${i['name']} · ${rupees(i['pricePaise'])}'}),
        const F('qty', 'Quantity', kind: Kind.number, initial: 1),
        const F('note', 'Note', optional: true),
      ],
      send: (v) => api.post('/canteen/preorders', {'studentId': _kid!['id'], 'forDate': _day, 'note': '', ...v}),
    );
    if (!ok || !mounted) return;
    setState(() => _kid = null);
    await reload();
  }

  List<Widget> _orders(Json d, Reload reload) {
    final items = rows(d['items']), prep = rows(d['prep']);
    return [
      CardBox(
        title: 'New pre-order',
        child: _kid == null
            ? StudentFind(api: api, onPick: (k) => setState(() => _kid = k))
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Picked(_kid!, onChange: () => setState(() => _kid = null)),
                _gap,
                FilledButton(onPressed: () => _newOrder(reload), child: const Text('Choose item')),
              ]),
      ),
      _gap,
      if (prep.isNotEmpty) Note(prep.map((p) => '${p['qty']} × ${p['item']}').join(' · '), title: 'To prepare'),
      CardBox(
        title: 'Queue',
        pad: false,
        child: items.isEmpty
            ? const Empty('No pre-orders for this day')
            : RowList([
                for (final o in items)
                  ListRow(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      RowText('${o['qty']} × ${o['item']} · ${rupees(o['amountPaise'])}', lines: ['${fullName(o)} · ${o['sectionLabel']}${'${o['note'] ?? ''}'.isNotEmpty ? ' · ${o['note']}' : ''}']),
                      const SizedBox(height: 6),
                      Pill('${o['status']}', tone: switch (o['status']) { 'placed' => PillTone.info, 'ready' => PillTone.warn, 'collected' => PillTone.ok, _ => PillTone.plain }),
                      if (o['status'] == 'placed' || o['status'] == 'ready')
                        Wrap(spacing: 8, children: [
                          TextButton(onPressed: () => _move(o, 'cancelled', 'Cancelled', reload), child: const Text('Cancel')),
                          if (o['status'] == 'placed') OutlinedButton(onPressed: () => _move(o, 'ready', 'Marked ready; parent notified', reload), child: const Text('Ready')),
                          FilledButton(onPressed: () => _move(o, 'collected', 'Handed over', reload), child: const Text('Collected')),
                        ]),
                    ]),
                  ),
              ]),
      ),
    ];
  }

  Future<void> _move(Json o, String status, String done, Reload reload) => _change(() => api.post('/canteen/preorders/${o['id']}/status', {'status': status}), reload, done: done);

  List<Widget> _sales(Json d) {
    final t = Tk.of(context);
    final top = rows(d['top']);
    return [
      Stats([('Total · ${d['orders']} orders', rupees(d['totalPaise'])), ('Wallet share', '${d['walletPercent']}%'), ('Healthy items', '${d['healthyPercent']}%')]),
      _gap,
      CardBox(
        title: 'Top items',
        pad: false,
        child: top.isEmpty
            ? const Empty('No sales on this day')
            : RowList([
                for (var i = 0; i < top.length; i++)
                  ListRow(
                    leading: Text('${i + 1}', style: inter(13, color: t.text3)),
                    trailing: Text(rupees(top[i]['amountPaise']), style: inter(14, weight: 700, color: t.text)),
                    child: RowText('${top[i]['name']}', lines: ['${top[i]['sold']} sold']),
                  ),
              ]),
      ),
    ];
  }
}
