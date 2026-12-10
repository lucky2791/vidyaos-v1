import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:printing/printing.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// ID and admit cards: choose the design, place its parts, add photos and print.
/// Positions are fractions of the card, the same numbers the printed PDF uses.

const _gap = SizedBox(height: 12);

const _templates = {'classic': 'Colour top', 'stripe': 'Side stripe', 'portrait': 'Upright', 'plain': 'Black & white'};
const _fields = {
  'student': {'class': 'Class', 'rollNo': 'Roll number', 'admissionNo': 'Admission number', 'dob': 'Date of birth', 'blood': 'Blood group', 'parent': 'Parent name', 'phone': 'Parent phone', 'address': 'Address'},
  'staff': {'designation': 'Post', 'role': 'Role', 'phone': 'Phone', 'email': 'Email'},
};
const _sample = {
  'class': ('Class', 'V - A'), 'rollNo': ('Roll no.', '12'), 'admissionNo': ('Adm. no.', 'ADM-0001'), 'dob': ('DOB', '14 Aug 2015'), 'blood': ('Blood', 'B+'),
  'parent': ('Parent', 'Rakesh Sharma'), 'phone': ('Phone', '98XXXXXX10'), 'designation': ('Post', 'TGT Mathematics'), 'role': ('Role', 'Teacher'), 'email': ('Email', 'priya@school.in'),
};

const _idCard = Size(264.64, 188.97), _admitCard = Size(523.28, 340);
const _idSpots = {
  'logo': Offset(0.03, 0.026), 'school': Offset(0.128, 0.037), 'photo': Offset(0.038, 0.217), 'name': Offset(0.287, 0.217),
  'facts': Offset(0.287, 0.307), 'qr': Offset(0.038, 0.788), 'address': Offset(0.189, 0.857), 'sign': Offset(0.66, 0.931),
};
const _admitSpots = {'logo': Offset(0, 0), 'title': Offset(0.085, 0.006), 'student': Offset(0, 0.159), 'photo': Offset(0.893, 0.147)};

const _ink = Color(0xFF111827), _muted = Color(0xFF6B7280), _edge = Color(0xFFE5E7EB);

Color _hex(String v) => Color(0xFF000000 | (int.tryParse(v.replaceFirst('#', ''), radix: 16) ?? 0x2D5BFF));

class _Part {
  const _Part(this.id, this.label, this.w, this.h, this.child);
  final String id, label;
  final double w, h;
  final Widget Function(double scale) child;
}

/// A drag that starts at once, so moving a part does not scroll the page.
class _Grab extends PanGestureRecognizer {
  @override
  void addAllowedPointer(PointerDownEvent event) {
    super.addAllowedPointer(event);
    resolve(GestureDisposition.accepted);
  }
}

/// A live picture of the card on which each part can be dragged.
class _CardCanvas extends StatelessWidget {
  const _CardCanvas({required this.card, required this.parts, required this.spots, required this.backdrop, required this.movable, required this.onMove, this.maxY});
  final Size card;
  final List<_Part> parts;
  final Map<String, Offset> spots;
  final List<Widget> Function(double scale) backdrop;
  final bool movable;
  /// Parts may not go below this many points from the top.
  final double? maxY;
  final void Function(String id, Offset spot) onMove;

