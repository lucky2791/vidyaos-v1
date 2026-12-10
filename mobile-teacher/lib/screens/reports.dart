import 'package:flutter/material.dart';
import 'package:printing/printing.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';
import 'fees.dart' show methodLabel;
import 'students.dart';

/// School reports and the leadership desk, as the web app shows them on a phone.

/// Reports that arrive as ready tables and print the same way.
const _sheets = {'register', 'results', 'strength', 'staff-attendance'};

const _gap = SizedBox(height: 10);

String _query(Map<String, String> q) => q.entries.where((e) => e.value.isNotEmpty).map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value)}').join('&');

Map<String, String> _set(Map<String, String> q) => {for (final e in q.entries) if (e.value.isNotEmpty) e.key: e.value};

Widget _dates(String from, String to, void Function(String) onFrom, void Function(String) onTo) => Row(children: [
      Expanded(child: Labelled('From', DateBox(value: from, onChanged: onFrom))),
      const SizedBox(width: 8),
      Expanded(child: Labelled('To', DateBox(value: to, onChanged: onTo))),
    ]);

class ReportsScreen extends StatefulWidget {
  const ReportsScreen({super.key, required this.api});
  final Api api;
  @override
  State<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends State<ReportsScreen> {
  String _tab = 'attendance', _from = '', _to = '', _classId = '', _sectionId = '';
  List<Json> _classes = const [];
  List<Json> _exams = const [];
  String _examId = '', _month = isoDay(DateTime.now()).substring(0, 7);
  Api get api => widget.api;

  @override
  void initState() {
    super.initState();
    _loadClasses();
  }

  Future<void> _loadClasses() async {
    try {
      final c = await loadClasses(api);
      if (mounted) setState(() => _classes = c);
      final e = rows(await api.get('/exams'));
      if (mounted) {
        setState(() {
          _exams = e;
          if (e.isNotEmpty) _examId = '${e.first['id']}';
        });
      }
    } on ApiException {
      // The class filter stays empty; the report itself still shows.
    }
  }

  Map<String, String> get _params => switch (_tab) {
        'collection' => {'from': _from, 'to': _to},
        'defaulters' => {'classId': _classId},
        'register' => {'sectionId': _sectionId, 'month': _month},
        'results' => {'examId': _examId, 'sectionId': _sectionId},
        'staff-attendance' => {'month': _month},
        'strength' => <String, String>{},
        _ => {'from': _from, 'to': _to, 'classId': _classId, 'sectionId': _sectionId},
      };

  Future<void> _export() => attempt(context, () async {
        final bytes = await api.bytes('/reports/$_tab?${_query({..._params, 'format': 'csv'})}');
        await Printing.sharePdf(bytes: bytes, filename: '$_tab-report.csv');
      });

  Widget get _exportButton => OutlinedButton.icon(icon: const Icon(Icons.download, size: 18), label: const Text('Export CSV'), onPressed: _export);

  Widget get _classPick => Labelled(
        'Class',
        Pick(
          value: _classId,
          options: {'': 'All classes', ...classOptions(_classes)},
          onChanged: (v) => setState(() {
            _classId = v;
            _sectionId = '';
          }),
        ),
      );

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab $_from $_to $_classId $_sectionId $_month $_examId'),
        title: 'Reports',
        sub: 'Filter, review and export',
        // A sheet is asked for only once everything it needs has been chosen.
        load: () async => _sheets.contains(_tab) && _params.values.any((v) => v.isEmpty) ? <String, dynamic>{} : await api.get('/reports/$_tab', _set(_params)) as Json,
        children: (context, d, reload) => [
          Tabs(
            items: {
              'attendance': 'Attendance',
              'register': 'Monthly register',
              if (api.can('reports.read') || api.can('exams.manage')) 'results': 'Exam results',
              if (api.can('reports.read')) ...{'strength': 'Student strength', 'collection': 'Fee collection', 'defaulters': 'Fee defaulters'},
              if (api.can('hr.manage')) 'staff-attendance': 'Staff attendance',
            },
            value: _tab,
            // The section chosen for one report stays only where it means the same.
            onChanged: (v) => setState(() => _tab = v),
          ),
          ...switch (_tab) { 'collection' => _collection(d), 'defaulters' => _defaulters(d), 'attendance' => _attendance(d), _ => _sheet(d) },
        ],
      );

