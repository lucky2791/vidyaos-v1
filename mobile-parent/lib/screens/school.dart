import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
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

  /// The child picked on the home screen or with the pills here.
  Json get _kid => widget.api.activeChildId == null ? widget.child : (widget.api.activeChild ?? widget.child);

  void _move(int by) => setState(() => _month = DateTime(_month.year, _month.month + by));

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final kid = _kid;
    final key = isoDay(_month).substring(0, 7);
    final thisMonth = isoDay(DateTime.now()).substring(0, 7);
    return LoadPage<Json>(
      key: ValueKey('${kid['id']}-$key'),
      title: 'Attendance',
      load: () async => await widget.api.get('/parent/children/${kid['id']}/attendance', {'month': key}) as Json,
      children: (context, d, reload) {
        final ms = d['monthSummary'] as Json;
        final ys = d['yearSummary'] as Json;
        final days = rows(d['days']);
        final marks = {for (final x in days) '${x['date']}': '${x['status']}'};
        final holidays = {for (final h in rows(d['holidays'])) '${h['date']}': '${h['name']}'};
        final threshold = d['lowThreshold'] == null ? 75 : numberOf(d['lowThreshold']);
        final yp = ys['percent'];
        final low = yp != null && numberOf(yp) < threshold;
        final missed = days.where((x) => x['status'] != 'P').toList().reversed.toList();
        String pct(dynamic v) => v == null ? '—' : '${v is num && v % 1 == 0 ? v.toInt() : v}%';
        Widget box(String label, dynamic v, Color c) => Expanded(
              child: Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(color: t.surface, borderRadius: BorderRadius.circular(Tk.rLg), border: Border.all(color: t.border), boxShadow: t.shadowSm),
                child: Column(children: [
                  Text('$v', style: inter(18, weight: 600, color: c, height: 1.3).copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
                  FittedBox(fit: BoxFit.scaleDown, child: Text(label, style: inter(11.5, color: t.text2, height: 1.3))),
                ]),
              ),
            );
        return [
          ChildSwitcher(kids: widget.api.children, selectedId: kid['id'] as String?, onPick: (k) {
            widget.api.activeChildId = k['id'] as String;
            setState(() {});
          }),
          CardBox(
            margin: const EdgeInsets.only(bottom: 12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                IconButton(tooltip: 'Previous month', visualDensity: VisualDensity.compact, icon: Icon(Icons.chevron_left_rounded, color: t.text2), onPressed: () => _move(-1)),
                Expanded(child: Text(monthTitle(_month), textAlign: TextAlign.center, overflow: TextOverflow.ellipsis, style: inter(13.75, weight: 600, color: t.text))),
                IconButton(
                  tooltip: 'Next month',
                  visualDensity: VisualDensity.compact,
                  icon: Icon(Icons.chevron_right_rounded, color: t.text2),
                  onPressed: key.compareTo(thisMonth) < 0 ? () => _move(1) : null,
                ),
              ]),
              const SizedBox(height: 4),
              _Calendar(month: _month, marks: marks, holidays: holidays),
              const SizedBox(height: 12),
              Wrap(spacing: 14, runSpacing: 6, children: [
                _Key('Present', t.okBg, border: t.ok),
                _Key('Absent', t.bad),
                _Key('Late', t.warnBg, border: t.warn),
                _Key('Half day', t.infoBg, border: t.info),
                _Key('Holiday', t.surface3),
              ]),
            ]),
          ),
          CardBox(
            title: "${kid['firstName']}'s attendance",
            margin: const EdgeInsets.only(bottom: 12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                Expanded(child: Text('Academic year', overflow: TextOverflow.ellipsis, style: inter(13.75, color: t.text2))),
                Text(pct(yp), style: inter(22, weight: 600, color: low ? t.bad : t.ok, height: 1.3).copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
              ]),
              const SizedBox(height: 12),
              Meter(yp == null ? 0 : numberOf(yp), tone: low ? Tone.bad : Tone.ok),
              if (low) ...[
                const SizedBox(height: 12),
                Note("Attendance is below the school's required $threshold%. Please speak to the class teacher.", warn: true),
              ],
              const SizedBox(height: 12),
              Row(children: [
                box('Present', ms['present'], t.ok),
                const SizedBox(width: 8),
                box('Absent', ms['absent'], t.bad),
                const SizedBox(width: 8),
                box('Late', ms['late'], t.warn),
                const SizedBox(width: 8),
                box('Half', ms['halfDay'], t.info),
              ]),
              const SizedBox(height: 12),
              Text('This month: ${pct(ms['percent'])} over ${ms['days']} school days', style: inter(12.5, color: t.text2)),
            ]),
          ),
          CardBox(
            title: 'Absent, late or half day this month',
            pad: false,
            child: missed.isEmpty
                ? const Empty('Full attendance this month')
                : Column(children: [
                    for (var i = 0; i < missed.length; i++)
                      Container(
                        constraints: const BoxConstraints(minHeight: 50),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        decoration: BoxDecoration(border: Border(top: BorderSide(color: i == 0 ? Colors.transparent : t.border))),
                        child: Row(children: [
                          Expanded(
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(longDate(missed[i]['date']), style: inter(12.5, weight: 600, color: t.text, height: 1.4)),
                              if ('${missed[i]['remark'] ?? ''}'.isNotEmpty) Text('${missed[i]['remark']}', style: inter(11.5, color: t.text2, height: 1.4)),
                            ]),
                          ),
                          Tag(_status[missed[i]['status']] ?? '${missed[i]['status']}', tone: switch (missed[i]['status']) { 'A' => Tone.bad, 'L' => Tone.warn, _ => Tone.plain }),
                        ]),
                      ),
                  ]),
          ),
        ];
      },
    );
  }
}

