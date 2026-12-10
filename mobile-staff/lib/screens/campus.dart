import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Security patrol, hostel, health camp and exam incidents, as the web app shows
/// them on a phone.

Widget _add(String label, VoidCallback onPressed) =>
    Padding(padding: const EdgeInsets.only(bottom: 10), child: FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: Text(label), onPressed: onPressed));

const _gap = SizedBox(height: 10);

// ── Security patrol ──────────────────────────────────────────────────────

class PatrolScreen extends StatefulWidget {
  const PatrolScreen({super.key, required this.api});
  final Api api;
  @override
  State<PatrolScreen> createState() => _PatrolScreenState();
}

class _PatrolScreenState extends State<PatrolScreen> {
  String _round = '1';
  Api get api => widget.api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey(_round),
        title: 'Security patrol',
        load: () async => await api.get('/security/patrol', {'round': _round}) as Json,
        children: (context, d, reload) {
          final items = rows(d['items']);
          return [
            Labelled('Round', Pick(value: _round, options: {for (var n = 1; n <= 6; n++) '$n': 'Round $n'}, onChanged: (v) => setState(() => _round = v))),
            _add('Add checkpoint', () async {
              if (await formSheet(context, title: 'Add checkpoint', fields: const [F('name', 'Name', hint: 'Main gate')], send: (v) => api.post('/security/patrol/checkpoints', v))) await reload();
            }),
            Stats([('Checkpoints scanned', '${d['done']} of ${d['total']}')]),
            _gap,
            CardBox(
              pad: false,
              child: items.isEmpty
                  ? const Empty('No checkpoints yet')
                  : RowList([
                      for (final c in items)
                        ListRow(
                          trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                            TextButton(
                              onPressed: () => formSheet(
                                context,
                                title: 'Note at ${c['name']}',
                                action: 'Raise ticket',
                                fields: const [F('text', 'What did you see?', kind: Kind.lines, hint: 'Tap leaking near the block B stairs')],
                                send: (v) async {
                                  await api.post('/security/patrol/notes', {'checkpointId': c['id'], ...v});
                                  if (context.mounted) say(context, 'A maintenance ticket was raised');
                                },
                              ),
                              child: const Text('Note'),
                            ),
                            if (c['scannedAt'] != null)
                              const Pill('Done', tone: PillTone.ok)
                            else
                              FilledButton(
                                onPressed: () async {
                                  await attempt(context, () => api.post('/security/patrol/scan', {'checkpointId': c['id'], 'round': int.parse(_round)}));
                                  await reload();
                                },
                                child: const Text('Scan'),
                              ),
                          ]),
                          child: RowText('${c['name']}', lines: [c['scannedAt'] != null ? 'Scanned ${clock(c['scannedAt'])}' : 'Not scanned yet']),
                        ),
                    ]),
            ),
          ];
        },
      );
}

// ── Hostel ───────────────────────────────────────────────────────────────

class HostelScreen extends StatefulWidget {
  const HostelScreen({super.key, required this.api});
  final Api api;
  @override
  State<HostelScreen> createState() => _HostelScreenState();
}

class _HostelScreenState extends State<HostelScreen> {
  String _tab = 'rooms';
  Json? _kid;
  Api get api => widget.api;

  Future<void> _form(String title, List<F> fields, Future<void> Function(Map<String, Object?>) send, Reload reload, {String action = 'Save'}) async {
    if (await formSheet(context, title: title, fields: fields, send: send, action: action)) await reload();
  }