  List<Widget> _attendance(Json d) {
    final s = d['summary'] as Json;
    final items = rows(d['items']);
    String pct(dynamic v) => v == null ? '—' : '$v%';
    return [
      _dates(_from.isEmpty ? '${d['from']}' : _from, _to.isEmpty ? '${d['to']}' : _to, (v) => setState(() => _from = v), (v) => setState(() => _to = v)),
      _classPick,
      if (_classId.isNotEmpty) Labelled('Section', Pick(value: _sectionId, options: {'': 'All sections', ...sectionOptions(_classes, _classId)}, onChanged: (v) => setState(() => _sectionId = v))),
      _exportButton,
      _gap,
      Stats([('Students', '${s['students']}'), ('Average attendance', pct(s['averagePercent'])), ('Below ${d['threshold']}%', '${s['low']}')]),
      if (s['markedDays'] != null)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Text('Marked: ${s['markedStudents']} of ${s['students']} students, ${s['markedDays']} ${s['markedDays'] == 1 ? 'day' : 'days'}', style: inter(12.5, color: Tk.of(context).text2)),
        ),
      _gap,
      if (items.isEmpty)
        const Empty('No students')
      else
        CardBox(
          pad: false,
          child: RowList([
            for (final r in items)
              ListRow(
                onTap: () => push(context, StudentScreen(api: api, id: '${r['id']}')),
                trailing: Pill(pct(r['percent']), tone: r['low'] == true ? PillTone.bad : PillTone.ok),
                child: RowText(fullName(r), lines: ['${r['className']}-${r['sectionName']} · ${r['present']}P ${r['absent']}A ${r['late']}L of ${r['days']}']),
              ),
          ]),
        ),
    ];
  }

  /// Register, results, strength and staff attendance.
  List<Widget> _sheet(Json d) {
    final t = Tk.of(context);
    final now = DateTime.now();
    final months = {
      for (var i = 0; i < 12; i++) isoDay(DateTime(now.year, now.month - i)).substring(0, 7): date(isoDay(DateTime(now.year, now.month - i))).replaceFirst(RegExp(r'^\d+\s+'), ''),
    };
    final needsSection = _tab == 'register' || _tab == 'results';
    String path(String format) => '/reports/$_tab?${_query({..._params, 'format': format})}';
    return [
      if (_tab == 'results') Labelled('Exam', Pick(value: _examId, options: {for (final e in _exams) '${e['id']}': '${e['name']}'}, onChanged: (v) => setState(() => _examId = v))),
      if (needsSection) Labelled('Section', Pick(value: _sectionId, options: sectionOptions(_classes), onChanged: (v) => setState(() => _sectionId = v))),
      if (_tab == 'register' || _tab == 'staff-attendance') Labelled('Month', Pick(value: _month, options: months, onChanged: (v) => setState(() => _month = v))),
      if (d['tables'] == null)
        Empty(_tab == 'results' ? 'Pick an exam and a section' : 'Pick a section')
      else ...[
        Row(children: [
          Expanded(child: FilledButton.icon(icon: const Icon(Icons.print_outlined, size: 18), label: const Text('Print (PDF)'), onPressed: () => openPdf(context, api, path('pdf'), '$_tab.pdf'))),
          const SizedBox(width: 8),
          Expanded(child: _exportButton),
        ]),
        _gap,
        Stats([for (final x in rows(d['summary'])) ('${x['label']}', '${x['value']}')]),
        _gap,
        for (final table in rows(d['tables']))
          CardBox(
            title: table['title'] as String?,
            pad: false,
            margin: const EdgeInsets.only(bottom: 10),
            child: rows(table['rows']).isEmpty
                ? const Empty('Nothing to show')
                : SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: DataTable(
                      columnSpacing: 14,
                      horizontalMargin: 12,
                      headingRowHeight: 40,
                      dataRowMinHeight: 34,
                      dataRowMaxHeight: 34,
                      columns: [
                        for (final c in rows(table['columns']))
                          DataColumn(numeric: c['align'] == 'right', label: Text('${c['label']}', style: inter(12, weight: 700, color: t.text2))),
                      ],
                      rows: [
                        for (final r in [...rows(table['rows']), if (table['footer'] != null) table['footer'] as Json])
                          DataRow(cells: [for (final c in rows(table['columns'])) DataCell(Text('${r[c['key']] ?? ''}', style: inter(12.5, color: t.text)))]),
                      ],
                    ),
                  ),
          ),
        if (d['note'] != null) Text('${d['note']}', style: inter(11.5, color: t.text3)),
      ],
    ];
  }

  List<Widget> _collection(Json d) {
    final total = d['total'] as Json;
    final methods = rows(d['byMethod']), daily = rows(d['daily']), byClass = rows(d['byClass']);
    final max = daily.fold<num>(1, (m, x) => numberOf(x['amountPaise']) > m ? numberOf(x['amountPaise']) : m);
    Widget amounts(String title, List<(String, num)> list, String none) => CardBox(
          title: title,
          pad: false,
          margin: const EdgeInsets.only(bottom: 10),
          child: list.isEmpty
              ? Empty(none)
              : RowList([
                  for (final (label, paise) in list)
                    ListRow(trailing: Text(rupees(paise), style: inter(14, weight: 700, color: Tk.of(context).text)), child: RowText(label, bold: false)),
                ]),
        );
    return [
      _dates(_from.isEmpty ? '${d['from']}' : _from, _to.isEmpty ? '${d['to']}' : _to, (v) => setState(() => _from = v), (v) => setState(() => _to = v)),
      _exportButton,
      _gap,
      Stats([('Collected', rupees(total['amountPaise'])), ('Payments', '${total['count']}')]),
      _gap,
      amounts('By method', [for (final m in methods) (methodLabel['${m['method']}'] ?? '${m['method']}', numberOf(m['amountPaise']))], 'No payments'),
      if (daily.isNotEmpty)
        CardBox(
          title: 'Daily collection',
          margin: const EdgeInsets.only(bottom: 10),
          child: Column(children: [
            for (final x in daily)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Row(children: [
                  SizedBox(width: 78, child: Text(date(x['date']), style: inter(11.5, color: Tk.of(context).text2))),
                  Expanded(child: Meter(100 * numberOf(x['amountPaise']) / max)),
                  SizedBox(width: 72, child: Text(rupeesShort(x['amountPaise']), textAlign: TextAlign.right, style: inter(12.5, weight: 700, color: Tk.of(context).text))),
                ]),
              ),
          ]),
        ),
      amounts('By class', [for (final c in byClass) ('${c['className']}', numberOf(c['amountPaise']))], 'No payments'),
    ];
  }

  List<Widget> _defaulters(Json d) {
    final s = d['summary'] as Json;
    final items = rows(d['items']);
    final t = Tk.of(context);
    return [
      _classPick,
      _exportButton,
      _gap,
      Stats([('Students with overdue fees', '${s['students']}'), ('Total overdue', rupees(s['duePaise']))]),
      _gap,
      if (items.isEmpty)
        const Empty('No overdue fees')
      else
        CardBox(
          pad: false,
          child: RowList([
            for (final r in items)
              ListRow(
                onTap: () => push(context, StudentScreen(api: api, id: '${r['id']}')),
                trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                  Text(rupees(r['duePaise']), style: inter(14, weight: 700, color: t.bad)),
                  if ('${r['guardianPhone'] ?? ''}'.isNotEmpty)
                    IconButton(tooltip: 'Call guardian', icon: const Icon(Icons.phone_outlined, size: 19), onPressed: () => launchUrl(Uri(scheme: 'tel', path: '${r['guardianPhone']}'))),
                ]),
                child: RowText(fullName(r), lines: ['${r['className']}-${r['sectionName']} · ${r['daysOverdue']} days · ${r['guardianName'] ?? ''}']),
              ),
          ]),
        ),
    ];
  }
}

