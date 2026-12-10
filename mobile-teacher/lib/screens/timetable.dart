import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// The web app's timetable on a phone: one day at a time, bell timings and
/// substitute teachers.

const _days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

String _hhmm(TimeOfDay v) => '${v.hour.toString().padLeft(2, '0')}:${v.minute.toString().padLeft(2, '0')}';

class TimetableScreen extends StatefulWidget {
  const TimetableScreen({super.key, required this.api});
  final Api api;
  @override
  State<TimetableScreen> createState() => _TimetableScreenState();
}

class _TimetableScreenState extends State<TimetableScreen> {
  late String _view = widget.api.can('timetable.manage') ? 'class' : 'mine';
  String _section = '';
  int _day = DateTime.now().weekday > 6 ? 1 : DateTime.now().weekday;

  Api get api => widget.api;

  Future<(Json?, List<Json>, String)> _load() async {
    final classes = await loadClasses(api);
    final section = _section.isNotEmpty ? _section : sectionOptions(classes).keys.firstOrNull ?? '';
    if (_view == 'mine') return (await api.get('/timetable/mine') as Json, classes, section);
    if (section.isEmpty) return (null, classes, section);
    return (await api.get('/timetable/sections/$section') as Json, classes, section);
  }

  Future<void> _slot(Json period, Json? entry, String section, Reload reload) async {
    final teachers = rows(await api.get('/timetable/teachers'));
    if (!mounted) return;
    final ok = await formSheet(
      context,
      title: '${_days[_day - 1]} · ${period['label']}',
      fields: [
        F('subject', 'Subject', initial: entry?['subject'], hint: entry == null ? null : 'Empty the subject to clear this period.', optional: entry != null),
        F('teacherId', 'Teacher', kind: Kind.select, options: {for (final t in teachers) '${t['id']}': '${t['name']}'}, initial: entry?['teacherId'] ?? '', optional: true),
      ],
      send: (v) => api.put('/timetable/sections/$section/slots', {'day': _day, 'periodId': period['id'], 'subject': v['subject'] ?? '', 'teacherId': v['teacherId']}),
    );
    if (ok) await reload();
  }

  Future<void> _periods(Reload reload) async {
    final current = rows(await api.get('/timetable/periods'));
    if (!mounted) return;
    final list = [
      for (final p in current) (label: TextEditingController(text: '${p['label']}'), times: <String>['${p['startsAt']}', '${p['endsAt']}'], flags: <bool>[p['isBreak'] == true]),
    ];
    final ok = await showSheet(
      context,
      title: 'Bell timings',
      action: 'Save',
      body: (context, refresh) {
        Widget time(List<String> times, int i) => Expanded(
              child: OutlinedButton(
                onPressed: () async {
                  final p = times[i].split(':');
                  final v = await showTimePicker(context: context, initialTime: TimeOfDay(hour: int.tryParse(p.first) ?? 8, minute: p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0));
                  if (v != null) refresh(() => times[i] = _hhmm(v));
                },
                child: Text(times[i].isEmpty ? (i == 0 ? 'Starts' : 'Ends') : times[i]),
              ),
            );
        return [
          if (list.length < current.length) const Padding(padding: EdgeInsets.only(bottom: 8), child: Note('Removing a period also removes its classes from every timetable.', warn: true)),
          for (var i = 0; i < list.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Input(list[i].label, hint: 'Period name'),
                const SizedBox(height: 6),
                Row(children: [
                  time(list[i].times, 0),
                  const SizedBox(width: 8),
                  time(list[i].times, 1),
                  const SizedBox(width: 8),
                  FilterChip(label: const Text('Break'), selected: list[i].flags[0], onSelected: (v) => refresh(() => list[i].flags[0] = v)),
                  if (i == list.length - 1) IconButton(tooltip: 'Remove last period', icon: const Icon(Icons.delete_outline), onPressed: () => refresh(() => list.removeLast())),
                ]),
              ]),
            ),
          if (list.length < 20)
            OutlinedButton.icon(
              icon: const Icon(Icons.add, size: 18),
              label: const Text('Add period'),
              onPressed: () => refresh(() => list.add((
                    label: TextEditingController(text: 'Period ${list.where((x) => !x.flags[0]).length + 1}'),
                    times: [list.isEmpty ? '08:00' : list.last.times[1], ''],
                    flags: [false],
                  ))),
            ),
        ];
      },
      save: () async {
        if (list.any((p) => p.label.text.trim().isEmpty || p.times.any((t) => t.isEmpty))) throw ApiException(0, 'Give every period a name, start and end time.');
        await api.put('/timetable/periods', {
          'periods': [for (final p in list) {'label': p.label.text.trim(), 'startsAt': p.times[0], 'endsAt': p.times[1], 'isBreak': p.flags[0]}],
        });
        return true;
      },
    );
    if (ok) await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<(Json?, List<Json>, String)>(
        key: ValueKey((_view, _section)),
        title: 'Timetable',
        load: _load,
        children: (context, data, reload) {
          final (week, classes, section) = data;
          final t = Tk.of(context);
          final manage = api.can('timetable.manage');
          final periods = rows(week?['periods']);
          final entries = rows(week?['entries']);
          return [
            Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text(_view == 'mine' ? 'My teaching week' : 'Class week', style: inter(12.5, color: t.text2))),
            if (manage) ...[
              Row(children: [
                Expanded(child: OutlinedButton(onPressed: () => push(context, SubstitutesScreen(api: api)), child: const Text('Substitutes'))),
                const SizedBox(width: 8),
                Expanded(child: OutlinedButton.icon(icon: const Icon(Icons.schedule, size: 18), label: const Text('Bell timings'), onPressed: () => _periods(reload))),
              ]),
              const SizedBox(height: 10),
            ],
            Segmented(value: _view == 'mine' ? 0 : 1, labels: const ['My week', 'By class'], onChanged: (i) => setState(() => _view = i == 0 ? 'mine' : 'class')),
            const SizedBox(height: 10),
            if (_view == 'class') ...[Pick(value: section, options: sectionOptions(classes), onChanged: (v) => setState(() => _section = v)), const SizedBox(height: 10)],
            if (periods.isEmpty)
              const Empty('No bell timings yet. Add the school periods first, then fill each class week.')
            else if (_view == 'mine' && entries.isEmpty)
              const Empty('You have no periods in the timetable yet.')
            else ...[
              Segmented(value: _day - 1, labels: _days, onChanged: (i) => setState(() => _day = i + 1)),
              const SizedBox(height: 10),
              CardBox(
                pad: false,
                child: RowList([
                  for (final p in periods)
                    () {
                      final e = entries.where((e) => e['day'] == _day && e['periodId'] == p['id']).firstOrNull;
                      final isBreak = p['isBreak'] == true;
                      final detail = e == null ? '' : '${e['teacherName'] ?? [e['sectionLabel'], e['room']].where((x) => x != null).join(' · ')}';
                      return ListRow(
                        leading: IconBox(isBreak ? Icons.schedule : Icons.event_note_outlined),
                        onTap: manage && _view == 'class' && !isBreak ? () => _slot(p, e, section, reload) : null,
                        child: RowText(isBreak ? '${p['label']}' : '${e?['subject'] ?? 'Free period'}', titleLines: 1, lines: ['${p['startsAt']}–${p['endsAt']}${detail.isEmpty ? '' : ' · $detail'}']),
                      );
                    }(),
                ]),
              ),
            ],
          ];
        },
      );
}

