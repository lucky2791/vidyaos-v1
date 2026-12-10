import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';
import 'fees.dart';

/// The web app's student screens as a phone shows them: the list with search and
/// filters, admission, and one student's profile.

const _blood = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const _certificate = {'bonafide': 'Bonafide certificate', 'transfer': 'Transfer certificate', 'character': 'Character certificate'};
const _relations = {'Father': 'Father', 'Mother': 'Mother', 'Guardian': 'Guardian'};

/// Admit (no [student]) or edit a student. Guardians are entered on admission.
Future<bool> studentForm(BuildContext context, Api api, List<Json> classes, [Json? student]) {
  final s = student ?? const <String, dynamic>{};
  String v(String k) => '${s[k] ?? ''}';
  return formSheet(
    context,
    title: student == null ? 'Admit a student' : 'Edit ${s['firstName']}',
    action: student == null ? 'Admit student' : 'Save changes',
    fields: [
      F('firstName', 'First name', initial: v('firstName')),
      F('lastName', 'Last name', initial: v('lastName'), optional: true),
      F('admissionNo', 'Admission no.', initial: v('admissionNo')),
      F('sectionId', 'Class & section', kind: Kind.select, options: sectionOptions(classes), initial: v('sectionId')),
      F('gender', 'Gender', kind: Kind.select, options: const {'M': 'Male', 'F': 'Female', 'O': 'Other'}, initial: s['gender'] ?? 'M'),
      F('dob', 'Date of birth', kind: Kind.date, initial: v('dob'), optional: true),
      F('rollNo', 'Roll no.', kind: Kind.number, initial: v('rollNo'), optional: true),
      F('bloodGroup', 'Blood group', kind: Kind.select, options: {for (final b in _blood) b: b}, initial: v('bloodGroup'), optional: true),
      if (student != null) F('status', 'Status', kind: Kind.select, options: const {'active': 'Active', 'inactive': 'Inactive (left)', 'alumni': 'Alumni (passed out)'}, initial: s['status']),
      F('category', 'Category', kind: Kind.select, options: const {'General': 'General', 'OBC': 'OBC', 'SC': 'SC', 'ST': 'ST', 'EWS': 'EWS'}, initial: v('category'), optional: true),
      F('apaarId', 'APAAR ID', initial: v('apaarId'), optional: true),
      F('pen', 'PEN', initial: v('pen'), optional: true),
      F('previousSchool', 'Previous school', initial: v('previousSchool'), optional: true),
      F('address', 'Address', kind: Kind.lines, initial: v('address'), optional: true),
      if (student == null) ...[
        const F('gName', 'Parent / guardian name', optional: true, hint: 'The parent gets an app login with this mobile number.'),
        const F('gPhone', 'Parent mobile', kind: Kind.phone, optional: true),
        const F('gRelation', 'Relation', kind: Kind.select, options: _relations),
        const F('gEmail', 'Parent email', optional: true),
        const F('g2Name', 'Second guardian name', optional: true),
        const F('g2Phone', 'Second guardian mobile', kind: Kind.phone, optional: true),
      ],
    ],
    send: (x) async {
      final body = <String, Object?>{
        for (final k in ['admissionNo', 'firstName', 'sectionId', 'gender']) k: x[k],
        'lastName': x['lastName'] ?? '',
        for (final k in ['dob', 'rollNo', 'bloodGroup', 'address', 'category', 'apaarId', 'pen', 'previousSchool']) k: x[k],
      };
      if (student != null) {
        body['status'] = x['status'];
        await api.put('/students/${s['id']}', body);
      } else {
        body['guardians'] = [
          if (x['gName'] != null || x['gPhone'] != null) {'name': x['gName'] ?? '', 'phone': x['gPhone'] ?? '', 'relation': x['gRelation'], 'email': ?x['gEmail']},
          if (x['g2Name'] != null || x['g2Phone'] != null) {'name': x['g2Name'] ?? '', 'phone': x['g2Phone'] ?? '', 'relation': 'Mother'},
        ];
        await api.post('/students', body);
      }
    },
  );
}