// ── Leadership ───────────────────────────────────────────────────────────

class LeaderScreen extends StatefulWidget {
  const LeaderScreen({super.key, required this.api});
  final Api api;
  @override
  State<LeaderScreen> createState() => _LeaderScreenState();
}

class _LeaderScreenState extends State<LeaderScreen> {
  String _tab = 'compliance';
  String _days = '30';
  Api get api => widget.api;

  Future<void> _form(String title, List<F> fields, Future<void> Function(Map<String, Object?>) send, Reload reload) async {
    if (await formSheet(context, title: title, fields: fields, send: send)) await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab $_days'),
        title: 'Leadership',
        load: () async => await api.get('/leader/$_tab', _tab == 'sentiment' ? {'days': _days} : null) as Json,
        children: (context, d, reload) => [
          Tabs(items: const {'compliance': 'Compliance', 'sentiment': 'Parent sentiment', 'board': 'Board pack'}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ...switch (_tab) { 'sentiment' => _sentiment(d, reload), 'board' => _board(d), _ => _compliance(d, reload) },
        ],
      );

  List<Widget> _compliance(Json d, Reload reload) {
    final items = rows(d['items']);
    final bad = rows(d['signals']).where((s) => s['bad'] == true).toList();
    final manage = api.can('compliance.manage');
    return [
      Stats([('Done', d['percentDone'] == null ? '—' : '${d['percentDone']}%'), ('Overdue', '${d['overdue']}'), ('Due in 30 days', '${d['soon']}')]),
      _gap,
      if (bad.isNotEmpty) Note(bad.map((s) => '${s['label']}: ${s['count']}').join(' · '), title: 'From the school\'s own records', warn: true),
      if (manage)
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: FilledButton.icon(
            icon: const Icon(Icons.add, size: 18),
            label: const Text('Add item'),
            onPressed: () => _form(
              'Compliance item',
              [
                const F('title', 'What'),
                const F('category', 'Area', kind: Kind.select, options: {'safety': 'Safety', 'statutory': 'Statutory', 'academic': 'Academic', 'hr': 'HR', 'finance': 'Finance'}),
                F('dueOn', 'Due on', kind: Kind.date, initial: isoDay(DateTime.now())),
                const F('owner', 'Owner', optional: true),
              ],
              (v) => api.post('/leader/compliance', {'owner': '', ...v}),
              reload,
            ),
          ),
        ),
      if (items.isEmpty)
        const Empty('No compliance items yet')
      else
        CardBox(
          pad: false,
          child: RowList([
            for (final i in items)
              ListRow(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  RowText('${i['title']}', lines: ['${i['category']} · due ${date(i['dueOn'])}${'${i['owner'] ?? ''}'.isNotEmpty ? ' · ${i['owner']}' : ''}']),
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    Pill(
                      switch (i['status']) { 'done' => 'Done', 'overdue' => 'Overdue', 'soon' => 'Due soon', _ => 'Later' },
                      tone: switch (i['status']) { 'done' => PillTone.ok, 'overdue' => PillTone.bad, 'soon' => PillTone.warn, _ => PillTone.plain },
                    ),
                    if (i['doneOn'] == null && manage)
                      TextButton(
                        onPressed: () async {
                          await attempt(context, () => api.post('/leader/compliance/${i['id']}/done'));
                          await reload();
                        },
                        child: const Text('Mark done'),
                      ),
                  ]),
                ]),
              ),
          ]),
        ),
    ];
  }

  List<Widget> _sentiment(Json d, Reload reload) {
    final split = d['split'] as Json;
    final cats = rows(d['byCategory']), recent = rows(d['recentNegative']);
    final change = d['change'] as num?;
    return [
      Chips(options: const {'7': '7 days', '30': '30 days', '90': '90 days'}, value: _days, onPick: (v) => setState(() => _days = v)),
      _gap,
      if (api.can('compliance.manage'))
        OutlinedButton.icon(
          icon: const Icon(Icons.add, size: 18),
          label: const Text('Log feedback'),
          onPressed: () => _form(
            'Log feedback',
            const [
              F('category', 'Area', kind: Kind.select, options: {'teaching': 'Teaching', 'communication': 'Communication', 'transport': 'Transport', 'canteen': 'Canteen', 'safety': 'Safety', 'fees': 'Fees', 'other': 'Other'}),
              F('rating', 'Rating (1 to 5)', kind: Kind.number),
              F('body', 'What was said', kind: Kind.lines, optional: true),
            ],
            (v) => api.post('/leader/feedback', {'body': '', ...v}),
            reload,
          ),
        ),
      _gap,
      Stats([
        ('Average rating${change == null ? '' : ' (${change >= 0 ? '+' : ''}$change)'}', d['averageRating'] == null ? '—' : '${d['averageRating']} / 5'),
        ('Positive', '${split['positive']}%'),
        ('Negative', '${split['negative']}%'),
      ]),
      _gap,
      CardBox(
        title: 'By area, most concern first',
        pad: false,
        child: cats.isEmpty
            ? const Empty('No feedback in this period')
            : RowList([
                for (final c in cats)
                  ListRow(
                    trailing: Pill('${c['negativePercent']}% negative', tone: numberOf(c['negativePercent']) >= 50 ? PillTone.bad : numberOf(c['negativePercent']) >= 25 ? PillTone.warn : PillTone.ok),
                    child: RowText('${c['category']}', lines: ['${c['count']} responses · average ${c['averageRating']}']),
                  ),
              ]),
      ),
      if (recent.isNotEmpty) ...[
        _gap,
        CardBox(
          title: 'Latest concerns',
          pad: false,
          child: RowList([
            for (final r in recent)
              ListRow(child: RowText('${r['body'] ?? ''}'.isEmpty ? 'Rated ${r['rating']} of 5' : '${r['body']}', lines: ['${r['category']} · ${r['source']} · ${date(r['createdAt'])}'])),
          ]),
        ),
      ],
    ];
  }

  List<Widget> _board(Json d) {
    final s = d['students'] as Json, f = d['fees'] as Json, c = d['compliance'] as Json, m = d['sentiment'] as Json, o = d['operations'] as Json;
    return [
      const Note('Printing is recorded in the audit log.', title: 'Every printed copy carries a watermark with your name and the date.'),
      _gap,
      FilledButton.icon(icon: const Icon(Icons.description_outlined, size: 18), label: const Text('Open board pack (PDF)'), onPressed: () => openPdf(context, api, '/leader/board?format=pdf', 'board-pack.pdf')),
      _gap,
      Stats([
        ('Active students', '${s['active']}'),
        ('Attendance, 30 days', s['attendancePercent'] == null ? '—' : '${s['attendancePercent']}%'),
        ('Compliance done', c['percentDone'] == null ? '—' : '${c['percentDone']}%'),
        ('Collected this month', rupees(f['collectedThisMonthPaise'])),
        ('Outstanding', rupees(f['outstandingPaise'])),
        ('Families overdue', '${f['defaulters']}'),
        ('Parent rating', m['averageRating'] == null ? '—' : '${m['averageRating']} / 5'),
        ('Open tickets', '${o['openTickets']}'),
        ('Incidents pending', '${o['openIncidents']}'),
      ]),
    ];
  }
}
