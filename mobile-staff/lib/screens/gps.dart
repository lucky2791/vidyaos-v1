import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Staff mark their own attendance from the phone, only at school; HR sets where
/// school is. The location is read when a button is pressed, never in between.

/// One reading of where the phone is, with a plain message when it cannot be had.
Future<Map<String, Object>> readPlace() async {
  if (!await Geolocator.isLocationServiceEnabled()) throw ApiException(0, 'Switch on location (GPS) on your phone.');
  var allowed = await Geolocator.checkPermission();
  if (allowed == LocationPermission.denied) allowed = await Geolocator.requestPermission();
  if (allowed == LocationPermission.denied || allowed == LocationPermission.deniedForever) {
    throw ApiException(0, 'Allow location for this app in the phone settings.');
  }
  try {
    final p = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 30)));
    return {'lat': p.latitude, 'lng': p.longitude, 'accuracy': p.accuracy, 'mocked': p.isMocked};
  } on TimeoutException {
    throw ApiException(0, 'Your location could not be found. Step into the open and try again.');
  }
}

/// A name for this installation, made once, so one phone serves one person.
Future<String> _deviceId(Api api) async {
  final saved = await api.store.read('vos.device');
  if (saved != null) return saved;
  final random = Random.secure();
  final made = List.generate(32, (_) => random.nextInt(16).toRadixString(16)).join();
  await api.store.write('vos.device', made);
  return made;
}

class GpsScreen extends StatefulWidget {
  const GpsScreen({super.key, required this.api, this.place = readPlace});
  final Api api;
  final Future<Map<String, Object>> Function() place;
  @override
  State<GpsScreen> createState() => _GpsScreenState();
}

class _GpsScreenState extends State<GpsScreen> {
  String _tab = 'me';
  bool _busy = false;
  Api get api => widget.api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey(_tab),
        title: 'Check in',
        load: () async => await api.get(_tab == 'me' ? '/hr/gps/me' : '/hr/gps/settings') as Json,
        children: (context, d, reload) => [
          if (api.can('hr.manage')) Tabs(items: const {'me': 'Mine', 'school': 'School setup'}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ...(_tab == 'me' ? _mine(d, reload) : _setup(d, reload)),
        ],
      );

  Future<void> _punch(String kind, Reload reload) async {
    setState(() => _busy = true);
    await attempt(context, () async {
      final here = await widget.place();
      await api.post('/hr/gps/punch', {'kind': kind, ...here, 'deviceId': await _deviceId(api), 'deviceName': 'Android phone'});
    }, done: kind == 'in' ? 'Checked in' : 'Checked out');
    if (mounted) setState(() => _busy = false);
    await reload();
  }

  List<Widget> _mine(Json d, Reload reload) {
    final t = Tk.of(context);
    if (d['enabled'] != true) return [const Empty('Phone attendance is not switched on for your school.')];
    final canIn = d['inTime'] == null;
    final canOut = d['checkOut'] == true && d['inTime'] != null && d['outTime'] == null;
    return [
      Stats([
        ('Check in', '${d['inTime'] ?? '—'}'),
        if (d['checkOut'] == true) ('Check out', '${d['outTime'] ?? '—'}'),
        ('Today', switch (d['status']) { 'P' => 'Present', 'A' => 'Absent', 'L' => 'Late', 'H' => 'Half day', _ => 'Not marked' }),
      ]),
      const SizedBox(height: 14),
      if (canIn || canOut)
        FilledButton.icon(
          icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : Icon(canIn ? Icons.login : Icons.logout, size: 20),
          label: Text(_busy ? 'Finding your location…' : canIn ? 'Check in' : 'Check out'),
          onPressed: _busy ? null : () => _punch(canIn ? 'in' : 'out', reload),
        ),
      const SizedBox(height: 10),
      Text('Works within ${d['radiusM']} m of school. Your location is read only when you press the button.', style: inter(12.5, color: t.text2)),
    ];
  }

