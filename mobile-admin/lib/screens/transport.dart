import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// School buses and the pickup check, as the web app shows them on a phone.

const _gap = SizedBox(height: 10);

// ── School buses ─────────────────────────────────────────────────────────

class BusesScreen extends StatefulWidget {
  const BusesScreen({super.key, required this.api});
  final Api api;
  @override
  State<BusesScreen> createState() => _BusesScreenState();
}

class _BusesScreenState extends State<BusesScreen> {
  List<Json>? _routes;
  Object? _error;
  String _open = '';
  Timer? _poll;
  Api get api => widget.api;

  @override
  void initState() {
    super.initState();
    _load();
    // The buses move: ask again every 15 seconds, as the web app does.
    _poll = Timer.periodic(const Duration(seconds: 15), (_) => _load());
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final r = rows(await api.get('/transport/routes'));
      if (mounted) {
        setState(() {
          _routes = r;
          _error = null;
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _edit([Json? route]) async {
    List<Json> drivers;
    try {
      drivers = rows(await api.get('/transport/drivers'));
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
      return;
    }
    if (!mounted) return;
    final ok = await formSheet(
      context,
      title: route == null ? 'Add route' : 'Edit route',
      fields: [
        F('name', 'Route name', initial: route?['name'], hint: 'e.g. Route 2 · Lanka'),
        F('vehicleNo', 'Vehicle number', initial: route?['vehicleNo']),
        F('driverId', 'Driver', kind: Kind.select, optional: true, initial: route?['driverId'], options: {for (final d in drivers) '${d['id']}': '${d['name']}'}),
      ],
      send: (v) {
        final body = {'driverId': null, ...v};
        return route == null ? api.post('/transport/routes', body) : api.put('/transport/routes/${route['id']}', body);
      },
    );
    if (ok) await _load();
  }

  Future<void> _delete(Json route) async {
    if (await confirmSheet(context, title: 'Delete this route?', body: 'Its stops, riders and past trips are removed.', action: 'Delete', run: () => api.delete('/transport/routes/${route['id']}'))) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final routes = _routes;
    return Scaffold(
      backgroundColor: t.bg,
      body: Column(children: [
        const PageHeader(title: 'School buses'),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _load,
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 40), physics: const AlwaysScrollableScrollPhysics(), children: [
              if (_error != null && routes == null) Note('$_error', tone: Tone.bad),
              if (routes == null && _error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
              if (routes != null) ...[
                FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('Add route'), onPressed: () => _edit()),
                _gap,
                if (routes.isEmpty) const Empty('No bus routes yet. Add a route, then give it a driver, stops and students. Create the driver under Staff & roles with the Driver role.'),
                for (final r in routes) _route(r, t),
              ],
            ]),
          ),
        ),
      ]),
    );
  }

  Widget _route(Json r, Tk t) {
    final riders = numberOf(r['riders']).toInt();
    final lat = r['lat'] as num?, lng = r['lng'] as num?;
    final open = _open == r['id'];
    return CardBox(
      margin: const EdgeInsets.only(bottom: 10),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        RowText('${r['name']} · ${r['vehicleNo']}', lines: ['${r['driverName'] ?? 'No driver yet'} · $riders ${riders == 1 ? 'student' : 'students'}']),
        const SizedBox(height: 8),
        Align(
          alignment: Alignment.centerLeft,
          child: r['direction'] != null ? Pill('${r['direction'] == 'pickup' ? 'Pickup' : 'Drop'} since ${clock(r['startedAt'])}', tone: PillTone.ok) : const Pill('Not running'),
        ),
        _gap,
        Wrap(spacing: 8, runSpacing: 6, children: [
          OutlinedButton(onPressed: () => setState(() => _open = open ? '' : '${r['id']}'), child: Text(open ? 'Hide stops and students' : 'Stops and students')),
          TextButton(onPressed: () => _edit(r), child: const Text('Edit route')),
          TextButton(onPressed: () => _delete(r), child: Text('Delete', style: TextStyle(color: t.bad))),
        ]),
        if (lat != null && lng != null) ...[
          _gap,
          SizedBox(height: 220, child: _BusMap(key: ValueKey('map ${r['id']}'), at: LatLng(lat.toDouble(), lng.toDouble()))),
          Padding(padding: const EdgeInsets.only(top: 4), child: Text('Last seen ${timeAgo(r['locatedAt'])}', style: inter(11.5, color: t.text3))),
        ],
        if (open) _RouteDetail(key: ValueKey('detail ${r['id']}'), api: api, routeId: '${r['id']}', changed: _load),
      ]),
    );
  }
}