  @override
  Widget build(BuildContext context) {
    Rect rect(_Part p) => Offset(spots[p.id]!.dx * card.width, spots[p.id]!.dy * card.height) & Size(p.w, p.h);
    // Parts that sit on top of each other print on top of each other, so say so.
    final clash = <String>{};
    for (var i = 0; i < parts.length; i++) {
      for (var j = i + 1; j < parts.length; j++) {
        final a = rect(parts[i]), b = rect(parts[j]);
        if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) clash.addAll([parts[i].id, parts[j].id]);
      }
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      LayoutBuilder(builder: (context, box) {
        final s = math.min(box.maxWidth / card.width, 2.0);
        return Center(
          child: Container(
            width: card.width * s,
            height: card.height * s,
            color: Colors.white,
            child: Stack(clipBehavior: Clip.hardEdge, children: [
              ...backdrop(s),
              for (final p in parts)
                Positioned(
                  left: spots[p.id]!.dx * card.width * s,
                  top: spots[p.id]!.dy * card.height * s,
                  width: p.w * s,
                  height: p.h * s,
                  child: RawGestureDetector(
                    behavior: HitTestBehavior.opaque,
                    gestures: {
                      if (movable)
                        _Grab: GestureRecognizerFactoryWithHandlers<_Grab>(
                          _Grab.new,
                          (g) => g.onUpdate = (d) {
                            final x = (spots[p.id]!.dx + d.delta.dx / (card.width * s)).clamp(0.0, math.max(0.0, (card.width - p.w) / card.width)).toDouble();
                            final y = (spots[p.id]!.dy + d.delta.dy / (card.height * s)).clamp(0.0, math.max(0.0, ((maxY ?? card.height) - p.h) / card.height)).toDouble();
                            onMove(p.id, Offset(x, y));
                          },
                        ),
                    },
                    child: Semantics(
                      label: movable ? '${p.label}. Drag to move.' : p.label,
                      child: DecoratedBox(
                        position: DecorationPosition.foreground,
                        decoration: BoxDecoration(border: clash.contains(p.id) ? Border.all(color: const Color(0xFFD9480F)) : movable ? Border.all(color: const Color(0x332D5BFF)) : null),
                        child: ClipRect(child: p.child(s)),
                      ),
                    ),
                  ),
                ),
            ]),
          ),
        );
      }),
      if (clash.isNotEmpty) const Note('Some parts overlap and will print on top of each other. Move them apart.', warn: true),
    ]);
  }
}

Widget _words(String text, double size, {Color color = _ink, bool bold = false, TextAlign? align}) =>
    Text(text, maxLines: 1, overflow: TextOverflow.clip, softWrap: false, textAlign: align, textScaler: TextScaler.noScaling, style: inter(size, color: color, weight: bold ? 700 : 400, height: 1.2));

Widget _photoBox(double s) => Container(color: const Color(0xFFF3F4F6), alignment: Alignment.center, child: _words('Photo', 8 * s, color: _muted));

Widget _logoDot(double s, String school, Color colour) => Container(
      decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white, border: Border.all(color: _edge)),
      alignment: Alignment.center,
      child: _words(school.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).take(2).map((w) => w[0]).join().toUpperCase(), 7 * s, color: colour, bold: true),
    );

/// Saved positions, or where the printed card would have each part.
Map<String, Offset> _spotsOf(Object? layout, Map<String, Offset> defaults) => {
      for (final e in defaults.entries)
        e.key: layout is Map && layout[e.key] is Map ? Offset((layout[e.key]['x'] as num).toDouble(), (layout[e.key]['y'] as num).toDouble()) : e.value,
    };

Json _layoutWith(Map<String, Offset> spots, String id, Offset spot) =>
    {for (final e in {...spots, id: spot}.entries) e.key: {'x': (e.value.dx * 1000).round() / 1000, 'y': (e.value.dy * 1000).round() / 1000}};

class CardsScreen extends StatefulWidget {
  const CardsScreen({super.key, required this.api});
  final Api api;
  @override
  State<CardsScreen> createState() => _CardsScreenState();
}

class _CardsScreenState extends State<CardsScreen> {
  String? _tab;
  /// The design on screen, saved or not.
  Json? _design;
  bool _dirty = false;
  String _section = '';
  final _text = <String, TextEditingController>{};
  Api get api => widget.api;

  Map<String, String> get _tabs => {
        if (api.can('students.write') || api.can('settings.write')) 'student': 'Student ID',
        if (api.can('users.write') || api.can('settings.write')) 'staff': 'Staff ID',
        if (api.can('exams.manage') || api.can('settings.write')) 'admit': 'Admit card',
      };

  @override
  void dispose() {
    _forget();
    super.dispose();
  }