  Widget _student() => CardBox(
        title: 'Student',
        child: _kid != null
            ? Picked(_kid!, onChange: () => setState(() => _kid = null))
            : StudentFind(key: ValueKey('find $_tab'), api: api, onPick: (k) => setState(() => _kid = k)),
      );

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey(_tab),
        title: 'Hostel',
        load: () async => await api.get(switch (_tab) { 'mess' => '/hostel/mess', 'visitors' => '/hostel/visits', _ => '/hostel/rooms' }) as Json,
        children: (context, d, reload) => [
          Tabs(
            items: const {'rooms': 'Rooms', 'mess': 'Mess', 'visitors': 'Visitors'},
            value: _tab,
            onChanged: (v) => setState(() {
              _tab = v;
              _kid = null;
            }),
          ),
          ...switch (_tab) { 'mess' => _mess(d, reload), 'visitors' => _visitors(d, reload), _ => _rooms(d, reload) },
        ],
      );

  List<Widget> _rooms(Json d, Reload reload) {
    final items = rows(d['items']);
    return [
      Stats([('Beds', '${d['beds']}'), ('Occupied', '${d['occupied']}'), ('Free', '${d['free']}')]),
      _gap,
      _add('Add room', () => _form('Add room', const [F('name', 'Room', hint: 'A-101'), F('beds', 'Beds', kind: Kind.number)], (v) => api.post('/hostel/rooms', v), reload)),
      _student(),
      _gap,
      if (items.isEmpty) const Empty('No rooms yet'),
      for (final r in items)
        CardBox(
          title: 'Room ${r['name']}',
          margin: const EdgeInsets.only(bottom: 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Pill('${r['free']} free of ${r['beds']}', tone: numberOf(r['free']) > 0 ? PillTone.ok : PillTone.warn),
            const SizedBox(height: 8),
            if (rows(r['occupants']).isEmpty) Text('Empty', style: inter(12.5, color: Tk.of(context).text2)),
            for (final o in rows(r['occupants'])) Text(fullName(o), style: inter(13.5, color: Tk.of(context).text, height: 1.5)),
            if (_kid != null && numberOf(r['free']) > 0)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: FilledButton(
                  onPressed: () async {
                    final kid = _kid!;
                    if (await attempt(context, () => api.put('/hostel/students/${kid['id']}/room', {'roomId': r['id']}), done: '${fullName(kid)} has a bed. The parent is told.') && mounted) {
                      setState(() => _kid = null);
                    }
                    await reload();
                  },
                  child: Text('Put ${_kid!['firstName']} here'),
                ),
              ),
          ]),
        ),
    ];
  }

  List<Widget> _mess(Json d, Reload reload) {
    final dinner = d['dinner'] as Json? ?? const {};
    return [
      Stats([('Cook dinner for', '${dinner['toCook']}')]),
      Padding(
        padding: const EdgeInsets.fromLTRB(2, 6, 2, 10),
        child: Text('${dinner['residents']} residents · ${dinner['skipped']} skipping · ${dinner['outpass']} out-pass · ${dinner['sick']} sick bay', style: inter(12.5, color: Tk.of(context).text2)),
      ),
      OutlinedButton(
        onPressed: () => _form(
          'Set menu',
          const [F('meal', 'Meal', kind: Kind.select, options: {'breakfast': 'Breakfast', 'lunch': 'Lunch', 'dinner': 'Dinner'}), F('items', 'Items')],
          (v) => api.put('/hostel/mess/menu', {'date': d['date'], ...v}),
          reload,
        ),
        child: const Text('Set menu'),
      ),
      _gap,
      CardBox(
        title: 'Menu · ${date(d['date'])}',
        pad: false,
        child: RowList([
          for (final m in rows(d['menu'])) ListRow(child: RowText('${m['meal']}'.replaceFirstMapped(RegExp('^.'), (x) => x[0]!.toUpperCase()), lines: ['${m['items'] ?? 'Not set'}'])),
        ]),
      ),
      _gap,
      CardBox(
        title: 'Mark a skip',
        child: _kid == null
            ? StudentFind(api: api, onPick: (k) => setState(() => _kid = k))
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Picked(_kid!, onChange: () => setState(() => _kid = null)),
                _gap,
                FilledButton(
                  onPressed: () => _form(
                    '${fullName(_kid!)} will not eat dinner',
                    const [F('reason', 'Reason', kind: Kind.select, options: {'skip': 'Skipping', 'outpass': 'Out-pass', 'sick': 'Sick bay'})],
                    (v) async {
                      await api.post('/hostel/mess/skips', {'studentId': _kid!['id'], 'date': d['date'], 'meal': 'dinner', ...v});
                      _kid = null;
                    },
                    reload,
                  ),
                  child: const Text('Will not eat dinner'),
                ),
              ]),
      ),
    ];
  }

  List<Widget> _visitors(Json d, Reload reload) {
    final items = rows(d['items']);
    return [
      _student(),
      if (_kid != null) ...[
        _gap,
        Row(children: [
          Expanded(
            child: FilledButton(
              onPressed: () => _form(
                'Visitor arrived',
                const [F('visitorName', 'Visitor name'), F('relation', 'Relation', optional: true)],
                (v) async {
                  final r = await api.post('/hostel/visits', {'studentId': _kid!['id'], 'relation': '', ...v}) as Json;
                  if (r['approved'] != true && mounted) say(context, 'Not on the approved list. Call the parent before letting them in.');
                },
                reload,
              ),
              child: const Text('Visitor arrived'),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: OutlinedButton(
              onPressed: () => _form('Approved visitor', const [F('name', 'Name'), F('relation', 'Relation')], (v) async {
                await api.post('/hostel/approved-visitors', {'studentId': _kid!['id'], ...v});
                if (mounted) say(context, 'Added');
              }, reload),
              child: const Text('Approve visitor'),
            ),
          ),
        ]),
      ],
      _gap,
      Stats([('Today', '${d['today']}'), ('Inside now', '${d['insideNow']}'), ('Held', '${d['flagged']}')]),
      _gap,
      CardBox(
        pad: false,
        child: items.isEmpty
            ? const Empty('No visitors today')
            : RowList([for (final v in items) _visit(v, reload)]),
      ),
    ];
  }

  Widget _visit(Json v, Reload reload) {
    Future<void> act(String what) async {
      await attempt(context, () => api.post('/hostel/visits/${v['id']}/$what'));
      await reload();
    }

    final inside = v['outAt'] == null;
    final denied = v['decision'] == 'denied';
    final allowed = v['decision'] == 'allowed';
    return ListRow(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        RowText('${v['visitorName']} · ${'${v['relation'] ?? ''}'.isEmpty ? 'visitor' : v['relation']}', lines: ['for ${fullName(v)} · ${clock(v['inAt'])}${v['outAt'] != null ? ' – ${clock(v['outAt'])}' : ''}']),
        const SizedBox(height: 6),
        Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
          if (denied && inside) ...[
            const Pill('Not on list', tone: PillTone.bad),
            FilledButton(onPressed: () => act('allow'), child: const Text('Parent confirmed · allow')),
          ] else if (allowed && inside)
            OutlinedButton(onPressed: () => act('out'), child: const Text('Mark out'))
          else
            Pill(allowed ? 'Left' : 'Refused', tone: allowed ? PillTone.ok : PillTone.bad),
        ]),
      ]),
    );
  }
}