/// For a teacher who is away: their periods that day and who is free to take each.
class SubstitutesScreen extends StatefulWidget {
  const SubstitutesScreen({super.key, required this.api});
  final Api api;
  @override
  State<SubstitutesScreen> createState() => _SubstitutesScreenState();
}

class _SubstitutesScreenState extends State<SubstitutesScreen> {
  String _day = isoDay(DateTime.now()), _teacher = '';

  @override
  Widget build(BuildContext context) => LoadPage<(List<Json>, List<Json>, List<Json>)>(
        key: ValueKey((_day, _teacher)),
        title: 'Substitute teachers',
        load: () async {
          final staff = await widget.api.get('/users', {'pageSize': '200'});
          final away = _teacher.isEmpty ? <Json>[] : rows(await widget.api.get('/teacher/absent-periods', {'teacherId': _teacher, 'date': _day}));
          final set = await widget.api.get('/teacher/substitutions', {'date': _day}) as Json;
          return (rows(staff is Map ? staff['items'] : staff), away, rows(set['items']));
        },
        children: (context, data, reload) {
          final (people, away, set) = data;
          Future<void> assign(Json p, String teacher) async {
            await attempt(context, () => widget.api.post('/teacher/substitutions', {'date': _day, 'periodId': p['periodId'], 'sectionId': p['sectionId'], 'teacherId': teacher}), done: 'Substitute told');
            await reload();
          }

          return [
            Labelled('Date', DateBox(value: _day, onChanged: (v) => setState(() => _day = v))),
            Labelled('Teacher who is away', Pick(value: _teacher, options: {'': 'Select…', for (final u in people) '${u['id']}': '${u['name']}'}, onChanged: (v) => setState(() => _teacher = v))),
            if (_teacher.isNotEmpty && away.isEmpty) const Empty('No classes that day'),
            for (final p in away)
              () {
                final taken = set.where((x) => x['periodId'] == p['periodId'] && x['sectionId'] == p['sectionId']).toList();
                return Labelled(
                  '${p['period']} · ${p['sectionLabel']} · ${p['subject']}',
                  Pick(
                    value: '${taken.firstOrNull?['teacherId'] ?? ''}',
                    options: {'': 'Choose a free teacher…', for (final x in taken) '${x['teacherId']}': '${x['teacherName']}', for (final u in rows(p['free'])) '${u['id']}': '${u['name']}'},
                    onChanged: (v) {
                      if (v.isNotEmpty) assign(p, v);
                    },
                  ),
                );
              }(),
            if (set.isNotEmpty) ...[
              const Heading('Cover arranged'),
              CardBox(
                pad: false,
                child: RowList([
                  for (final x in set)
                    ListRow(
                      trailing: TextButton(
                        onPressed: () async {
                          await attempt(context, () => widget.api.delete('/teacher/substitutions/${x['id']}'));
                          await reload();
                        },
                        child: const Text('Remove'),
                      ),
                      child: RowText('${x['teacherName']}', lines: ['${x['period']} · ${x['sectionLabel']}']),
                    ),
                ]),
              ),
            ],
          ];
        },
      );
}
