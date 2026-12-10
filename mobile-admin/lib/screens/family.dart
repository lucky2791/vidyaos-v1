import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// Parent services (surveys, scholarships, flashcards, e-books) and the class
/// teacher's "My class", as the web app shows them on a phone.

const _gap = SizedBox(height: 10);

Widget _list(List<Widget> items, String none) => items.isEmpty ? Empty(none) : CardBox(pad: false, child: RowList(items));

class FamilyDeskScreen extends StatefulWidget {
  const FamilyDeskScreen({super.key, required this.api});
  final Api api;
  @override
  State<FamilyDeskScreen> createState() => _FamilyDeskScreenState();
}

class _FamilyDeskScreenState extends State<FamilyDeskScreen> {
  late final _tabs = {
    if (widget.api.can('circulars.write')) 'surveys': 'Surveys',
    if (widget.api.can('fees.write')) 'scholarships': 'Scholarships',
    if (widget.api.can('marks.enter')) 'cards': 'Flashcards',
    if (widget.api.can('library.manage')) 'ebooks': 'E-books',
  };
  late String _tab = _tabs.keys.firstOrNull ?? 'surveys';
  String _classId = '', _viewing = '';
  Api get api => widget.api;

  Future<Json> _load() async {
    switch (_tab) {
      case 'scholarships':
        return {'items': await api.get('/family/scholarships')};
      case 'cards':
        return {'classes': await api.get('/classes'), 'items': _classId.isEmpty ? const [] : await api.get('/family/flashcards', {'classId': _classId})};
      case 'ebooks':
        return {'classes': await api.get('/classes'), 'items': await api.get('/family/ebooks')};
      default:
        return {'items': await api.get('/family/surveys'), 'results': _viewing.isEmpty ? null : await api.get('/family/surveys/$_viewing/results')};
    }
  }

  Future<void> _form(String title, List<F> fields, Future<void> Function(Map<String, Object?>) send, Reload reload) async {
    if (await formSheet(context, title: title, fields: fields, send: send)) await reload();
  }

