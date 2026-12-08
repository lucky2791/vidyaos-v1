import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';

const _status = {'P': 'Present', 'A': 'Absent', 'L': 'Late', 'H': 'Half day'};

class AttendanceScreen extends StatefulWidget {
  const AttendanceScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  State<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends State<AttendanceScreen> {
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);

  void _move(int by) => setState(() => _month = DateTime(_month.year, _month.month + by));

  @override
  Widget build(BuildContext context) {
    final key = isoDay(_month).substring(0, 7);
    final thisMonth = isoDay(DateTime.now()).substring(0, 7);
    return LoadPage<Json>(
      key: ValueKey(key),
      title: 'Attendance · ${widget.child['firstName']}',
      load: () async => await widget.api.get('/parent/children/${widget.child['id']}/attendance', {'month': key}) as Json,
      children: (context, d, reload) {
        final month = d['monthSummary'] as Json;
        final year = d['yearSummary'] as Json;
        final days = rows(d['days']);
        final marks = {for (final x in days) '${x['date']}': '${x['status']}'};
        final holidays = {for (final h in rows(d['holidays'])) '${h['date']}': '${h['name']}'};
        final percent = year['percent'];
        final missed = days.where((x) => x['status'] != 'P').toList().reversed;
        return [
          Row(children: [
            IconButton(tooltip: 'Earlier month', icon: const Icon(Icons.chevron_left), onPressed: () => _move(-1)),
            Expanded(child: Center(child: Text(monthName(_month), style: Theme.of(context).textTheme.titleMedium))),
            IconButton(
              tooltip: 'Later month',
              icon: const Icon(Icons.chevron_right),
              onPressed: key.compareTo(thisMonth) < 0 ? () => _move(1) : null,
            ),
          ]),
          _Calendar(month: _month, marks: marks, holidays: holidays),
          Stats([
            ('Present', '${month['present']}'),
            ('Absent', '${month['absent']}'),
            ('Late', '${month['late']}'),
            ('Half', '${month['halfDay']}'),
          ]),
          Stats([
            ('This month', month['percent'] == null ? '—' : '${month['percent']}%'),
            ('This year', percent == null ? '—' : '$percent%'),
          ]),
          if (percent != null && numberOf(percent) < numberOf(d['lowThreshold']))
            Note('Attendance is below the school\'s required ${d['lowThreshold']}%. Please speak to the class teacher.', warn: true),
          const Heading('Absent, late or half day'),
          if (missed.isEmpty) const Empty('Full attendance this month.'),
          for (final x in missed)
            Item(
              title: date(x['date']),
              subtitle: '${x['remark'] ?? ''}',
              trailing: Tag(_status[x['status']] ?? '${x['status']}', tone: x['status'] == 'A' ? Tone.bad : Tone.warn),
            ),
        ];
      },
    );
  }
}

class _Calendar extends StatelessWidget {
  const _Calendar({required this.month, required this.marks, required this.holidays});
  final DateTime month;
  final Map<String, String> marks;
  final Map<String, String> holidays;

  @override
  Widget build(BuildContext context) {
    final days = DateTime(month.year, month.month + 1, 0).day;
    final blank = DateTime(month.year, month.month, 1).weekday - 1;
    final colors = {'P': Colors.green, 'A': Colors.red, 'L': Colors.orange, 'H': Colors.blue};
    return GridView.count(
      crossAxisCount: 7,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      children: [
        for (final d in const ['M', 'T', 'W', 'T', 'F', 'S', 'S']) Center(child: Text(d)),
        for (var i = 0; i < blank; i++) const SizedBox(),
        for (var day = 1; day <= days; day++)
          () {
            final iso = isoDay(DateTime(month.year, month.month, day));
            final status = marks[iso];
            final holiday = holidays[iso];
            return Container(
              margin: const EdgeInsets.all(3),
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: colors[status]?.withValues(alpha: 0.35) ?? (holiday != null ? Colors.purple.withValues(alpha: 0.2) : null),
              ),
              child: Center(child: Text('$day', semanticsLabel: '$day ${_status[status] ?? holiday ?? ''}')),
            );
          }(),
      ],
    );
  }
}

class HomeworkScreen extends StatelessWidget {
  const HomeworkScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Homework · ${child['firstName']}',
        load: () async => rows(await api.get('/parent/children/${child['id']}/homework')),
        children: (context, list, reload) => [
          if (list.isEmpty) const Empty('No homework yet.'),
          for (final h in list)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${h['subject']} · ${h['title']}', style: Theme.of(context).textTheme.titleMedium),
                  if ('${h['details'] ?? ''}'.isNotEmpty) Text('${h['details']}'),
                  const SizedBox(height: 6),
                  Text(
                    [if (h['dueDate'] != null) 'Due ${date(h['dueDate'])}', if (h['author'] != null) '${h['author']}'].join(' · '),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ]),
              ),
            ),
        ],
      );
}