class _Key extends StatelessWidget {
  const _Key(this.label, this.color, {this.border});
  final String label;
  final Color color;
  final Color? border;
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 10, height: 10, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3), border: border == null ? null : Border.all(color: border!))),
        const SizedBox(width: 6),
        Text(label, style: inter(12, color: Tk.of(context).text2, height: 1.3)),
      ]);
}

class _Calendar extends StatelessWidget {
  const _Calendar({required this.month, required this.marks, required this.holidays});
  final DateTime month;
  final Map<String, String> marks;
  final Map<String, String> holidays;

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final days = DateTime(month.year, month.month + 1, 0).day;
    final blank = DateTime(month.year, month.month, 1).weekday - 1;
    final today = isoDay(DateTime.now());
    (Color, Color) tint(String? s, bool hol) => switch (s) {
          'P' => (t.okBg, t.ok),
          'A' => (t.bad, Colors.white),
          'L' => (t.warnBg, t.warn),
          'H' => (t.infoBg, t.info),
          _ => hol ? (t.surface3, t.text3) : (t.surface2, t.text2),
        };
    return GridView.count(
      crossAxisCount: 7,
      mainAxisSpacing: 6,
      crossAxisSpacing: 6,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      children: [
        for (final d in const ['M', 'T', 'W', 'T', 'F', 'S', 'S'])
          Center(child: Text(d, style: inter(11, weight: 650, color: t.text3, height: 1))),
        for (var i = 0; i < blank; i++) const SizedBox(),
        for (var day = 1; day <= days; day++)
          () {
            final iso = isoDay(DateTime(month.year, month.month, day));
            final status = marks[iso];
            final holiday = holidays[iso];
            final (bg, fg) = tint(status, status == null && holiday != null);
            return Container(
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: bg,
                borderRadius: BorderRadius.circular(10),
                border: iso == today ? Border.all(color: t.brand, width: 2) : null,
              ),
              child: Text('$day', semanticsLabel: '$day ${_status[status] ?? holiday ?? ''}', style: inter(13, weight: 600, color: fg, height: 1)),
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
            CardBox(
              margin: const EdgeInsets.only(bottom: 10),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${h['subject']}', style: inter(12, weight: 700, color: Tk.of(context).brand)),
                const SizedBox(height: 2),
                Text('${h['title']}', style: display(15, weight: 700, color: Tk.of(context).text)),
                if ('${h['details'] ?? ''}'.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text('${h['details']}', style: inter(13.5, color: Tk.of(context).text2)),
                ],
                if (rows(h['files']).isNotEmpty) ...[
                  const SizedBox(height: 8),
                  FileChips(
                    files: rows(h['files']),
                    onOpen: (f) => openFile(context, api, '/parent/children/${child['id']}/homework/files/${f['id']}', f),
                  ),
                ],
                const SizedBox(height: 8),
                Text(
                  [
                    if (h['dueDate'] != null) 'Due ${date(h['dueDate'])}',
                    if (h['author'] != null) '${h['author']}',
                    if (h['editedAt'] != null) 'Edited',
                  ].join(' · '),
                  style: inter(12, color: Tk.of(context).text3),
                ),
              ]),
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
              CardBox(
                margin: const EdgeInsets.only(bottom: 10),
                pad: false,
                child: ExpansionTile(
                  shape: const Border(),
                  collapsedShape: const Border(),
                  title: Text(_days[(day - 1).clamp(0, 6)], style: display(14.5, weight: 700, color: Tk.of(context).text)),
                  initiallyExpanded: day == today,
                  children: [
                    for (final p in periods)
                      () {
                        final e = entries.where((e) => numberOf(e['day']) == day && e['periodId'] == p['id']).firstOrNull;
                        return ListTile(
                          dense: true,
                          leading: Text('${p['startsAt']}\n${p['endsAt']}', style: inter(11.5, color: Tk.of(context).text3)),
                          title: Text(p['isBreak'] == true ? '${p['label']}' : '${e?['subject'] ?? 'Free'}',
                              style: inter(14, weight: 600, color: p['isBreak'] == true || e == null ? Tk.of(context).text3 : Tk.of(context).text)),
                          subtitle: e?['teacherName'] == null ? null : Text('${e!['teacherName']}', style: inter(12, color: Tk.of(context).text3)),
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
              return CardBox(
                margin: const EdgeInsets.only(bottom: 10),
                pad: false,
                child: ExpansionTile(
                  shape: const Border(),
                  collapsedShape: const Border(),
                  title: Text('${e['examName']}', style: display(14.5, weight: 700, color: Tk.of(context).text)),
                  subtitle: Text('${total['marks']} / ${total['maxMarks']} · ${total['percent']}% · Grade ${total['grade']}',
                      style: inter(12.5, color: Tk.of(context).text2)),
                  initiallyExpanded: e == exams.first,
                  children: [
                    for (final s in rows(e['subjects']))
                      ListTile(
                        dense: true,
                        title: Text('${s['subject']}'),
                        subtitle: Text(s['absent'] == true
                            ? 'Absent'
                            : '${s['marks'] ?? '—'} / ${s['maxMarks']}${s['parts'] == null ? '' : '\n${rows(s['parts']).map((p) => '${p['name']} ${p['marks'] ?? '—'}/${p['max']}').join(' · ')}'}'),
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