class _BusMap extends StatefulWidget {
  const _BusMap({super.key, required this.at});
  final LatLng at;
  @override
  State<_BusMap> createState() => _BusMapState();
}

class _BusMapState extends State<_BusMap> {
  final _map = MapController();

  @override
  void didUpdateWidget(_BusMap old) {
    super.didUpdateWidget(old);
    if (old.at != widget.at) _map.move(widget.at, _map.camera.zoom);
  }

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(Tk.r),
        child: FlutterMap(
          mapController: _map,
          options: MapOptions(initialCenter: widget.at, initialZoom: 15, minZoom: 4, maxZoom: 19),
          children: [
            TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', userAgentPackageName: 'com.ethersoftex.vidyaos', errorTileCallback: (tile, error, stack) {}),
            MarkerLayer(markers: [
              Marker(
                point: widget.at,
                width: 44,
                height: 44,
                child: Container(
                  decoration: BoxDecoration(color: Tk.of(context).brand, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 3)),
                  child: const Icon(Icons.directions_bus, color: Colors.white, size: 22),
                ),
              ),
            ]),
            const SimpleAttributionWidget(source: Text('© OpenStreetMap contributors')),
          ],
        ),
      );
}

/// Stops and riders of one route.
class _RouteDetail extends StatefulWidget {
  const _RouteDetail({super.key, required this.api, required this.routeId, required this.changed});
  final Api api;
  final String routeId;
  final Future<void> Function() changed;
  @override
  State<_RouteDetail> createState() => _RouteDetailState();
}

class _RouteDetailState extends State<_RouteDetail> {
  Json? _d;
  Object? _error;
  final _stop = TextEditingController();
  Api get api => widget.api;
  String get _path => '/transport/routes/${widget.routeId}';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _stop.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final d = await api.get(_path) as Json;
      if (mounted) setState(() => _d = d);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<bool> _run(Future<void> Function() change) async {
    final ok = await attempt(context, change);
    await _load();
    await widget.changed();
    return ok;
  }

  Future<bool> _saveStops(List<Json> stops) => _run(() => api.put('$_path/stops', {
        'stops': [
          for (final s in stops) {if (s['id'] != null) 'id': s['id'], 'name': s['name']},
        ],
      }));

  Future<bool> _setRider(Object? studentId, String stopId) => _run(() => api.put('/transport/riders/$studentId', {'routeId': widget.routeId, 'stopId': stopId.isEmpty ? null : stopId}));

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final d = _d;
    if (d == null) {
      return Padding(padding: const EdgeInsets.all(16), child: _error != null ? Note('$_error', tone: Tone.bad) : const Center(child: CircularProgressIndicator()));
    }
    final stops = rows(d['stops']), riders = rows(d['riders']);
    Widget head(String s) => Padding(padding: const EdgeInsets.only(top: 14, bottom: 8), child: Text(s, style: inter(13.5, weight: 700, color: t.text)));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      head('Stops, in order'),
      if (stops.isEmpty) Text('No stops yet', style: inter(12.5, color: t.text2)),
      Wrap(spacing: 8, runSpacing: 6, children: [
        for (final s in stops) InputChip(label: Text('${s['name']}', style: inter(13, color: t.text)), deleteButtonTooltipMessage: 'Remove stop', onDeleted: () => _saveStops([for (final x in stops) if (x['id'] != s['id']) x])),
      ]),
      _gap,
      Row(children: [
        Expanded(child: TextField(controller: _stop, maxLength: 60, style: inter(16, color: t.text), decoration: const InputDecoration(hintText: 'Add a stop', counterText: ''))),
        const SizedBox(width: 8),
        OutlinedButton(
          onPressed: () async {
            final name = _stop.text.trim();
            if (name.length < 2) return say(context, 'Type the name of the stop.');
            if (await _saveStops([...stops, {'name': name}])) _stop.clear();
          },
          child: const Text('Add stop'),
        ),
      ]),
      head('Students (${riders.length})'),
      StudentFind(
        api: api,
        hint: 'Find a student to add (name or admission no.)',
        onPick: (k) => riders.any((r) => r['studentId'] == k['id']) ? say(context, '${fullName(k)} is already on this bus.') : _setRider(k['id'], ''),
      ),
      for (final r in riders)
        Padding(
          padding: const EdgeInsets.only(top: 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('${r['name']} · ${r['sectionLabel']}', style: inter(13.5, color: t.text, height: 1.5)),
            Row(children: [
              Expanded(
                child: Pick(
                  value: '${r['stopId'] ?? ''}',
                  options: {'': 'No stop', for (final s in stops) '${s['id']}': '${s['name']}'},
                  onChanged: (v) => _setRider(r['studentId'], v),
                ),
              ),
              IconButton(tooltip: 'Remove ${r['name']} from bus', icon: Icon(Icons.delete_outline, color: t.bad), onPressed: () => _run(() => api.delete('/transport/riders/${r['studentId']}'))),
            ]),
          ]),
        ),
    ]);
  }
}