  Future<void> _remove(String path, String what, Reload reload) async {
    if (await confirmSheet(context, title: 'Remove $what?', body: 'Parents and students will no longer see it.', action: 'Remove', run: () => api.delete(path))) await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab $_classId $_viewing'),
        title: 'Parent services',
        load: _load,
        children: (context, d, reload) => [
          Tabs(items: _tabs, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ...switch (_tab) { 'scholarships' => _scholarships(d, reload), 'cards' => _cards(d, reload), 'ebooks' => _ebooks(d, reload), _ => _surveys(d, reload) },
        ],
      );

  List<Widget> _surveys(Json d, Reload reload) {
    final t = Tk.of(context);
    final res = d['results'] as Json?;
    return [
      FilledButton.icon(
        icon: const Icon(Icons.add, size: 18),
        label: const Text('New survey'),
        onPressed: () => _form(
          'New survey',
          const [
            F('title', 'Title'),
            F('closesOn', 'Closes on', kind: Kind.date),
            F('rating', 'Rating question (1 to 5)', optional: true, hint: 'How happy are you with the school?'),
            F('choice', 'Choice question', optional: true, hint: 'What do you value most?'),
            F('options', 'Choices, separated by commas', optional: true, hint: 'Teaching, Sports, Safety'),
            F('text', 'Open question', optional: true, hint: 'Anything else you would like to tell us?'),
          ],
          (v) => api.post('/family/surveys', {
            'title': v['title'],
            'closesOn': v['closesOn'],
            'questions': [
              if (v['rating'] != null) {'id': 'rating', 'text': v['rating'], 'type': 'rating'},
              if (v['choice'] != null) {'id': 'choice', 'text': v['choice'], 'type': 'choice', 'options': [for (final o in '${v['options'] ?? ''}'.split(',')) if (o.trim().isNotEmpty) o.trim()]},
              if (v['text'] != null) {'id': 'text', 'text': v['text'], 'type': 'text'},
            ],
          }),
          reload,
        ),
      ),
      _gap,
      if (res != null) ...[
        CardBox(
          title: '${res['title']} · ${res['responses']} answers',
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            for (final q in rows(res['questions']))
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${q['text']}', style: inter(14.5, weight: 600, color: t.text)),
                  for (final line in switch (q['type']) {
                    'rating' => ['Average ${q['average'] ?? '—'} of 5'],
                    'choice' => [for (final c in rows(q['counts'])) '${c['option']}: ${c['count']}'],
                    _ => (q['comments'] as List? ?? const []).isEmpty ? ['No comments'] : [for (final c in q['comments'] as List) '“$c”'],
                  })
                    Text(line, style: inter(12.5, color: t.text2, height: 1.5)),
                ]),
              ),
            TextButton(onPressed: () => setState(() => _viewing = ''), child: const Text('Close')),
          ]),
        ),
        _gap,
      ],
      _list([
        for (final s in rows(d['items']))
          ListRow(
            trailing: OutlinedButton(onPressed: () => setState(() => _viewing = '${s['id']}'), child: const Text('Results')),
            child: RowText('${s['title']}', lines: ['closes ${date(s['closesOn'])} · ${s['responses']} answers']),
          ),
      ], 'No surveys yet'),
    ];
  }

  List<Widget> _scholarships(Json d, Reload reload) => [
        const Note('The accounts office applies it to the student\'s fees.', title: 'Approving records the discount only.'),
        _gap,
        _list([
          for (final a in rows(d['items']))
            ListRow(
              trailing: FilledButton(
                onPressed: () => _form(
                  'Decision',
                  const [
                    F('decision', 'Decision', kind: Kind.select, options: {'approved': 'Approve', 'rejected': 'Do not approve'}),
                    F('discount', 'Discount percent (if approved)', kind: Kind.number, optional: true),
                    F('note', 'Note for the parent', kind: Kind.lines, optional: true),
                  ],
                  (v) async {
                    await api.post('/family/scholarships/${a['id']}/decide', {
                      'decision': v['decision'],
                      if (v['decision'] == 'approved' && v['discount'] != null) 'discountPercent': v['discount'],
                      'note': v['note'] ?? '',
                    });
                    if (mounted) say(context, 'Recorded. The parent is told.');
                  },
                  reload,
                ),
                child: const Text('Decide'),
              ),
              child: RowText('${fullName(a)} · ${a['scheme']}', lines: ['${a['reason']}']),
            ),
        ], 'No applications waiting'),
      ];

  List<Widget> _cards(Json d, Reload reload) => [
        Labelled('Class', Pick(value: _classId, options: {'': 'Choose a class', ...classOptions(rows(d['classes']))}, onChanged: (v) => setState(() => _classId = v))),
        if (_classId.isNotEmpty) ...[
          FilledButton.icon(
            icon: const Icon(Icons.add, size: 18),
            label: const Text('Add a card'),
            onPressed: () => _form('New flashcard', const [F('subject', 'Subject'), F('front', 'Question'), F('back', 'Answer')], (v) => api.post('/family/flashcards', {'classId': _classId, ...v}), reload),
          ),
          _gap,
          _list([
            for (final c in rows(d['items']))
              ListRow(
                trailing: IconButton(tooltip: 'Remove card', icon: const Icon(Icons.delete_outline), onPressed: () => _remove('/family/flashcards/${c['id']}', 'this card', reload)),
                child: RowText('${c['front']}', lines: ['${c['subject']} · ${c['back']}']),
              ),
          ], 'No cards for this class'),
        ],
      ];

  List<Widget> _ebooks(Json d, Reload reload) => [
        FilledButton.icon(
          icon: const Icon(Icons.add, size: 18),
          label: const Text('Add an e-book link'),
          onPressed: () => _form(
            'E-book',
            [
              const F('title', 'Title'),
              const F('subject', 'Subject', optional: true),
              const F('url', 'Link (https)'),
              F('classId', 'For', kind: Kind.select, optional: true, options: classOptions(rows(d['classes'])), hint: 'Leave blank for every class.'),
            ],
            (v) => api.post('/family/ebooks', {'subject': '', ...v}),
            reload,
          ),
        ),
        _gap,
        _list([
          for (final b in rows(d['items']))
            ListRow(
              onTap: () => launchUrl(Uri.parse('${b['url']}'), mode: LaunchMode.externalApplication),
              trailing: IconButton(tooltip: 'Remove e-book', icon: const Icon(Icons.delete_outline), onPressed: () => _remove('/family/ebooks/${b['id']}', 'this e-book', reload)),
              child: RowText('${b['title']}', lines: ['${'${b['subject'] ?? ''}'.isEmpty ? 'All subjects' : b['subject']} · ${Uri.tryParse('${b['url']}')?.host ?? ''}']),
            ),
        ], 'No e-books yet'),
      ];
}