  void _forget() {
    _design = null;
    _dirty = false;
    for (final c in _text.values) {
      c.dispose();
    }
    _text.clear();
  }

  void _set(String key, Object? value) => setState(() {
        _design![key] = value;
        _dirty = true;
      });

  String get _school => '${(api.me?['school'] as Map?)?['name'] ?? 'Your school'}';
  String get _schoolColour => '${(api.me?['settings'] as Map?)?['branding.primary_color'] ?? '#2D5BFF'}';

  Future<Json> _load(String tab) async {
    final canPhotos = (tab == 'student' && api.can('students.write')) || (tab == 'staff' && api.can('users.write'));
    return {
      'designs': await api.get('/cards/designs'),
      'classes': tab == 'student' && canPhotos ? await loadClasses(api) : const <Json>[],
      'people': !canPhotos
          ? null
          : tab == 'staff'
              ? rows(await api.get('/cards/people/staff'))
              : _section.isEmpty
                  ? null
                  : rows(await api.get('/cards/people/student', {'sectionId': _section})),
    };
  }

  @override
  Widget build(BuildContext context) {
    final tabs = _tabs;
    final tab = _tab ?? (tabs.isEmpty ? 'student' : tabs.keys.first);
    return LoadPage<Json>(
      key: ValueKey('$tab$_section'),
      title: 'ID & admit cards',
      sub: 'Choose how your school\'s cards look, add photos and print',
      load: () => _load(tab),
      children: (context, d, reload) {
        final design = _design ??= Json.from((d['designs'] as Json)[tab] as Map);
        return [
          Tabs(
            items: tabs,
            value: tab,
            onChanged: (v) => setState(() {
              _tab = v;
              _forget();
            }),
          ),
          CardBox(title: 'Design', child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (tab == 'admit') ..._admit(design) else ..._identity(tab, design),
            _gap,
            ..._buttons(tab, design, reload),
          ])),
          const SizedBox(height: 10),
          if (tab == 'admit')
            const Note('To print admit cards, open the exam in Exams & marks, set the date sheet, then choose Admit cards. Photos are the ones added on the Student ID tab.')
          else if ((tab == 'student' && api.can('students.write')) || (tab == 'staff' && api.can('users.write')))
            _photos(tab, d, reload),
        ];
      },
    );
  }

  List<Widget> _buttons(String tab, Json design, Reload reload) => [
        if (api.can('settings.write')) ...[
          Row(children: [
            Expanded(
              child: OutlinedButton.icon(
                icon: const Icon(Icons.visibility_outlined, size: 18),
                label: const Text('Preview'),
                onPressed: () => attempt(context, () async => Printing.sharePdf(bytes: await api.postBytes('/cards/preview/$tab', design), filename: '$tab-card-sample.pdf')),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilledButton(
                onPressed: !_dirty
                    ? null
                    : () async {
                        if (await attempt(context, () => api.put('/cards/designs/$tab', design), done: 'Design saved')) {
                          setState(_forget);
                          await reload();
                        }
                      },
                child: const Text('Save design'),
              ),
            ),
          ]),
          if (_dirty) Text('You have unsaved changes.', style: inter(12.5, color: Tk.of(context).text2)),
        ] else
          const Note('Only the school admin can change the design.'),
      ];

  Widget _tick(String label, bool value, void Function(bool) onChanged) => FilterChip(label: Text(label), selected: value, onSelected: onChanged);

  Widget _colour(Json design) {
    final value = '${design['color'] ?? ''}';
    return Labelled(
      'Colour',
      Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
        ChoiceChip(label: const Text('School colour'), selected: value.isEmpty, onSelected: (_) => _set('color', '')),
        for (final c in const ['#2D5BFF', '#4F46E5', '#7048E8', '#C2255C', '#C92A2A', '#D9480F', '#2F9E44', '#0C8599', '#343A40'])
          InkWell(
            customBorder: const CircleBorder(),
            onTap: () => _set('color', c),
            child: Container(width: 32, height: 32, decoration: BoxDecoration(color: _hex(c), shape: BoxShape.circle, border: Border.all(width: 3, color: value.toUpperCase() == c ? Tk.of(context).text : Colors.transparent))),
          ),
      ]),
    );
  }

  Widget _heading(String text) => Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(text, style: inter(13, weight: 600, color: Tk.of(context).text)));

  TextEditingController _box(String key, String initial) => _text.putIfAbsent(key, () => TextEditingController(text: initial));

  Widget _reset(Json design) => design['layout'] == null
      ? const SizedBox.shrink()
      : Align(alignment: Alignment.centerRight, child: TextButton(onPressed: () => _set('layout', null), child: const Text('Reset positions')));

  // ── Student and staff ID ──

  List<Widget> _identity(String kind, Json design) {
    final shown = [for (final f in _fields[kind]!.keys) if (f != 'address' && (design['fields'] as List).contains(f)) f];
    final template = '${design['template']}';
    final colour = _hex('${design['color'] ?? ''}'.isEmpty ? _schoolColour : '${design['color']}');
    final upright = template == 'portrait' && design['layout'] == null;
    final movable = !upright && api.can('settings.write');
    final spots = _spotsOf(design['layout'], _idSpots);
    final band = template != 'plain' && template != 'stripe';
    Color onBand(String id) => band && spots[id]!.dy * _idCard.height < 26 ? Colors.white : _ink;
    final sign = '${design['signLabel'] ?? ''}';
    final parts = [
      if (design['logo'] == true) _Part('logo', 'School logo', 22, 22, (s) => _logoDot(s, _school, colour)),
      _Part('school', 'School name', 190, 22, (s) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [_words(_school, 10 * s, color: onBand('school'), bold: true), _words(kind == 'staff' ? 'Staff identity card' : 'Identity card', 6.5 * s, color: onBand('school'))])),
      if (design['photo'] == true) _Part('photo', 'Photo', 56, 70, _photoBox),
      _Part('name', 'Name', 170, 14, (s) => _words(kind == 'staff' ? 'Priya Verma' : 'Aarav Sharma', 11 * s, bold: true)),
      _Part('facts', 'Details', 170, math.max(11, shown.length * 11).toDouble(), (s) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            for (final f in shown)
              SizedBox(height: 11 * s, child: Row(children: [SizedBox(width: 42 * s, child: _words(_sample[f]!.$1, 7 * s, color: _muted)), Expanded(child: _words(_sample[f]!.$2, 8 * s))])),
          ])),
      if (design['qr'] == true) _Part('qr', 'QR code', 32, 32, (s) => FittedBox(child: const Icon(Icons.qr_code_2, color: _ink))),
      if (kind == 'student' && (design['fields'] as List).contains('address')) _Part('address', 'Address', 150, 10, (s) => _words('12, Station Road', 7 * s, color: _muted)),
      if (sign.isNotEmpty) _Part('sign', 'Signature line', 80, 10, (s) => _words(sign, 7 * s, color: _muted, align: TextAlign.right)),
    ];
    return [
      Text(upright ? 'The upright layout has fixed places. Choose another layout to move parts.' : movable ? 'Preview. Drag a part to place it where you want. Press Save design to keep it.' : 'Preview. Only the school admin can move parts.',
          style: inter(12.5, color: Tk.of(context).text2, height: 1.4)),
      _reset(design),
      _CardCanvas(
        card: _idCard,
        parts: parts,
        spots: spots,
        movable: movable,
        onMove: (id, spot) => _set('layout', _layoutWith(spots, id, spot)),
        backdrop: (s) => [
          if (band) Positioned(left: 0, top: 0, right: 0, height: 32 * s, child: ColoredBox(color: colour)),
          if (template == 'stripe') Positioned(left: 0, top: 8 * s, bottom: 8 * s, width: 7 * s, child: ColoredBox(color: colour)),
          Positioned.fill(child: DecoratedBox(decoration: BoxDecoration(borderRadius: BorderRadius.circular(8 * s), border: Border.all(color: template == 'plain' ? const Color(0xFF374151) : colour)))),
          if (template == 'plain') Positioned(left: 8 * s, right: 8 * s, top: 32 * s, height: 1, child: const ColoredBox(color: Color(0xFF374151))),
        ],
      ),
      _gap,
      _heading('Layout'),
      Wrap(spacing: 8, children: [for (final e in _templates.entries) ChoiceChip(label: Text(e.value), selected: template == e.key, onSelected: (_) => _set('template', e.key))]),
      _gap,
      _colour(design),
      _heading('Show on the card'),
      Wrap(spacing: 8, children: [
        _tick('Photo', design['photo'] == true, (v) => _set('photo', v)),
        _tick('School logo', design['logo'] == true, (v) => _set('logo', v)),
        _tick('QR code', design['qr'] == true, (v) => _set('qr', v)),
        for (final f in _fields[kind]!.entries)
          _tick(f.value, (design['fields'] as List).contains(f.key), (on) => _set('fields', [for (final k in _fields[kind]!.keys) if (k == f.key ? on : (design['fields'] as List).contains(k)) k])),
      ]),
      _gap,
      Labelled('Name above the signature', TextField(controller: _box('sign', sign), maxLength: 30, style: inter(16, color: Tk.of(context).text), onChanged: (v) => _set('signLabel', v)), hint: 'Leave empty for no signature line.'),
    ];
  }

  // ── Admit card ──

  List<Widget> _admit(Json design) {
    final colour = _hex('${design['color'] ?? ''}'.isEmpty ? _schoolColour : '${design['color']}');
    final spots = _spotsOf(design['layout'], _admitSpots);
    final photo = design['photo'] == true;
    final zone = photo ? 124.0 : 92.0;
    final parts = [
      if (design['logo'] == true) _Part('logo', 'School logo', 40, 40, (s) => _logoDot(s, _school, colour)),
      _Part('title', 'School name and heading', _admitCard.width - 88, 36, (s) => Column(children: [_words(_school, 14 * s, color: colour, bold: true), _words('${design['title']} · Half Yearly Examination', 10 * s)])),
      _Part('student', 'Student name and class', photo ? _admitCard.width - 70 : _admitCard.width, 36,
          (s) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [_words('Aarav Sharma', 12 * s, bold: true), _words('Class V - A   Roll 12   Adm. no. ADM-0001', 9.5 * s)])),
      if (photo) _Part('photo', 'Photo', 56, 68, _photoBox),
    ];
    final t = Tk.of(context);
    return [
      Text('Preview of the top of the card. Drag a part to place it above the grey area. The subject table and signatures below stay where they are.', style: inter(12.5, color: t.text2, height: 1.4)),
      _reset(design),
      _CardCanvas(
        card: _admitCard,
        parts: parts,
        spots: spots,
        maxY: zone,
        movable: api.can('settings.write'),
        onMove: (id, spot) => _set('layout', _layoutWith(spots, id, spot)),
        backdrop: (s) => [
          Positioned(left: 0, right: 0, top: 44 * s, height: 1, child: ColoredBox(color: colour)),
          Positioned(left: 0, right: 0, top: (zone + 2) * s, bottom: 0, child: const ColoredBox(color: Color(0xFFF3F4F6))),
        ],
      ),
      _gap,
      Labelled('Heading', TextField(controller: _box('title', '${design['title']}'), maxLength: 30, style: inter(16, color: t.text), onChanged: (v) => _set('title', v))),
      _heading('Cards on one A4 page'),
      Wrap(spacing: 8, children: [for (final n in [1, 2]) ChoiceChip(label: Text('$n'), selected: design['perPage'] == n, onSelected: (_) => _set('perPage', n))]),
      _gap,
      _colour(design),
      Wrap(spacing: 8, children: [
        _tick('Photo', photo, (v) => _set('photo', v)),
        _tick('School logo', design['logo'] == true, (v) => _set('logo', v)),
        _tick('Column for the invigilator\'s sign', design['invigilator'] == true, (v) => _set('invigilator', v)),
      ]),
      _gap,
      Labelled(
        'Instructions for students',
        TextField(
          controller: _box('notes', (design['instructions'] as List).join('\n')),
          minLines: 4,
          maxLines: 8,
          style: inter(16, color: t.text),
          onChanged: (v) => _set('instructions', v.split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty).take(6).map((l) => l.length > 110 ? l.substring(0, 110) : l).toList()),
        ),
        hint: 'One per line, up to 6 lines.',
      ),
      Labelled(
        'Signatures at the bottom',
        TextField(
          controller: _box('signs', (design['signLabels'] as List).join(', ')),
          style: inter(16, color: t.text),
          onChanged: (v) => _set('signLabels', v.split(',').map((l) => l.trim()).where((l) => l.isNotEmpty).take(3).map((l) => l.length > 30 ? l.substring(0, 30) : l).toList()),
        ),
        hint: 'Up to 3, separated by commas.',
      ),
    ];
  }

  // ── Photos and printing ──

  Future<String> _dataUrl(XFile file) async {
    final bytes = await file.readAsBytes();
    if (bytes.length > 150 * 1024) throw ApiException(0, 'This photo is too large. Choose a smaller one.');
    final png = bytes.length > 4 && bytes[0] == 0x89 && bytes[1] == 0x50;
    return 'data:image/${png ? 'png' : 'jpeg'};base64,${base64Encode(bytes)}';
  }

  Future<void> _one(String kind, Json person, ImageSource source, Reload reload) async {
    final file = await ImagePicker().pickImage(source: source, maxWidth: 360, maxHeight: 450, imageQuality: 80);
    if (file == null || !mounted) return;
    await attempt(context, () async => api.put('/cards/photo/$kind/${person['id']}', {'dataUrl': await _dataUrl(file)}), done: 'Photo of ${person['name']} saved');
    await reload();
  }

  /// Many files named by admission number or roll number, shown for checking before they are saved.
  Future<void> _many(List<Json> people, Reload reload) async {
    final files = await ImagePicker().pickMultiImage(maxWidth: 360, maxHeight: 450, imageQuality: 80);
    if (files.isEmpty || !mounted) return;
    String plain(String v) => v.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]'), '');
    final matched = <(XFile, Json)>[];
    final missed = <String>[];
    for (final f in files) {
      final name = plain(f.name.replaceFirst(RegExp(r'^scaled_'), '').replaceFirst(RegExp(r'\.[^.]*$'), ''));
      final found = people.where((p) => plain('${p['sub']}') == name).followedBy(people.where((p) => p['rollNo'] != null && plain('${p['rollNo']}') == name));
      found.isEmpty ? missed.add(f.name) : matched.add((f, found.first));
    }
    if (matched.isEmpty) return say(context, 'No file name matched a roll number or admission number. Add photos one by one.');
    final failed = [...missed];
    var saved = 0;
    final ok = await confirmSheet(
      context,
      title: 'Save ${matched.length} photos?',
      body: [for (final (f, p) in matched) '${f.name.replaceFirst(RegExp(r'^scaled_'), '')} → ${p['name']}', if (missed.isNotEmpty) '\nNot matched: ${missed.join(', ')}'].join('\n'),
      action: 'Save',
      danger: false,
      run: () async {
        for (final (f, p) in matched) {
          try {
            await api.put('/cards/photo/student/${p['id']}', {'dataUrl': await _dataUrl(f)});
            saved++;
          } on ApiException {
            failed.add(f.name);
          }
        }
      },
    );
    if (!ok || !mounted) return;
    say(context, '$saved photos saved${failed.isEmpty ? '' : '. Not saved: ${failed.join(', ')}'}');
    await reload();
  }

  Widget _photos(String kind, Json d, Reload reload) {
    final t = Tk.of(context);
    final people = d['people'] as List<Json>?;
    final done = people?.where((p) => p['hasPhoto'] == true).length ?? 0;
    return CardBox(
      title: 'Photos and printing',
      pad: false,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (kind == 'student')
              Pick(
                value: _section,
                options: {'': 'Choose a section…', ...sectionOptions(d['classes'] as List<Json>)},
                onChanged: (v) => setState(() => _section = v),
              ),
            const SizedBox(height: 8),
            FilledButton.icon(
              icon: const Icon(Icons.print_outlined, size: 18),
              label: Text(kind == 'staff' ? 'Print staff ID cards' : 'Print ID cards'),
              onPressed: people == null || people.isEmpty
                  ? null
                  : () => openPdf(context, api, kind == 'staff' ? '/cards/staff.pdf' : '/students/id-cards.pdf?sectionId=$_section', '$kind-id-cards.pdf'),
            ),
            if (people != null) Text('$done of ${people.length} have a photo', style: inter(12.5, color: t.text2)),
            if (kind == 'student' && people != null && people.isNotEmpty) ...[
              const SizedBox(height: 8),
              OutlinedButton.icon(icon: const Icon(Icons.photo_library_outlined, size: 18), label: const Text('Add many photos'), onPressed: () => _many(people, reload)),
              Text('Name each file by roll number (12.jpg) or admission number.', style: inter(11.5, color: t.text3)),
            ],
          ]),
        ),
        if (people != null && people.isEmpty) Empty(kind == 'staff' ? 'No staff yet' : 'No students in this section'),
        if (people != null && people.isNotEmpty)
          RowList([
            for (final p in people)
              ListRow(
                leading: p['hasPhoto'] == true ? _Thumb(key: ValueKey('${p['id']}-${identityHashCode(people)}'), api: api, path: '/cards/photo/$kind/${p['id']}') : _Thumb.empty(),
                trailing: PopupMenuButton<String>(
                  icon: const Icon(Icons.photo_camera_outlined),
                  tooltip: 'Photo of ${p['name']}',
                  onSelected: (v) async {
                    if (v != 'remove') return _one(kind, p, v == 'camera' ? ImageSource.camera : ImageSource.gallery, reload);
                    await attempt(context, () => api.delete('/cards/photo/$kind/${p['id']}'), done: 'Photo removed');
                    await reload();
                  },
                  itemBuilder: (_) => [
                    const PopupMenuItem(value: 'camera', child: Text('Take a photo')),
                    PopupMenuItem(value: 'gallery', child: Text(p['hasPhoto'] == true ? 'Change from gallery' : 'Add from gallery')),
                    if (p['hasPhoto'] == true) const PopupMenuItem(value: 'remove', child: Text('Remove photo')),
                  ],
                ),
                child: RowText('${p['name']}', lines: ['${p['rollNo'] != null ? 'Roll ${p['rollNo']} · ' : ''}${p['sub']}']),
              ),
          ]),
      ]),
    );
  }
}

class _Thumb extends StatefulWidget {
  const _Thumb({super.key, required Api this.api, required String this.path});
  const _Thumb.empty()
      : api = null,
        path = null;
  final Api? api;
  final String? path;
  @override
  State<_Thumb> createState() => _ThumbState();
}

class _ThumbState extends State<_Thumb> {
  late final Future<dynamic>? _photo = widget.api?.get(widget.path!);

  @override
  Widget build(BuildContext context) {
    final box = Container(width: 36, height: 45, decoration: BoxDecoration(borderRadius: BorderRadius.circular(4), border: Border.all(color: const Color(0xFFCBD5E1))));
    return FutureBuilder<dynamic>(
      future: _photo,
      builder: (context, s) {
        final photo = '${(s.data as Map?)?['photo'] ?? ''}';
        if (!photo.contains(',')) return box;
        return ClipRRect(borderRadius: BorderRadius.circular(4), child: Image.memory(base64Decode(photo.split(',').last), width: 36, height: 45, fit: BoxFit.cover));
      },
    );
  }
}
