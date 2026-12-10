import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Card and fingerprint attendance machines, as the web app shows them on a phone.

const _gap = SizedBox(height: 10);

(String, PillTone) _result(dynamic r) => switch (r) {
      'marked' => ('Marked', PillTone.ok),
      'already' => ('Already marked', PillTone.plain),
      'unknown' => ('Number not linked', PillTone.warn),
      'holiday' => ('Holiday', PillTone.plain),
      'inactive' => ('Not active', PillTone.bad),
      'old' => ('Check machine clock', PillTone.bad),
      _ => ('$r', PillTone.plain),
    };

class BiometricScreen extends StatefulWidget {
  const BiometricScreen({super.key, required this.api});
  final Api api;
  @override
  State<BiometricScreen> createState() => _BiometricScreenState();
}

class _BiometricScreenState extends State<BiometricScreen> {
  final _lines = TextEditingController();
  List<Json> _problems = const [];
  String _find = '';
  Reload? _reload;
  Timer? _poll;
  Api get api => widget.api;

  @override
  void initState() {
    super.initState();
    // Punches arrive while the page is open.
    _poll = Timer.periodic(const Duration(seconds: 20), (_) => _reload?.call());
  }

  @override
  void dispose() {
    _poll?.cancel();
    _lines.dispose();
    super.dispose();
  }

  Future<Json> _load() async => {
        'setup': await api.get('/biometric/setup'),
        'devices': await api.get('/biometric/devices'),
        'links': await api.get('/biometric/links'),
        'punches': await api.get('/biometric/punches'),
      };

  Future<void> _run(Future<void> Function() change, Reload reload) async {
    await attempt(context, change);
    await reload();
  }

