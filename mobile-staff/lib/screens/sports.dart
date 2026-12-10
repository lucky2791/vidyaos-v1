import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Houses, clubs, fixtures and achievements, as the web app shows them on a phone.

const _gap = SizedBox(height: 10);

const _reasons = [('1st in event', 25), ('2nd in event', 15), ('Participation', 5), ('Sportsmanship', 10)];

const _levels = {'school': 'School', 'inter_school': 'Inter-school', 'district': 'District', 'state': 'State', 'national': 'National', 'international': 'International'};

const _colours = {'#2d5bff': 'Blue', '#e03131': 'Red', '#2f9e44': 'Green', '#f08c00': 'Yellow', '#7048e8': 'Purple', '#0c8599': 'Teal'};

Color _colour(dynamic hex) => Color(0xFF000000 | (int.tryParse('${hex ?? ''}'.replaceFirst('#', ''), radix: 16) ?? 0x2D5BFF));

class SportsScreen extends StatefulWidget {
  const SportsScreen({super.key, required this.api});
  final Api api;
  @override
  State<SportsScreen> createState() => _SportsScreenState();
}

class _SportsScreenState extends State<SportsScreen> {
  String _tab = 'houses';
  Json? _kid;
  int _reason = 0;
  final _event = TextEditingController();
  String _club = '';
  String _date = isoDay(DateTime.now());
  String _when = 'upcoming';
  /// Marks changed on screen and not yet saved.
  final _marks = <String, String>{};
  Api get api => widget.api;

  @override
  void dispose() {
    _event.dispose();
    super.dispose();
  }

  Future<Json> _load() async {
    switch (_tab) {
      case 'clubs':
        final clubs = rows(await api.get('/sports/clubs'));
        final id = clubs.any((c) => c['id'] == _club) ? _club : '${clubs.firstOrNull?['id'] ?? ''}';
        final roll = id.isEmpty ? const <String, dynamic>{} : await api.get('/sports/clubs/$id/attendance', {'date': _date}) as Json;
        return {'clubs': clubs, 'id': id, 'roll': roll};
      case 'fixtures':
        return {'items': await api.get('/sports/fixtures', {'when': _when})};
      case 'wins':
        return await api.get('/sports/achievements') as Json;
      default:
        return {'houses': await api.get('/sports/houses'), 'mine': _kid == null ? null : await api.get('/sports/students/${_kid!['id']}/house')};
    }
  }

  Future<void> _form(String title, List<F> fields, Future<void> Function(Map<String, Object?>) send, Reload reload, {String action = 'Add'}) async {
    if (await formSheet(context, title: title, fields: fields, send: send, action: action)) await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab ${_kid?['id']} $_club $_date $_when'),
        title: 'Sports & activities',
        load: _load,
        children: (context, d, reload) => [
          Tabs(
            items: const {'houses': 'Houses', 'clubs': 'Clubs', 'fixtures': 'Fixtures', 'wins': 'Achievements'},
            value: _tab,
            onChanged: (v) => setState(() {
              _tab = v;
              _kid = null;
              _marks.clear();
            }),
          ),
          ...switch (_tab) { 'clubs' => _clubs(d, reload), 'fixtures' => _fixtures(rows(d['items']), reload), 'wins' => _wins(rows(d['items']), reload), _ => _houses(d, reload) },
        ],
      );

  // ── Houses ──

  Future<void> _award(Reload reload) async {
    final (label, points) = _reasons[_reason];
    try {
      final r = await api.post('/sports/points', {'studentId': _kid!['id'], 'points': points, 'reason': label, 'event': _event.text.trim()}) as Json;
      if (mounted) say(context, '+$points to ${r['house']} — now ${r['houseTotal']}');
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    }
    await reload();
  }