class TimetableScreen extends StatelessWidget {
  const TimetableScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  static const _days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Timetable · ${child['firstName']}',
        load: () async => await api.get('/parent/children/${child['id']}/timetable') as Json,
        children: (context, d, reload) {
          final periods = rows(d['periods']);
          final entries = rows(d['entries']);
          if (entries.isEmpty) return const [Empty('The timetable is not set yet.')];
          final days = entries.map((e) => numberOf(e['day']).toInt()).toSet().toList()..sort();
          final today = DateTime.now().weekday;
          return [
            for (final day in days)
              Card(
                child: ExpansionTile(
                  title: Text(_days[(day - 1).clamp(0, 6)]),
                  initiallyExpanded: day == today,
                  children: [
                    for (final p in periods)
                      () {
                        final e = entries.where((e) => numberOf(e['day']) == day && e['periodId'] == p['id']).firstOrNull;
                        return ListTile(
                          dense: true,
                          leading: Text('${p['startsAt']}\n${p['endsAt']}'),
                          title: Text(p['isBreak'] == true ? '${p['label']}' : '${e?['subject'] ?? 'Free'}'),
                          subtitle: e?['teacherName'] == null ? null : Text('${e!['teacherName']}'),
                        );
                      }(),
                  ],
                ),
              ),
          ];
        },
      );
}

class LeaveScreen extends StatelessWidget {
  const LeaveScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Leave · ${child['firstName']}',
        load: () async => rows(await api.get('/parent/children/${child['id']}/leaves')),
        children: (context, list, reload) => [
          FilledButton.icon(
            icon: const Icon(Icons.add),
            label: const Text('Ask for leave'),
            onPressed: () async {
              final sent = await askForm(
                context,
                title: 'Ask for leave',
                fields: [
                  Field('fromDate', 'From', isDate: true, initial: isoDay(DateTime.now())),
                  Field('toDate', 'To', isDate: true, initial: isoDay(DateTime.now())),
                  const Field('reason', 'Reason', lines: 3),
                ],
                send: (v) => api.post('/parent/children/${child['id']}/leaves', v),
              );
              if (sent) await reload();
            },
          ),
          if (list.isEmpty) const Empty('No leave requests yet.'),
          for (final l in list)
            Item(
              title: l['fromDate'] == l['toDate'] ? date(l['fromDate']) : '${date(l['fromDate'])} to ${date(l['toDate'])}',
              subtitle: [
                '${l['reason']}',
                if (l['decisionNote'] != null) 'School: ${l['decisionNote']}',
              ].join('\n'),
              trailing: l['status'] == 'pending'
                  ? TextButton(
                      onPressed: () async {
                        await attempt(context, () => api.post('/parent/leaves/${l['id']}/cancel'), done: 'Request cancelled');
                        await reload();
                      },
                      child: const Text('Cancel'),
                    )
                  : Tag('${l['status']}', tone: l['status'] == 'approved' ? Tone.ok : l['status'] == 'rejected' ? Tone.bad : Tone.plain),
            ),
        ],
      );
}

class ResultsScreen extends StatelessWidget {
  const ResultsScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Results · ${child['firstName']}',
        load: () async => rows(await api.get('/parent/children/${child['id']}/results')),
        children: (context, exams, reload) => [
          if (exams.isEmpty) const Empty('No results published yet.'),
          for (final e in exams)
            () {
              final total = e['total'] as Json;
              return Card(
                child: ExpansionTile(
                  title: Text('${e['examName']}'),
                  subtitle: Text('${total['marks']} / ${total['maxMarks']} · ${total['percent']}% · Grade ${total['grade']}'),
                  initiallyExpanded: e == exams.first,
                  children: [
                    for (final s in rows(e['subjects']))
                      ListTile(
                        dense: true,
                        title: Text('${s['subject']}'),
                        subtitle: Text(s['absent'] == true ? 'Absent' : '${s['marks'] ?? '—'} / ${s['maxMarks']}'),
                        trailing: Tag('${s['grade'] ?? '—'}', tone: s['passed'] == true ? Tone.ok : Tone.bad),
                      ),
                    TextButton.icon(
                      icon: const Icon(Icons.picture_as_pdf),
                      label: const Text('Report card'),
                      onPressed: () => openPdf(context, api,
                          '/parent/children/${child['id']}/results/${e['examId']}/report-card.pdf', 'report-card.pdf'),
                    ),
                  ],
                ),
              );
            }(),
        ],
      );
}