  Future<void> _link(Reload reload) async {
    final lines = <Json>[];
    for (final l in _lines.text.split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty)) {
      final m = RegExp(r'^([^\s,;]+)[\s,;]+(.+)$').firstMatch(l);
      if (m == null) return say(context, 'Each line needs the machine number and then the admission number, email or phone.');
      lines.add({'pin': m[1], 'who': m[2]!.trim()});
    }
    if (lines.isEmpty) return say(context, 'Type the numbers to link.');
    try {
      final r = await api.post('/biometric/links', {'lines': lines}) as Json;
      _problems = rows(r['problems']);
      _lines.text = _problems.map((p) => '${p['pin']}, ${p['who']}').join('\n');
      if (mounted && numberOf(r['linked']) > 0) say(context, '${r['linked']} linked');
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    }
    await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Attendance machines',
        sub: 'Card and fingerprint machines (eSSL, ZKTeco and others with push / ADMS)',
        load: _load,
        children: (context, d, reload) {
          _reload = reload;
          final t = Tk.of(context);
          final devices = rows(d['devices']), links = rows(d['links']);
          final punches = rows((d['punches'] as Json)['items']);
          final unknown = {for (final p in punches) if (p['result'] == 'unknown') '${p['pin']}'};
          final q = _find.toLowerCase();
          final shown = links.where((l) => q.isEmpty || '${l['pin']}'.contains(q) || '${l['name']}'.toLowerCase().contains(q)).take(50).toList();
          return [
            Note(
              '1. Add it here with its serial number. 2. On the machine, open Communication → Cloud server / ADMS and enter the address ${(d['setup'] as Json)['serverUrl']}. 3. Enrol each card or finger on the machine, then link its user number below. Fingerprints stay on the machine.',
              title: 'How to connect a machine',
            ),
            _gap,
            FilledButton.icon(
              icon: const Icon(Icons.add, size: 18),
              label: const Text('Add machine'),
              onPressed: () async {
                final ok = await formSheet(
                  context,
                  title: 'Add a machine',
                  action: 'Add',
                  fields: const [F('name', 'Where is it?', hint: 'Main gate'), F('serial', 'Serial number', hint: 'Printed on the machine, also shown under System information.')],
                  send: (v) => api.post('/biometric/devices', v),
                );
                if (ok) await reload();
              },
            ),
            _gap,
            CardBox(
              title: 'Machines',
              pad: false,
              child: devices.isEmpty
                  ? const Empty('No machine added yet')
                  : RowList([
                      for (final x in devices)
                        ListRow(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            RowText('${x['name']} · ${x['serial']}', lines: [
                              '${x['lastSeenAt'] != null ? 'Last heard ${timeAgo(x['lastSeenAt'])} from ${x['lastSeenIp']}' : 'Not heard from yet'}${x['lockedIp'] != null ? ' · locked to ${x['lockedIp']}' : ''}',
                            ]),
                            if (x['active'] != true) const Padding(padding: EdgeInsets.only(top: 6), child: Pill('Switched off', tone: PillTone.bad)),
                            Wrap(spacing: 8, children: [
                              OutlinedButton(
                                onPressed: x['lockedIp'] == null && x['lastSeenIp'] == null ? null : () => _run(() => api.put('/biometric/devices/${x['id']}', {'lock': x['lockedIp'] == null}), reload),
                                child: Text(x['lockedIp'] != null ? 'Unlock network' : 'Lock to this network'),
                              ),
                              OutlinedButton(onPressed: () => _run(() => api.put('/biometric/devices/${x['id']}', {'active': x['active'] != true}), reload), child: Text(x['active'] == true ? 'Switch off' : 'Switch on')),
                              TextButton(
                                onPressed: () async {
                                  if (await confirmSheet(context, title: 'Remove ${x['name']}?', body: 'Its punch log is deleted; attendance already marked stays.', action: 'Remove', run: () => api.delete('/biometric/devices/${x['id']}'))) await reload();
                                },
                                child: Text('Remove', style: TextStyle(color: t.bad)),
                              ),
                            ]),
                          ]),
                        ),
                    ]),
            ),
            _gap,
            CardBox(
              title: 'Link machine numbers',
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (unknown.isNotEmpty) Note('Punched today but not linked: ${unknown.join(', ')}', warn: true),
                Labelled('One person per line: machine number, then admission number (student) or email / phone (staff)', Input(_lines, lines: 4, hint: '501, ADM/2021/12\n9001, teacher@school.in')),
                for (final p in _problems) Note('${p['pin']}, ${p['who']}: ${p['reason']}', tone: Tone.bad),
                FilledButton(onPressed: () => _link(reload), child: const Text('Link')),
              ]),
            ),
            if (links.isNotEmpty) ...[
              _gap,
              SearchBox(hint: 'Search linked people by name or number', initial: _find, onSearch: (v) => setState(() => _find = v)),
              _gap,
              CardBox(
                title: 'Linked (${links.length})',
                pad: false,
                child: RowList([
                  for (final l in shown)
                    ListRow(
                      trailing: IconButton(tooltip: 'Unlink ${l['name']}', icon: const Icon(Icons.delete_outline), onPressed: () => _run(() => api.delete('/biometric/links/${l['pin']}'), reload)),
                      child: RowText('${l['pin']} · ${l['name']}', lines: [l['sectionLabel'] != null ? '${l['sectionLabel']} · ${l['admissionNo']}' : 'Staff']),
                    ),
                ]),
              ),
            ],
            _gap,
            CardBox(
              title: 'Today\'s punches',
              pad: false,
              child: punches.isEmpty
                  ? const Empty('No punches yet today')
                  : RowList([
                      for (final p in punches)
                        ListRow(
                          trailing: Pill(_result(p['result']).$1, tone: _result(p['result']).$2),
                          child: RowText('${p['name'] ?? 'Number ${p['pin']}'}${p['sectionLabel'] != null ? ' · ${p['sectionLabel']}' : ''}', lines: ['${'${p['atTime']}'.padRight(5).substring(0, 5)} · ${p['device']}']),
                        ),
                    ]),
            ),
          ];
        },
      );
}
