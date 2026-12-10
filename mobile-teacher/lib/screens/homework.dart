import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// The web app's homework screen on a phone: the list with filters, giving and
/// changing homework, with photo attachments.

const _size = 20;
const _maxFiles = 3;
const _other = '__other';

class HomeworkScreen extends StatefulWidget {
  const HomeworkScreen({super.key, required this.api});
  final Api api;
  @override
  State<HomeworkScreen> createState() => _HomeworkScreenState();
}

class _HomeworkScreenState extends State<HomeworkScreen> {
  String _section = '', _subject = '';
  bool _mine = false;
  int _page = 1;

  Api get api => widget.api;

  void _set(VoidCallback change) => setState(() {
        _page = 1;
        change();
      });

  Future<void> _form(List<Json> sections, List<Json> subjects, Json? h, Reload reload) async {
    var section = '${h?['sectionId'] ?? (_section.isNotEmpty ? _section : sections.firstOrNull?['id'] ?? '')}';
    final names = {for (final s in subjects) '${s['name']}'};
    var subject = '${h?['subject'] ?? ''}';
    var typing = names.isEmpty || (subject.isNotEmpty && !names.contains(subject));
    final other = TextEditingController(text: typing ? subject : '');
    final title = TextEditingController(text: '${h?['title'] ?? ''}');
    final details = TextEditingController(text: '${h?['details'] ?? ''}');
    var due = '${h?['dueDate'] ?? ''}';
    final kept = [...rows(h?['files'])];
    final removed = <String>[];
    final picked = <({String name, String dataUrl})>[];
    String? problem;
    String? note;
    var failed = 0;

    final ok = await showSheet(
      context,
      title: h == null ? 'Give homework' : 'Change homework',
      action: h == null ? 'Send' : 'Save',
      body: (context, refresh) {
        Future<void> pick(ImageSource source) async {
          try {
            final x = await ImagePicker().pickImage(source: source, maxWidth: 1600, maxHeight: 1600, imageQuality: 82);
            if (x == null) return;
            final data = await x.readAsBytes();
            if (data.length > 2 * 1024 * 1024) return refresh(() => problem = 'That photo is over 2 MB. Pick a smaller one.');
            final png = data.length > 3 && data[1] == 0x50 && data[2] == 0x4E;
            var name = x.name.isEmpty ? 'photo.jpg' : x.name;
            if (!name.contains('.')) name += png ? '.png' : '.jpg';
            refresh(() {
              problem = null;
              picked.add((name: name, dataUrl: 'data:${png ? 'image/png' : 'image/jpeg'};base64,${base64Encode(data)}'));
            });
          } catch (_) {
            refresh(() => problem = 'Could not open the photo. Check the camera or gallery permission.');
          }
        }

        return [
          if (sections.isEmpty) const Note('No section is assigned to you. Ask the school admin to add you to the timetable.'),
          if (h == null) Labelled('Class', Pick(value: section, options: {for (final s in sections) '${s['id']}': '${s['label']}'}, onChanged: (v) => refresh(() => section = v))),
          Labelled(
            'Subject',
            Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (names.isNotEmpty)
                Pick(
                  value: typing ? _other : subject,
                  options: {'': 'Choose a subject…', for (final n in names) n: n, _other: 'Other (type it)'},
                  onChanged: (v) => refresh(() {
                    typing = v == _other;
                    subject = typing ? '' : v;
                  }),
                ),
              if (typing) ...[const SizedBox(height: 8), Input(other, hint: 'e.g. Mathematics')],
            ]),
          ),
          Labelled('Title', Input(title, hint: 'e.g. Exercise 7.2, questions 1 to 10')),
          Labelled('Details (optional)', Input(details, lines: 4)),
          Labelled('Due date', DateBox(value: due, onChanged: (v) => refresh(() => due = v))),
          Labelled(
            'Attachments (optional)',
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Wrap(spacing: 8, runSpacing: 6, children: [
                for (final f in kept)
                  InputChip(
                    label: Text('${f['name']}', overflow: TextOverflow.ellipsis),
                    onDeleted: () => refresh(() {
                      kept.remove(f);
                      removed.add('${f['id']}');
                    }),
                  ),
                for (final f in picked) InputChip(avatar: const Icon(Icons.image_outlined, size: 16), label: Text(f.name, overflow: TextOverflow.ellipsis), onDeleted: () => refresh(() => picked.remove(f))),
              ]),
              if (kept.length + picked.length < _maxFiles)
                Wrap(spacing: 8, children: [
                  OutlinedButton.icon(icon: const Icon(Icons.photo_camera_outlined, size: 18), label: const Text('Camera'), onPressed: () => pick(ImageSource.camera)),
                  OutlinedButton.icon(icon: const Icon(Icons.photo_library_outlined, size: 18), label: const Text('Gallery'), onPressed: () => pick(ImageSource.gallery)),
                ]),
              if (problem != null) Note(problem!, tone: Tone.bad),
            ]),
            hint: 'Up to $_maxFiles files, 2 MB each.',
          ),
        ];
      },
      save: () async {
        final name = typing ? other.text.trim() : subject;
        if (name.isEmpty || title.text.trim().length < 3 || due.isEmpty || section.isEmpty) throw ApiException(0, 'Please give the class, subject, title and due date.');
        final body = {'subject': name, 'title': title.text.trim(), 'details': details.text.trim(), 'dueDate': due};
        final saved = (h == null ? await api.post('/homework', {...body, 'sectionId': section}) : await api.put('/homework/${h['id']}', body)) as Json;
        note = saved['note'] as String?;
        // The homework is saved; a file that fails can be added again with the pencil.
        for (final gone in removed) {
          try {
            await api.delete('/homework/${saved['id']}/files/$gone');
          } on ApiException {
            failed++;
          }
        }
        for (final f in picked) {
          try {
            await api.post('/homework/${saved['id']}/files', {'name': f.name, 'dataUrl': f.dataUrl});
          } on ApiException {
            failed++;
          }
        }
        return true;
      },
    );
    if (!ok || !mounted) return;
    say(context, failed > 0 ? '$failed file(s) could not be saved. Open the homework with the pencil to try again.' : '${h == null ? 'Homework sent' : 'Homework changed'} — parents are being notified${note == null ? '' : '. $note'}');
    await reload();
  }

  Future<void> _open(Json f) async {
    final path = '/homework/files/${f['id']}';
    if (f['mime'] == 'application/pdf') return openPdf(context, api, path, '${f['name']}');
    await attempt(context, () async {
      final bytes = await api.bytes(path);
      if (mounted) await showDialog<void>(context: context, builder: (_) => Dialog(child: InteractiveViewer(child: Image.memory(bytes))));
    });
  }

  @override
  Widget build(BuildContext context) => LoadPage<(Json, List<Json>, List<Json>)>(
        key: ValueKey((_section, _subject, _mine, _page)),
        title: 'Homework',
        load: () async => (
          await api.get('/homework', {if (_section.isNotEmpty) 'sectionId': _section, if (_subject.isNotEmpty) 'subject': _subject, if (_mine) 'mine': 'true', 'page': '$_page', 'pageSize': '$_size'}) as Json,
          api.can('homework.write') ? rows(await api.get('/homework/sections')) : <Json>[],
          rows(await api.get('/subjects')),
        ),
        children: (context, data, reload) {
          final (d, sections, subjects) = data;
          final t = Tk.of(context);
          final writer = api.can('homework.write');
          final items = rows(d['items']);
          final today = isoDay(DateTime.now());
          final me = (api.me?['user'] as Map?)?['id'];
          return [
            Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text('${d['total']} given', style: inter(12.5, color: t.text2))),
            if (writer) ...[
              FilledButton.icon(icon: const Icon(Icons.edit_note, size: 20), label: const Text('Give homework'), onPressed: () => _form(sections, subjects, null, reload)),
              const SizedBox(height: 10),
            ],
            if (sections.length > 1) ...[
              Pick(value: _section, options: {'': 'All my sections', for (final s in sections) '${s['id']}': '${s['label']}'}, onChanged: (v) => _set(() => _section = v)),
              const SizedBox(height: 8),
            ],
            if (subjects.isNotEmpty) ...[
              Pick(value: _subject, options: {'': 'All subjects', for (final s in subjects) '${s['name']}': '${s['name']}'}, onChanged: (v) => _set(() => _subject = v)),
              const SizedBox(height: 8),
            ],
            if (writer) Chips(options: const {'all': 'Everyone’s', 'mine': 'Only mine'}, value: _mine ? 'mine' : 'all', onPick: (v) => _set(() => _mine = v == 'mine')),
            const SizedBox(height: 8),
            if (items.isEmpty)
              const Empty('No homework yet. Homework given by teachers appears here.')
            else
              CardBox(
                pad: false,
                child: RowList([
                  for (final h in items)
                    ListRow(
                      top: true,
                      leading: const IconBox(Icons.edit_note),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        RowText('${h['title']}', lines: [if ('${h['details'] ?? ''}'.isNotEmpty) '${h['details']}']),
                        const SizedBox(height: 6),
                        Wrap(spacing: 6, runSpacing: 6, children: [
                          Pill('${h['subject']}'),
                          Pill('${h['sectionLabel']}'),
                          Pill(
                            h['dueDate'] == today ? 'Due today' : 'Due ${date(h['dueDate'])}',
                            tone: '${h['dueDate']}'.compareTo(today) < 0 ? PillTone.plain : h['dueDate'] == today ? PillTone.warn : PillTone.info,
                          ),
                          if (h['editedAt'] != null) const Pill('Edited'),
                        ]),
                        if (h['author'] != null) Text('${h['author']}', style: inter(11.5, color: t.text3)),
                        for (final f in rows(h['files']))
                          TextButton.icon(icon: Icon(f['mime'] == 'application/pdf' ? Icons.picture_as_pdf_outlined : Icons.image_outlined, size: 16), label: Text('${f['name']}', overflow: TextOverflow.ellipsis), onPressed: () => _open(f)),
                        if (writer && (api.can('timetable.manage') || h['createdBy'] == me))
                          Row(children: [
                            IconButton(tooltip: 'Edit', icon: Icon(Icons.edit_outlined, size: 20, color: t.text2), onPressed: () => _form(sections, subjects, h, reload)),
                            IconButton(
                              tooltip: 'Remove',
                              icon: Icon(Icons.delete_outline, size: 20, color: t.text2),
                              onPressed: () async {
                                if (await confirmSheet(context, title: 'Remove homework?', body: '“${h['title']}” will disappear for ${h['sectionLabel']}.', action: 'Remove', run: () => api.delete('/homework/${h['id']}'))) await reload();
                              },
                            ),
                          ]),
                      ]),
                    ),
                ]),
              ),
            Pager(page: _page, pageSize: _size, total: numberOf(d['total']).toInt(), onPage: (p) => setState(() => _page = p)),
          ];
        },
      );
}