  List<Widget> _houses(Json d, Reload reload) {
    final t = Tk.of(context);
    final houses = rows(d['houses']);
    final mine = d['mine'] as Json?;
    final house = mine?['house'] as Json?;
    final max = houses.fold<num>(1, (m, h) => numberOf(h['points']) > m ? numberOf(h['points']) : m);
    return [
      OutlinedButton.icon(
        icon: const Icon(Icons.add, size: 18),
        label: const Text('Add house'),
        onPressed: () => _form('Add house', const [F('name', 'Name'), F('color', 'Colour', kind: Kind.select, options: _colours)], (v) => api.post('/sports/houses', v), reload),
      ),
      _gap,
      CardBox(
        title: 'House leaderboard',
        child: houses.isEmpty
            ? const Empty('No houses yet. Add the houses first, then put students in them.')
            : Column(children: [
                for (var i = 0; i < houses.length; i++)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(children: [
                      SizedBox(width: 22, child: Text('${i + 1}', style: inter(12.5, color: t.text3))),
                      SizedBox(width: 90, child: Text('${houses[i]['name']}', overflow: TextOverflow.ellipsis, style: inter(13.5, color: t.text))),
                      Expanded(
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(6),
                          child: LinearProgressIndicator(value: numberOf(houses[i]['points']) / max, minHeight: 10, backgroundColor: t.surface3, color: _colour(houses[i]['color'])),
                        ),
                      ),
                      SizedBox(width: 56, child: Text('${houses[i]['points']}', textAlign: TextAlign.right, style: inter(13.5, weight: 700, color: t.text))),
                    ]),
                  ),
              ]),
      ),
      _gap,
      CardBox(
        title: 'Award points',
        child: _kid == null
            ? StudentFind(api: api, onPick: (k) => setState(() => _kid = k))
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Picked(_kid!, onChange: () => setState(() => _kid = null), note: house == null ? null : '${house['name']} · ${mine!['pointsAdded']} pts added'),
                _gap,
                if (house == null) ...[
                  const Note('Not in a house yet', warn: true),
                  Pick(
                    value: '',
                    options: {'': 'Choose a house…', for (final h in houses) '${h['id']}': '${h['name']}'},
                    onChanged: (v) async {
                      if (v.isEmpty) return;
                      await attempt(context, () => api.put('/sports/students/${_kid!['id']}/house', {'houseId': v}), done: 'House set');
                      await reload();
                    },
                  ),
                ] else ...[
                  Chips(options: {for (var i = 0; i < _reasons.length; i++) '$i': '${_reasons[i].$1} +${_reasons[i].$2}'}, value: '$_reason', onPick: (v) => setState(() => _reason = int.parse(v))),
                  _gap,
                  Labelled('Event', Input(_event, hint: 'Inter-house chess · final')),
                  FilledButton(onPressed: () => _award(reload), child: Text('Award +${_reasons[_reason].$2} to ${house['name']}')),
                ],
              ]),
      ),
    ];
  }

  // ── Clubs ──

  List<Widget> _clubs(Json d, Reload reload) {
    final t = Tk.of(context);
    final clubs = rows(d['clubs']);
    final id = '${d['id']}';
    final roll = d['roll'] as Json;
    final members = rows(roll['members']);
    String? status(Json m) => _marks['${m['id']}'] ?? m['status'] as String?;
    return [
      OutlinedButton.icon(
        icon: const Icon(Icons.add, size: 18),
        label: const Text('New club'),
        onPressed: () => _form(
          'New club',
          const [F('name', 'Name'), F('venue', 'Venue', optional: true), F('schedule', 'When', optional: true, hint: 'Wed 3:30')],
          (v) async {
            final c = await api.post('/sports/clubs', {'venue': '', 'schedule': '', ...v}) as Json;
            if (mounted) setState(() => _club = '${c['id']}');
          },
          reload,
          action: 'Start club',
        ),
      ),
      _gap,
      if (id.isEmpty)
        const Empty('No clubs yet. Start a club, add members and mark attendance each session.')
      else ...[
        Labelled(
          'Club',
          Pick(
            value: id,
            options: {for (final c in clubs) '${c['id']}': '${c['name']} (${c['members']})'},
            onChanged: (v) => setState(() {
              _club = v;
              _marks.clear();
            }),
          ),
        ),
        Labelled(
          'Session date',
          DateBox(
            value: _date,
            onChanged: (v) => setState(() {
              _date = v;
              _marks.clear();
            }),
          ),
        ),
        CardBox(
          title: roll['seasonPercent'] != null ? 'Season attendance ${roll['seasonPercent']}%' : 'Members',
          pad: false,
          child: members.isEmpty
              ? const Empty('No members. Add a student below.')
              : RowList([
                  for (final m in members)
                    ListRow(
                      trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                        for (final s in const ['P', 'A', 'L'])
                          Padding(
                            padding: const EdgeInsets.only(left: 4),
                            child: InkWell(
                              onTap: () => setState(() => _marks['${m['id']}'] = s),
                              child: Container(
                                width: 34,
                                height: 34,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: status(m) == s ? switch (s) { 'P' => t.ok, 'A' => t.bad, _ => t.warn } : t.surface,
                                  borderRadius: BorderRadius.circular(Tk.rSm),
                                  border: Border.all(color: t.borderStrong),
                                ),
                                child: Text(s, style: inter(13, weight: 700, color: status(m) == s ? Colors.white : t.text2)),
                              ),
                            ),
                          ),
                      ]),
                      child: RowText(fullName(m), bold: false),
                    ),
                ]),
        ),
        _gap,
        FilledButton(
          onPressed: members.isEmpty
              ? null
              : () async {
                  final marks = [
                    for (final m in members)
                      if (status(m) != null) {'studentId': m['id'], 'status': status(m)},
                  ];
                  try {
                    final r = await api.put('/sports/clubs/$id/attendance', {'date': _date, 'marks': marks}) as Json;
                    _marks.clear();
                    if (context.mounted) say(context, 'Saved · ${r['present']} present');
                  } on ApiException catch (e) {
                    if (context.mounted) say(context, e.message);
                  }
                  await reload();
                },
          child: const Text('Save attendance'),
        ),
        _gap,
        CardBox(
          title: 'Add a member',
          child: StudentFind(
            api: api,
            onPick: (k) async {
              await attempt(context, () => api.post('/sports/clubs/$id/members', {'studentId': k['id']}), done: '${k['firstName']} added');
              await reload();
            },
          ),
        ),
      ],
    ];
  }

  // ── Fixtures ──

  List<Widget> _fixtures(List<Json> items, Reload reload) => [
        Chips(options: const {'upcoming': 'Upcoming', 'results': 'Results'}, value: _when, onPick: (v) => setState(() => _when = v)),
        _gap,
        FilledButton.icon(
          icon: const Icon(Icons.add, size: 18),
          label: const Text('Add fixture'),
          onPressed: () => _form(
            'Add fixture',
            [
              const F('title', 'Title'),
              F('onDate', 'Date', kind: Kind.date, initial: isoDay(DateTime.now())),
              const F('kind', 'Type', kind: Kind.select, options: {'match': 'Match', 'event': 'Event'}),
              const F('opponent', 'Opponent', optional: true),
              const F('venue', 'Venue', optional: true),
            ],
            (v) => api.post('/sports/fixtures', {'opponent': '', 'venue': '', ...v}),
            reload,
          ),
        ),
        _gap,
        if (items.isEmpty)
          Empty(_when == 'upcoming' ? 'Nothing coming up' : 'No results yet')
        else
          CardBox(
            pad: false,
            child: RowList([
              for (final f in items)
                ListRow(
                  leading: const IconBox(Icons.emoji_events_outlined),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    RowText('${f['title']}', lines: [
                      [date(f['onDate']), if ('${f['opponent'] ?? ''}'.isNotEmpty) 'vs ${f['opponent']}', f['venue']].where((x) => x != null && '$x'.isNotEmpty).join(' · '),
                    ]),
                    const SizedBox(height: 6),
                    if (f['result'] != null)
                      Pill('${f['result']}', tone: PillTone.ok)
                    else
                      OutlinedButton(
                        onPressed: () => _form('Result of ${f['title']}', const [F('result', 'Result')], (v) => api.put('/sports/fixtures/${f['id']}/result', v), reload, action: 'Save'),
                        child: const Text('Add result'),
                      ),
                  ]),
                ),
            ]),
          ),
      ];

  // ── Achievements ──

  List<Widget> _wins(List<Json> items, Reload reload) => [
        CardBox(
          title: 'Record an achievement',
          child: _kid == null
              ? StudentFind(api: api, onPick: (k) => setState(() => _kid = k))
              : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Picked(_kid!, onChange: () => setState(() => _kid = null)),
                  _gap,
                  FilledButton(
                    onPressed: () => _form(
                      'Achievement · ${fullName(_kid!)}',
                      const [
                        F('title', 'What was won', hint: 'e.g. District chess championship'),
                        F('level', 'Level', kind: Kind.select, options: _levels),
                        F('position', 'Position', optional: true, hint: '1st, Gold, Participant'),
                        F('housePoints', 'House points (0 for none)', kind: Kind.number, initial: 0),
                      ],
                      (v) async {
                        await api.post('/sports/achievements', {'studentId': _kid!['id'], 'position': '', ...v});
                        if (mounted) {
                          say(context, 'Recorded for ${_kid!['firstName']}; the parent is told');
                          setState(() => _kid = null);
                        }
                      },
                      reload,
                      action: 'Save',
                    ),
                    child: const Text('Enter details'),
                  ),
                ]),
        ),
        const Heading('Recent'),
        if (items.isEmpty)
          const Empty('No achievements yet')
        else
          CardBox(
            pad: false,
            child: RowList([
              for (final a in items)
                ListRow(
                  leading: const IconBox(Icons.emoji_events_outlined),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    RowText('${a['title']}', lines: ['${fullName(a)} · ${date(a['onDate'])}']),
                    const SizedBox(height: 6),
                    Wrap(spacing: 6, children: [
                      if ('${a['position'] ?? ''}'.isNotEmpty) Pill('${a['position']}', tone: PillTone.ok),
                      Pill(_levels['${a['level']}'] ?? '${a['level']}'),
                    ]),
                  ]),
                ),
            ]),
          ),
      ];
}