  List<Widget> _setup(Json d, Reload reload) {
    final t = Tk.of(context);
    final set = d['lat'] != null;

    Future<void> save(Map<String, Object?> change, String done) async {
      await attempt(context, () => api.put('/hr/gps/settings', {
            'enabled': d['enabled'], 'lat': d['lat'], 'lng': d['lng'], 'radiusM': d['radiusM'], 'lateAfter': d['lateAfter'], 'checkOut': d['checkOut'], 'oneDevice': d['oneDevice'],
            ...change,
          }), done: done);
      await reload();
    }

    final late = TextEditingController(text: '${d['lateAfter']}');
    final today = rows(d['today']), phones = rows(d['phones']);
    return [
      CardBox(
        title: 'School location',
        margin: const EdgeInsets.only(bottom: 10),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(set ? 'Set: ${numberOf(d['lat']).toStringAsFixed(5)}, ${numberOf(d['lng']).toStringAsFixed(5)}' : 'Not set yet. Stand inside the school and press the button.', style: inter(13, color: t.text2)),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            icon: const Icon(Icons.my_location, size: 18),
            label: const Text('The school is here'),
            onPressed: () async {
              final Map<String, Object> here;
              try {
                here = await widget.place();
              } on ApiException catch (e) {
                if (mounted) say(context, e.message);
                return;
              }
              await save({'lat': here['lat'], 'lng': here['lng']}, 'Location saved (within ${(here['accuracy'] as num).round()} m)');
            },
          ),
        ]),
      ),
      Labelled(
        'Allowed distance',
        Pick(value: '${d['radiusM']}', options: {for (final m in {50, 100, 150, 200, 300, 500, 1000, numberOf(d['radiusM']).toInt()}.toList()..sort()) '$m': '$m metres'}, onChanged: (v) => save({'radiusM': int.parse(v)}, 'Saved')),
      ),
      Labelled(
        'Late after (HH:MM)',
        Row(children: [
          Expanded(child: Input(late, hint: 'e.g. 08:30')),
          const SizedBox(width: 8),
          OutlinedButton(onPressed: () => save({'lateAfter': late.text.trim()}, 'Saved'), child: const Text('Save')),
        ]),
        hint: 'Empty uses the time set for the attendance machine.',
      ),
      for (final (key, label) in const [('enabled', 'Phone attendance is on'), ('checkOut', 'Staff also check out'), ('oneDevice', 'One staff member, one phone')])
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          value: d[key] == true,
          onChanged: key == 'enabled' && !set ? null : (v) => save({key: v}, 'Saved'),
          title: Text(label, style: inter(13.75, color: t.text)),
        ),
      const SizedBox(height: 10),
      CardBox(
        title: 'Checked in today',
        pad: false,
        margin: const EdgeInsets.only(bottom: 10),
        child: today.isEmpty
            ? const Empty('Nobody yet')
            : RowList([
                for (final p in today)
                  ListRow(
                    trailing: Text('${p['inTime']}${p['outTime'] == null ? '' : ' – ${p['outTime']}'}', style: inter(13.5, weight: 700, color: t.text)),
                    child: RowText('${p['name']}', lines: ['${p['distanceM']} m from school']),
                  ),
              ]),
      ),
      if (phones.isNotEmpty)
        CardBox(
          title: 'Registered phones',
          pad: false,
          child: RowList([
            for (final p in phones)
              ListRow(
                trailing: TextButton(
                  onPressed: () async {
                    if (await confirmSheet(context, title: "Reset ${p['name']}'s phone?", body: 'The next check-in registers the phone it comes from.', action: 'Reset', run: () => api.delete('/hr/gps/devices/${p['userId']}'))) await reload();
                  },
                  child: const Text('Reset'),
                ),
                child: RowText('${p['name']}', lines: ['${p['deviceName']}']),
              ),
          ]),
        ),
    ];
  }
}