// ── Pickup check ─────────────────────────────────────────────────────────

class PickupCheckScreen extends StatefulWidget {
  const PickupCheckScreen({super.key, required this.api});
  final Api api;
  @override
  State<PickupCheckScreen> createState() => _PickupCheckScreenState();
}

class _PickupCheckScreenState extends State<PickupCheckScreen> {
  final _code = TextEditingController();
  Json? _pass;
  String? _error;
  bool _busy = false;
  Api get api => widget.api;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _check() async {
    final code = _code.text.trim();
    if (code.length != 6) return say(context, 'Type the 6-digit code.');
    FocusScope.of(context).unfocus();
    try {
      final r = await api.get('/pickup/lookup', {'code': code}) as Json;
      if (mounted) {
        setState(() {
          _pass = r;
          _error = null;
        });
      }
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _pass = null;
          _error = e.message;
        });
      }
    }
  }

  Future<void> _confirm(Reload reload) async {
    final p = _pass!;
    setState(() => _busy = true);
    if (await attempt(context, () => api.post('/pickup/${p['id']}/confirm'), done: '${p['studentName']} handed over — parents are being notified')) await _check();
    if (mounted) setState(() => _busy = false);
    await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Pickup check',
        sub: 'Check the pass and the person before handing over',
        load: () async => rows(await api.get('/pickup/today')),
        children: (context, today, reload) {
          final t = Tk.of(context);
          final p = _pass;
          return [
            Row(children: [
              Expanded(
                child: TextField(
                  controller: _code,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  onSubmitted: (_) => _check(),
                  style: inter(18, weight: 700, color: t.text),
                  decoration: const InputDecoration(hintText: '6-digit code', counterText: ''),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton.icon(icon: const Icon(Icons.search, size: 18), label: const Text('Check'), onPressed: _check),
            ]),
            _gap,
            if (_error != null) Note(_error!, tone: Tone.bad),
            if (p != null)
              CardBox(
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text('${p['studentName']} · ${p['sectionLabel']}', style: display(19, weight: 750, color: t.text)),
                  const SizedBox(height: 8),
                  Text('Collected by ${p['personName']} (${p['relation']})${p['phone'] != null && '${p['phone']}'.isNotEmpty ? ' · ${p['phone']}' : ''}', style: inter(14.5, color: t.text, height: 1.4)),
                  const SizedBox(height: 4),
                  Text('Pass made by ${p['requestedByName'] ?? 'a parent'}', style: inter(12.5, color: t.text2)),
                  _gap,
                  if (p['usedAt'] != null)
                    Note('Already used at ${clock(p['usedAt'])}${p['usedByName'] != null ? ' · ${p['usedByName']}' : ''}.', warn: true)
                  else
                    FilledButton.icon(icon: const Icon(Icons.check_circle_outline), label: const Text('Hand over'), onPressed: _busy ? null : () => _confirm(reload)),
                ]),
              ),
            const Heading('Today\'s passes'),
            CardBox(
              pad: false,
              child: today.isEmpty
                  ? const Empty('No passes for today')
                  : RowList([
                      for (final x in today)
                        ListRow(
                          trailing: Pill(x['usedAt'] != null ? 'Left ${clock(x['usedAt'])}' : 'Waiting', tone: x['usedAt'] != null ? PillTone.ok : PillTone.warn),
                          child: RowText('${x['studentName']} · ${x['sectionLabel']}', lines: ['${x['personName']} (${x['relation']})']),
                        ),
                    ]),
            ),
          ];
        },
      );
}