// ── Health camp ──────────────────────────────────────────────────────────

class HealthScreen extends StatefulWidget {
  const HealthScreen({super.key, required this.api});
  final Api api;
  @override
  State<HealthScreen> createState() => _HealthScreenState();
}

class _HealthScreenState extends State<HealthScreen> {
  Json? _camp, _kid, _last;
  Api get api => widget.api;

  Future<void> _checkUp(Reload reload) async {
    final kid = _kid!;
    final saved = await formSheet(
      context,
      title: 'Check-up · ${fullName(kid)}',
      fields: const [
        F('heightCm', 'Height (cm)', kind: Kind.number),
        F('weightKg', 'Weight (kg)', kind: Kind.number),
        F('visionL', 'Vision, left eye', optional: true, hint: '6/6'),
        F('visionR', 'Vision, right eye', optional: true, hint: '6/6'),
        F('dental', 'Dental', optional: true, hint: 'Normal'),
      ],
      send: (v) async {
        _last = await api.put('/health/camps/${_camp!['id']}/screenings', {'studentId': kid['id'], 'visionL': '6/6', 'visionR': '6/6', 'dental': 'Normal', ...v}) as Json;
      },
    );
    if (!saved || !mounted) return;
    setState(() => _kid = null);
    say(context, 'Saved');
    await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Health camp',
        load: () async => rows(await api.get('/health/camps')),
        children: (context, camps, reload) => [
          _add('Plan a camp', () async {
            final ok = await formSheet(
              context,
              title: 'Plan a camp',
              fields: [const F('name', 'Name'), F('campOn', 'Date', kind: Kind.date, initial: isoDay(DateTime.now())), const F('doctor', 'Doctor', optional: true)],
              send: (v) => api.post('/health/camps', {'doctor': '', ...v}),
            );
            if (ok) await reload();
          }),
          if (_camp != null) ...[
            CardBox(
              title: 'Check-up · ${_camp!['name']}',
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (_last != null)
                  Note(_last!['referral'] == true ? 'Needs a referral (vision or dental).' : 'No referral needed.', title: 'BMI ${_last!['bmi']}', tone: _last!['referral'] == true ? Tone.warn : Tone.ok),
                if (_kid == null)
                  StudentFind(
                    api: api,
                    onPick: (k) {
                      setState(() => _kid = k);
                      _checkUp(reload);
                    },
                  )
                else ...[
                  Picked(_kid!, onChange: () => setState(() => _kid = null)),
                  _gap,
                  FilledButton(onPressed: () => _checkUp(reload), child: const Text('Enter check-up')),
                ],
              ]),
            ),
            _gap,
          ],
          if (camps.isEmpty) const Empty('No camps yet'),
          for (final c in camps)
            CardBox(
              title: '${c['name']}',
              margin: const EdgeInsets.only(bottom: 10),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Text(
                  [date(c['campOn']), if ('${c['doctor'] ?? ''}'.isNotEmpty) 'Dr ${c['doctor']}', '${c['screened']} screened', '${c['referrals']} referred'].join(' · '),
                  style: inter(12.5, color: Tk.of(context).text2),
                ),
                _gap,
                OutlinedButton(
                  onPressed: () => setState(() {
                    _camp = c;
                    _kid = null;
                    _last = null;
                  }),
                  child: Text(_camp?['id'] == c['id'] ? 'Entering check-ups' : 'Enter check-ups'),
                ),
              ]),
            ),
        ],
      );
}