// ── My class ─────────────────────────────────────────────────────────────

class MyClassScreen extends StatefulWidget {
  const MyClassScreen({super.key, required this.api});
  final Api api;
  @override
  State<MyClassScreen> createState() => _MyClassScreenState();
}

class _MyClassScreenState extends State<MyClassScreen> {
  String _section = '', _exam = '';
  final _title = TextEditingController(), _body = TextEditingController();
  /// Remark boxes, by exam, section and student.
  final _remarks = <String, TextEditingController>{};
  Api get api => widget.api;

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    for (final c in _remarks.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<Json> _load() async {
    final sections = rows(await api.get('/teacher/sections'));
    final today = await api.get('/teacher/substitutions') as Json;
    final section = _section.isNotEmpty ? _section : '${sections.firstOrNull?['id'] ?? ''}';
    var exams = <Json>[], remarks = <Json>[];
    var exam = '';
    if (section.isNotEmpty) {
      final r = await api.get('/exams');
      exams = rows(r is Map ? r['items'] : r);
      exam = _exam.isNotEmpty ? _exam : '${exams.firstOrNull?['id'] ?? ''}';
      if (exam.isNotEmpty) remarks = rows(await api.get('/teacher/exams/$exam/remarks', {'sectionId': section}));
    }
    return {'sections': sections, 'cover': today['items'], 'section': section, 'exams': exams, 'exam': exam, 'remarks': remarks};
  }

  Future<void> _sendNotice(String section) async {
    final title = _title.text.trim(), body = _body.text.trim();
    if (title.length < 3 || body.length < 3) return say(context, 'Write a title and a message.');
    if (await attempt(context, () => api.post('/teacher/notices', {'sectionId': section, 'title': title, 'body': body}), done: 'Notice sent')) {
      _title.clear();
      _body.clear();
    }
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_section $_exam'),
        title: 'My class',
        sub: 'Notices, report card remarks and today\'s cover',
        load: _load,
        children: (context, d, reload) {
          final sections = rows(d['sections']), cover = rows(d['cover']), exams = rows(d['exams']), remarks = rows(d['remarks']);
          final section = '${d['section']}', exam = '${d['exam']}';
          final label = sections.where((s) => s['id'] == section).firstOrNull?['label'] ?? '';
          TextEditingController box(Json r) => _remarks.putIfAbsent('$exam $section ${r['studentId']}', () => TextEditingController(text: '${r['remark'] ?? ''}'));
          return [
            if (cover.isNotEmpty) ...[
              CardBox(title: 'You are covering today', pad: false, child: RowList([for (final s in cover) ListRow(child: RowText('${s['sectionLabel']}', lines: ['${s['period']}']))])),
              _gap,
            ],
            if (sections.isEmpty)
              const Empty('You are not a class teacher. The office sets the class teacher under Classes & calendar.')
            else ...[
              if (sections.length > 1) Labelled('Section', Pick(value: section, options: {for (final s in sections) '${s['id']}': '${s['label']}'}, onChanged: (v) => setState(() => _section = v))),
              CardBox(
                title: 'Notice to the parents of $label',
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Labelled('Title', Input(_title)),
                  Labelled('Message', Input(_body, lines: 4)),
                  FilledButton(onPressed: () => _sendNotice(section), child: const Text('Send notice')),
                ]),
              ),
              if (exams.isNotEmpty) ...[
                _gap,
                CardBox(
                  title: 'Report card remarks',
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Labelled('Exam', Pick(value: exam, options: {for (final x in exams) '${x['id']}': '${x['name']}'}, onChanged: (v) => setState(() => _exam = v))),
                    for (final r in remarks) Labelled('${r['rollNo'] ?? '—'} · ${fullName(r)}', Input(box(r))),
                    FilledButton(
                      onPressed: remarks.isEmpty
                          ? null
                          : () => attempt(
                                context,
                                () => api.put('/teacher/exams/$exam/remarks', {
                                  'sectionId': section,
                                  'remarks': [for (final r in remarks) {'studentId': r['studentId'], 'remark': box(r).text.trim()}],
                                }),
                                done: 'Remarks saved. They print on the report card.',
                              ),
                      child: const Text('Save remarks'),
                    ),
                  ]),
                ),
              ],
            ],
          ];
        },
      );
}