class StudentsScreen extends StatefulWidget {
  const StudentsScreen({super.key, required this.api});
  final Api api;
  @override
  State<StudentsScreen> createState() => _StudentsScreenState();
}

class _StudentsScreenState extends State<StudentsScreen> {
  static const _size = 30;
  String _q = '', _classId = '', _sectionId = '', _status = 'active', _gender = '', _dues = '';
  int _page = 1;

  Future<void> _filters(List<Json> classes) async {
    var classId = _classId, sectionId = _sectionId, status = _status, gender = _gender, dues = _dues;
    final done = await showSheet(
      context,
      title: 'Filters',
      action: 'Show results',
      cancel: 'Close',
      body: (context, refresh) => [
        Labelled('Class', Pick(value: classId, options: {'': 'All classes', ...classOptions(classes)}, onChanged: (v) => refresh(() { classId = v; sectionId = ''; }))),
        Labelled('Section', Pick(value: sectionId, options: {'': 'All sections', ...sectionOptions(classes, classId)}, onChanged: (v) => refresh(() => sectionId = v))),
        Labelled('Status', Pick(value: status, options: const {'active': 'Active', 'inactive': 'Inactive', 'alumni': 'Alumni', '': 'All statuses'}, onChanged: (v) => refresh(() => status = v))),
        Labelled('Gender', Pick(value: gender, options: const {'': 'Any gender', 'M': 'Boys', 'F': 'Girls'}, onChanged: (v) => refresh(() => gender = v))),
        if (widget.api.can('fees.read')) Labelled('Fee dues', Pick(value: dues, options: const {'': 'Any fee status', 'true': 'With pending fees'}, onChanged: (v) => refresh(() => dues = v))),
        TextButton(onPressed: () => refresh(() { classId = ''; sectionId = ''; gender = ''; dues = ''; status = 'active'; }), child: const Text('Reset')),
      ],
      save: () async => true,
    );
    if (done && mounted) {
      setState(() {
        _classId = classId;
        _sectionId = sectionId;
        _status = status;
        _gender = gender;
        _dues = dues;
        _page = 1;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final filtering = [_classId, _sectionId, _gender, _dues, _status == 'active' ? '' : _status].any((v) => v.isNotEmpty);
    return LoadPage<(Json, List<Json>)>(
      key: ValueKey((_q, _classId, _sectionId, _status, _gender, _dues, _page)),
      title: 'Students',
      load: () async => (
        await widget.api.get('/students', {'q': _q, 'classId': _classId, 'sectionId': _sectionId, 'status': _status, 'gender': _gender, 'hasDues': _dues, 'sort': 'class', 'page': '$_page', 'pageSize': '$_size'}) as Json,
        await loadClasses(widget.api),
      ),
      children: (context, data, reload) {
        final (d, classes) = data;
        final list = rows(d['items']);
        return [
          Row(children: [
            Expanded(child: SearchBox(hint: 'Name, admission no., phone', initial: _q, onSearch: (v) => setState(() { _q = v; _page = 1; }))),
            const SizedBox(width: 8),
            IconButton.outlined(tooltip: 'Filters', isSelected: filtering, icon: Icon(Icons.tune_rounded, color: filtering ? t.brand : t.text2), onPressed: () => _filters(classes)),
          ]),
          Padding(padding: const EdgeInsets.fromLTRB(4, 12, 4, 8), child: Text('${d['total']} students', style: inter(12.5, color: t.text2))),
          if (widget.api.can('students.write'))
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: FilledButton.icon(
                icon: const Icon(Icons.person_add_alt_1, size: 18),
                label: const Text('Admit student'),
                onPressed: () async {
                  if (await studentForm(context, widget.api, classes)) await reload();
                },
              ),
            ),
          if (list.isEmpty)
            const Empty('No students found. Try a different search or filter.')
          else
            CardBox(
              pad: false,
              child: RowList([
                for (final s in list)
                  ListRow(
                    leading: Avatar(fullName(s)),
                    trailing: Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
                    onTap: () async {
                      await push(context, StudentScreen(api: widget.api, id: '${s['id']}'));
                      await reload();
                    },
                    child: RowText(fullName(s), titleLines: 1, lines: [
                      '${s['className'] ?? ''}-${s['sectionName'] ?? ''} · Roll ${s['rollNo'] ?? '—'}${numberOf(s['duePaise']) > 0 ? ' · ${rupees(s['duePaise'])} ${numberOf(s['overduePaise']) > 0 ? 'overdue' : 'due'}' : ''}',
                    ]),
                  ),
              ]),
            ),
          Pager(page: _page, pageSize: _size, total: numberOf(d['total']).toInt(), onPage: (p) => setState(() => _page = p)),
        ];
      },
    );
  }
}

class StudentScreen extends StatefulWidget {
  const StudentScreen({super.key, required this.api, required this.id});
  final Api api;
  final String id;
  @override
  State<StudentScreen> createState() => _StudentScreenState();
}

class _StudentScreenState extends State<StudentScreen> {
  String _tab = 'overview';
  String _month = isoDay(DateTime.now()).substring(0, 7);

  Api get api => widget.api;

  Future<(Json, Json?, List<Json>?, List<Json>?)> _load() async {
    final s = await api.get('/students/${widget.id}') as Json;
    final att = _tab == 'attendance' ? await api.get('/attendance/students/${widget.id}', {'month': _month}) as Json : null;
    // Notes are only for the class teacher, principal and administrator.
    List<Json>? notes;
    if (_tab == 'overview') {
      try {
        notes = rows(await api.get('/teacher/students/${widget.id}/notes'));
      } on ApiException {
        notes = null;
      }
    }
    final certificates = _tab == 'overview' && api.can('students.write') ? rows(await api.get('/students/${widget.id}/certificates')) : null;
    return (s, att, notes, certificates);
  }

  Future<void> _issue(BuildContext context, Reload reload) async {
    String? issued;
    final ok = await formSheet(
      context,
      title: 'Issue a certificate',
      action: 'Issue & print',
      fields: [
        const F('kind', 'Certificate', kind: Kind.select, options: _certificate),
        F('purpose', 'Purpose', optional: true, showIf: (v) => v['kind'] == 'bonafide'),
        F('conduct', 'Conduct', initial: 'Good', optional: true, showIf: (v) => v['kind'] != 'bonafide'),
        F('leavingDate', 'Date of leaving', kind: Kind.date, initial: isoDay(DateTime.now()), showIf: (v) => v['kind'] == 'transfer', hint: 'The student is marked as having left. Compare the printed format with the one your board requires.'),
        F('reason', 'Reason for leaving', optional: true, showIf: (v) => v['kind'] == 'transfer'),
        F('allowDues', 'Issue even if fees are unpaid', kind: Kind.check, showIf: (v) => v['kind'] == 'transfer'),
      ],
      send: (v) async {
        final r = await api.post('/students/${widget.id}/certificates', {'purpose': '', 'conduct': 'Good', 'reason': '', 'allowDues': false, 'leavingDate': isoDay(DateTime.now()), ...v});
        if (r is Map) issued = '${r['id']}';
      },
    );
    if (!ok) return;
    await reload();
    if (issued != null && context.mounted) await openPdf(context, api, '/certificates/$issued.pdf', 'certificate.pdf');
  }

  @override
  Widget build(BuildContext context) => LoadPage<(Json, Json?, List<Json>?, List<Json>?)>(
        key: ValueKey((_tab, _month)),
        title: 'Student',
        load: _load,
        children: (context, data, reload) {
          final (s, att, notes, certificates) = data;
          final t = Tk.of(context);
          final a = s['attendance'] as Json? ?? const {};
          final days = numberOf(a['days']);
          final percent = days == 0 ? null : (1000 * (numberOf(a['present']) + numberOf(a['late']) + numberOf(a['halfDay']) * 0.5) / days).round() / 10;
          final guardians = rows(s['guardians']);
          final invoices = rows(s['invoices']);
          final write = api.can('students.write');
          final due = numberOf(s['duePaise']);
          return [
            CardBox(
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Avatar(fullName(s), size: 52),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(fullName(s), style: display(19, weight: 750, color: t.text)),
                    Text('${s['className']}-${s['sectionName']} · Roll ${s['rollNo'] ?? '—'} · ${s['admissionNo']}', style: inter(12.5, color: t.text2)),
                    const SizedBox(height: 8),
                    Wrap(spacing: 6, runSpacing: 6, children: [
                      Pill('${s['status']}', tone: s['status'] == 'active' ? PillTone.ok : PillTone.plain),
                      Pill('Attendance ${percent == null ? '—' : '$percent%'}', tone: percent != null && percent < 75 ? PillTone.bad : PillTone.info),
                      if (api.can('fees.read')) due > 0 ? Pill('${rupees(due)} due', tone: PillTone.bad) : const Pill('No dues', tone: PillTone.ok),
                    ]),
                  ]),
                ),
                if (write)
                  IconButton(
                    tooltip: 'Edit',
                    icon: Icon(Icons.edit_outlined, color: t.text2),
                    onPressed: () async {
                      final classes = await loadClasses(api);
                      if (context.mounted && await studentForm(context, api, classes, s)) await reload();
                    },
                  ),
              ]),
            ),
            const SizedBox(height: 8),
            Tabs(items: {'overview': 'Overview', 'attendance': 'Attendance', if (api.can('fees.read')) 'fees': 'Fees'}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
            if (_tab == 'overview') ...[
              CardBox(
                title: 'Details',
                child: Column(children: [
                  Detail('Gender', s['gender'] == 'M' ? 'Male' : s['gender'] == 'F' ? 'Female' : 'Other'),
                  Detail('Date of birth', date(s['dob'])),
                  Detail('Blood group', '${s['bloodGroup'] ?? '—'}'),
                  Detail('Category', '${s['category'] ?? '—'}'),
                  Detail('APAAR ID', '${s['apaarId'] ?? '—'}'),
                  Detail('PEN', '${s['pen'] ?? '—'}'),
                  Detail('Admitted on', date(s['admittedOn'])),
                  Detail('Address', '${s['address'] ?? '—'}'),
                ]),
              ),
              const SizedBox(height: 12),
              CardBox(
                title: 'Parents / guardians',
                pad: false,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  if (guardians.isEmpty) const Empty('No guardian linked. Add a parent so they can use the parent app.'),
                  RowList([
                    for (final g in guardians)
                      ListRow(
                        leading: Avatar('${g['name']}'),
                        trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                          if (g['phone'] != null) IconButton(tooltip: 'Call', icon: Icon(Icons.call_outlined, color: t.brand), onPressed: () => launchUrl(Uri(scheme: 'tel', path: '${g['phone']}'))),
                          if (write)
                            IconButton(
                              tooltip: 'Remove',
                              icon: Icon(Icons.delete_outline, color: t.text2),
                              onPressed: () async {
                                if (await confirmSheet(context, title: 'Remove guardian?', body: '${g['name']} will no longer see ${s['firstName']} in the parent app.', action: 'Remove', run: () => api.delete('/students/${widget.id}/guardians/${g['id']}'))) await reload();
                              },
                            ),
                        ]),
                        child: RowText('${g['name']}${g['isPrimary'] == true ? ' · Primary' : ''}', lines: [
                          [g['relation'], g['phone'], g['lastLoginAt'] != null ? 'active ${timeAgo(g['lastLoginAt'])}' : 'never signed in'].where((e) => e != null).join(' · '),
                        ]),
                      ),
                  ]),
                  if (write)
                    Padding(
                      padding: const EdgeInsets.all(12),
                      child: OutlinedButton.icon(
                        icon: const Icon(Icons.add, size: 18),
                        label: const Text('Add guardian'),
                        onPressed: () async {
                          final ok = await formSheet(
                            context,
                            title: 'Add guardian',
                            action: 'Add guardian',
                            fields: const [F('name', 'Name'), F('phone', 'Mobile', kind: Kind.phone), F('relation', 'Relation', kind: Kind.select, options: _relations, initial: 'Mother'), F('email', 'Email', optional: true)],
                            send: (v) => api.post('/students/${widget.id}/guardians', v),
                          );
                          if (ok) await reload();
                        },
                      ),
                    ),
                ]),
              ),
              if (certificates != null) ...[
                const SizedBox(height: 12),
                CardBox(
                  title: 'Certificates',
                  pad: false,
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    if (certificates.isEmpty) const Empty('None issued'),
                    RowList([
                      for (final c in certificates)
                        ListRow(
                          trailing: TextButton(onPressed: () => openPdf(context, api, '/certificates/${c['id']}.pdf', '${c['number']}.pdf'), child: const Text('Print')),
                          child: RowText(_certificate['${c['kind']}'] ?? '${c['kind']}', lines: ['${c['number']} · ${date(c['issuedOn'])}']),
                        ),
                    ]),
                    Padding(
                      padding: const EdgeInsets.all(12),
                      child: OutlinedButton.icon(
                        icon: const Icon(Icons.add, size: 18),
                        label: const Text('Issue certificate'),
                        onPressed: () => _issue(context, reload),
                      ),
                    ),
                  ]),
                ),
              ],
              if (notes != null) ...[
                const SizedBox(height: 12),
                CardBox(
                  title: 'Staff notes',
                  pad: false,
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Padding(
                      padding: const EdgeInsets.all(12),
                      child: OutlinedButton.icon(
                        icon: const Icon(Icons.add, size: 18),
                        label: const Text('Add note'),
                        onPressed: () async {
                          final ok = await formSheet(
                            context,
                            title: 'Add note',
                            action: 'Add note',
                            fields: const [F('body', 'Note', kind: Kind.lines, hint: 'Behaviour, health, talk with parents…')],
                            send: (v) => api.post('/teacher/students/${widget.id}/notes', v),
                          );
                          if (ok) await reload();
                        },
                      ),
                    ),
                    RowList([for (final n in notes) ListRow(child: RowText('${n['body']}', bold: false, titleLines: 10, lines: ['${n['author'] ?? ''} · ${dateTime(n['createdAt'])} · not shown to parents']))]),
                  ]),
                ),
              ],
              const SizedBox(height: 12),
              CardBox(
                title: 'This academic year',
                child: Column(children: [
                  Row(children: [
                    for (final c in [('Present', a['present'], t.ok), ('Absent', a['absent'], t.bad), ('Late', a['late'], t.warn), ('Half day', a['halfDay'], t.info)])
                      Expanded(
                        child: Column(children: [
                          Text('${numberOf(c.$2).toInt()}', style: display(22, weight: 750, color: c.$3)),
                          Text(c.$1, style: inter(11.5, color: t.text2)),
                        ]),
                      ),
                  ]),
                  const SizedBox(height: 10),
                  Text('${days.toInt()} school days marked · ${percent == null ? '—' : '$percent%'} attendance', style: inter(12.5, color: t.text2)),
                ]),
              ),
            ],
            if (_tab == 'attendance' && att != null) ..._attendance(context, att),
            if (_tab == 'fees') ...[
              CardBox(child: Detail('Outstanding', rupees(due))),
              const SizedBox(height: 12),
              CardBox(
                pad: false,
                child: invoices.isEmpty
                    ? const Empty('No invoices yet')
                    : RowList([
                        for (final i in invoices)
                          ListRow(
                            onTap: () async {
                              await push(context, InvoiceScreen(api: api, id: '${i['id']}'));
                              await reload();
                            },
                            trailing: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                              Text(rupees(i['totalPaise']), style: inter(14.5, weight: 700, color: t.text)),
                              Pill('${i['status']}', tone: i['status'] == 'paid' ? PillTone.ok : i['status'] == 'overdue' ? PillTone.bad : PillTone.info),
                            ]),
                            child: RowText('${i['periodLabel']}', lines: ['${i['number']} · due ${date(i['dueDate'])}']),
                          ),
                      ]),
              ),
            ],
          ];
        },
      );

  List<Widget> _attendance(BuildContext context, Json d) {
    final t = Tk.of(context);
    final first = DateTime.parse('$_month-01');
    final count = DateTime(first.year, first.month + 1, 0).day;
    final byDate = {for (final x in rows(d['days'])) '${x['date']}': x};
    final holidays = {for (final h in rows(d['holidays'])) '${h['date']}': h};
    final ms = d['monthSummary'] as Json? ?? const {};
    final ys = d['yearSummary'] as Json? ?? const {};
    final current = isoDay(DateTime.now()).substring(0, 7);
    String shift(int by) => isoDay(DateTime(first.year, first.month + by, 1)).substring(0, 7);
    (Color, Color) colours(String? status, bool holiday) => switch (status) {
          'P' => (t.okBg, t.ok),
          'A' => (t.bad, Colors.white),
          'L' => (t.warnBg, t.warn),
          'H' => (t.infoBg, t.info),
          _ => holiday ? (t.surface3, t.text3) : (Colors.transparent, t.text),
        };
    return [
      CardBox(
        child: Column(children: [
          Row(children: [
            IconButton(tooltip: 'Previous month', icon: const Icon(Icons.chevron_left), onPressed: () => setState(() => _month = shift(-1))),
            Expanded(child: Text(monthTitle(first), textAlign: TextAlign.center, style: inter(14.5, weight: 700, color: t.text))),
            IconButton(tooltip: 'Next month', icon: const Icon(Icons.chevron_right), onPressed: _month.compareTo(current) >= 0 ? null : () => setState(() => _month = shift(1))),
          ]),
          GridView.count(
            crossAxisCount: 7,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 4,
            crossAxisSpacing: 4,
            children: [
              for (final w in const ['M', 'T', 'W', 'T', 'F', 'S', 'S']) Center(child: Text(w, style: inter(11.5, color: t.text3))),
              for (var i = 0; i < (first.weekday - 1); i++) const SizedBox(),
              for (var day = 1; day <= count; day++)
                () {
                  final key = '$_month-${day.toString().padLeft(2, '0')}';
                  final (bg, fg) = colours(byDate[key]?['status'] as String?, holidays.containsKey(key));
                  return Container(
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(9), border: Border.all(color: key == isoDay(DateTime.now()) ? t.brand : Colors.transparent)),
                    child: Text('$day', style: inter(12.5, weight: 600, color: fg)),
                  );
                }(),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 6, children: const [
            Pill('Present', tone: PillTone.ok), Pill('Absent', tone: PillTone.bad), Pill('Late', tone: PillTone.warn), Pill('Half day', tone: PillTone.info), Pill('Holiday'),
          ]),
        ]),
      ),
      const SizedBox(height: 12),
      CardBox(
        title: 'Summary',
        child: Column(children: [
          Detail('This month', '${ms['percent'] ?? '—'}% · ${numberOf(ms['present']).toInt() + numberOf(ms['late']).toInt()} / ${numberOf(ms['days']).toInt()} days'),
          Detail('Academic year', '${ys['percent'] ?? '—'}% · ${numberOf(ys['days']).toInt()} days marked'),
          Detail('Absences this month', '${numberOf(ms['absent']).toInt()}'),
          for (final x in rows(d['days']).where((x) => x['remark'] != null)) Detail(date(x['date']), '${x['remark']}'),
        ]),
      ),
    ];
  }
}