// ── Exam incidents ───────────────────────────────────────────────────────

class IncidentsScreen extends StatefulWidget {
  const IncidentsScreen({super.key, required this.api});
  final Api api;
  @override
  State<IncidentsScreen> createState() => _IncidentsScreenState();
}

class _IncidentsScreenState extends State<IncidentsScreen> {
  Json? _kid;
  Api get api => widget.api;

  Future<void> _report(Reload reload) async {
    final kid = _kid!;
    final saved = await formSheet(
      context,
      title: 'Incident · ${fullName(kid)}',
      fields: const [
        F('examName', 'Exam'),
        F('kind', 'Kind', kind: Kind.select, options: {'chit': 'Chit', 'copying': 'Copying', 'device': 'Device', 'talking': 'Talking', 'impersonation': 'Impersonation'}),
        F('statement', 'What happened', kind: Kind.lines),
        F('witness', 'Witness', optional: true),
      ],
      send: (v) => api.post('/exams/incidents', {'studentId': kid['id'], 'witness': '', ...v}),
    );
    if (!saved || !mounted) return;
    setState(() => _kid = null);
    say(context, 'Reported. The parents are not told yet.');
    await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Exam incidents',
        load: () async => rows(await api.get('/exams/incidents')),
        children: (context, items, reload) => [
          const Note('Report here; the committee records a decision, and then the family is notified.', title: 'Parents are told only after the committee decides.'),
          _gap,
          CardBox(
            title: 'Report unfair means',
            child: _kid == null
                ? StudentFind(api: api, onPick: (k) => setState(() => _kid = k))
                : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Picked(_kid!, onChange: () => setState(() => _kid = null)),
                    _gap,
                    FilledButton(onPressed: () => _report(reload), child: const Text('Write report')),
                  ]),
          ),
          _gap,
          if (items.isEmpty)
            const Empty('No incidents')
          else
            CardBox(
              pad: false,
              child: RowList([
                for (final i in items)
                  ListRow(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      RowText('${fullName(i)} · ${i['kind']} · ${i['examName']}', lines: ['${i['statement']}${i['decision'] != null ? ' — Decision: ${i['decision']}' : ''}']),
                      const SizedBox(height: 6),
                      if (i['status'] == 'open')
                        FilledButton(
                          onPressed: () async {
                            final ok = await formSheet(
                              context,
                              title: 'Committee decision',
                              action: 'Record and inform parents',
                              fields: const [F('decision', 'Decision', kind: Kind.lines)],
                              send: (v) => api.post('/exams/incidents/${i['id']}/decide', v),
                            );
                            if (ok) await reload();
                          },
                          child: const Text('Decide'),
                        )
                      else
                        const Pill('Decided', tone: PillTone.ok),
                    ]),
                  ),
              ]),
            ),
        ],
      );
}
