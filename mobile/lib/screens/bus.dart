import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

/// The child's bus: route, and while a trip runs a live map that follows the bus.
class BusScreen extends StatefulWidget {
  const BusScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  State<BusScreen> createState() => _BusScreenState();
}

class _BusScreenState extends State<BusScreen> {
  final _map = MapController();
  Timer? _timer;
  Reload? _reload;
  Json? _last;
  bool _follow = true;
  LatLng? _shown;

  @override
  void initState() {
    super.initState();
    // The bus position changes every few seconds; the page keeps up by itself.
    _timer = Timer.periodic(const Duration(seconds: 8), (_) => _reload?.call());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _map.dispose();
    super.dispose();
  }

  Future<Json> _load() async {
    try {
      return _last = await widget.api.get('/parent/children/${widget.child['id']}/bus') as Json;
    } catch (_) {
      // A missed round must not blank a map that is on screen.
      if (_last != null) return _last!;
      rethrow;
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final child = widget.child;
    return LoadPage<Json>(
      title: 'School bus · ${child['firstName']}',
      load: _load,
      children: (context, d, reload) {
        _reload = reload;
        final route = d['route'] as Json?;
        final trip = d['trip'] as Json?;
        if (route == null) return const [Empty('Your child is not on a bus route.')];
        final has = trip != null && trip['lat'] != null && trip['lng'] != null;
        final at = has ? LatLng(numberOf(trip['lat']).toDouble(), numberOf(trip['lng']).toDouble()) : null;
        if (at != null && _follow && at != _shown) {
          _shown = at;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            try {
              _map.move(at, _map.camera.zoom);
            } catch (_) {}
          });
        }
        final status = trip?['childStatus'];
        return [
          if (trip != null)
            Surface(
              child: Row(children: [
                Container(
                  width: 10,
                  height: 10,
                  decoration: BoxDecoration(color: t.ok, shape: BoxShape.circle),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    status == 'boarded'
                        ? '${child['firstName']} is on the bus'
                        : status == 'dropped'
                            ? '${child['firstName']} has been dropped'
                            : trip['direction'] == 'drop'
                                ? 'Bus is bringing the children home'
                                : 'Bus is on the way to pick up',
                    style: inter(14, weight: 700, color: t.text),
                  ),
                ),
                Tag('LIVE', tone: Tone.ok),
              ]),
            ),
          if (trip != null) const SizedBox(height: 12),
          if (trip != null && !has)
            const Empty('Waiting for the bus location. The driver’s phone has not sent it yet.')
          else if (at != null)
            CardBox(
              pad: false,
              margin: const EdgeInsets.only(bottom: 12),
              child: SizedBox(
                height: 340,
                child: Stack(children: [
                  FlutterMap(
                    mapController: _map,
                    options: MapOptions(
                      initialCenter: at,
                      initialZoom: 16,
                      minZoom: 4,
                      maxZoom: 19,
                      onPositionChanged: (_, byGesture) {
                        if (byGesture && _follow) setState(() => _follow = false);
                      },
                    ),
                    children: [
                      TileLayer(
                        urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                        userAgentPackageName: 'com.ethersoftex.vidyaos',
                        errorTileCallback: (tile, error, stack) {},
                      ),
                      MarkerLayer(markers: [
                        Marker(
                          point: at,
                          width: 52,
                          height: 52,
                          child: Container(
                            decoration: BoxDecoration(
                              color: t.brand,
                              shape: BoxShape.circle,
                              border: Border.all(color: Colors.white, width: 3),
                              boxShadow: const [BoxShadow(color: Color(0x55000000), blurRadius: 8)],
                            ),
                            child: const Icon(Icons.directions_bus, color: Colors.white, size: 26),
                          ),
                        ),
                      ]),
                      const SimpleAttributionWidget(source: Text('© OpenStreetMap contributors')),
                    ],
                  ),
                  Positioned(
                    right: 10,
                    top: 10,
                    child: Material(
                      color: t.surface,
                      shape: const CircleBorder(),
                      elevation: 2,
                      child: IconButton(
                        tooltip: 'Follow the bus',
                        icon: Icon(_follow ? Icons.my_location : Icons.location_searching, color: t.brand),
                        onPressed: () {
                          setState(() => _follow = true);
                          _map.move(at, 16);
                        },
                      ),
                    ),
                  ),
                ]),
              ),
            ),
          if (has)
            Padding(
              padding: const EdgeInsets.only(bottom: 12, left: 2),
              child: Text('Location updated ${timeAgo(trip['locatedAt'])} · refreshes by itself', style: inter(12, color: t.text3)),
            ),
          if (trip == null) const Note('The bus is not on a trip right now. The map appears here when it starts.'),
          Item(
            leading: const Icon(Icons.directions_bus),
            title: '${route['routeName']}',
            subtitle: [
              'Vehicle ${route['vehicleNo'] ?? '—'}',
              if (route['driverName'] != null) 'Driver ${route['driverName']}',
              if (route['stopName'] != null) 'Stop ${route['stopName']}',
            ].join('\n'),
          ),
          if (trip != null) Item(title: 'Trip started', subtitle: dateTime(trip['startedAt'])),
        ];
      },
    );
  }
}
