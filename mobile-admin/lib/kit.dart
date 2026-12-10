import 'dart:async';

import 'package:flutter/material.dart';

import 'api.dart';
import 'theme.dart';
import 'ui.dart';

/// Parts shared by the module screens: the web app's bottom sheet, form fields,
/// chips, pager and coloured pills.

String fullName(Json p) => '${p['firstName'] ?? ''} ${p['lastName'] ?? ''}'.trim();

/// Rupees typed by a person, as paise. Null when it is not a number.
int? paiseOf(String s) {
  final n = num.tryParse(s.replaceAll(',', '').replaceAll('₹', '').trim());
  return n == null ? null : (n * 100).round();
}

/// ₹12.5K, ₹3.2L … for the small total tiles.
String rupeesShort(dynamic paise) {
  final v = numberOf(paise) / 100;
  if (v >= 1e7) return '₹${(v / 1e7).toStringAsFixed(2)}Cr';
  if (v >= 1e5) return '₹${(v / 1e5).toStringAsFixed(1)}L';
  if (v >= 1e3) return '₹${(v / 1e3).toStringAsFixed(1)}K';
  return '₹${v.round()}';
}

enum PillTone { ok, warn, bad, info, brand, plain }

/// The web app's .badge, in all its colours.
class Pill extends StatelessWidget {
  const Pill(this.text, {super.key, this.tone = PillTone.plain});
  final String text;
  final PillTone tone;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final (fg, bg) = switch (tone) {
      PillTone.ok => (t.ok, t.okBg),
      PillTone.warn => (t.warn, t.warnBg),
      PillTone.bad => (t.bad, t.badBg),
      PillTone.info => (t.info, t.infoBg),
      PillTone.brand => (t.brand, t.brand50),
      PillTone.plain => (t.text2, t.surface3),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(99), border: Border.all(color: fg.withValues(alpha: 0.14))),
      child: Text(text, style: inter(11.5, weight: 600, color: fg, height: 1)),
    );
  }
}

/// A scrolling row of choices (the web app's .chips). [value] is the chosen key.
class Chips extends StatelessWidget {
  const Chips({super.key, required this.options, required this.value, required this.onPick});
  final Map<String, String> options;
  final String value;
  final void Function(String) onPick;
  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(children: [
          for (final e in options.entries)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: ChoiceChip(
                label: Text(e.value),
                selected: value == e.key,
                labelStyle: inter(13, weight: 550, color: value == e.key ? Colors.white : Tk.of(context).text),
                onSelected: (_) => onPick(e.key),
              ),
            ),
        ]),
      );
}

/// A search box that reports when typing pauses or the key is pressed.
class SearchBox extends StatefulWidget {
  const SearchBox({super.key, required this.hint, required this.initial, required this.onSearch});
  final String hint, initial;
  final void Function(String) onSearch;
  @override
  State<SearchBox> createState() => _SearchBoxState();
}

class _SearchBoxState extends State<SearchBox> {
  late final _q = TextEditingController(text: widget.initial);
  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
        controller: _q,
        textInputAction: TextInputAction.search,
        style: inter(16, color: Tk.of(context).text),
        onSubmitted: (v) => widget.onSearch(v.trim()),
        decoration: InputDecoration(
          hintText: widget.hint,
          prefixIcon: const Icon(Icons.search),
          suffixIcon: widget.initial.isEmpty ? null : IconButton(tooltip: 'Clear', icon: const Icon(Icons.close), onPressed: () => widget.onSearch('')),
        ),
      );
}

class Pager extends StatelessWidget {
  const Pager({super.key, required this.page, required this.pageSize, required this.total, required this.onPage});
  final int page, pageSize, total;
  final void Function(int) onPage;
  @override
  Widget build(BuildContext context) {
    if (total <= pageSize) return const SizedBox.shrink();
    final t = Tk.of(context);
    final to = page * pageSize < total ? page * pageSize : total;
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(children: [
        Expanded(child: Text('${(page - 1) * pageSize + 1}–$to of $total', style: inter(12.5, color: t.text2))),
        OutlinedButton(onPressed: page > 1 ? () => onPage(page - 1) : null, child: const Text('Previous')),
        const SizedBox(width: 8),
        OutlinedButton(onPressed: to < total ? () => onPage(page + 1) : null, child: const Text('Next')),
      ]),
    );
  }
}

// ── Form fields ──────────────────────────────────────────────────────────

/// A label over any input, like the web app's .field.
class Labelled extends StatelessWidget {
  const Labelled(this.label, this.child, {super.key, this.hint});
  final String label;
  final String? hint;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(label, style: inter(12.5, weight: 600, color: t.text, height: 1.3))),
        child,
        if (hint != null) Padding(padding: const EdgeInsets.only(top: 5), child: Text(hint!, style: inter(11.5, color: t.text3, height: 1.4))),
      ]),
    );
  }
}

class Input extends StatelessWidget {
  const Input(this.controller, {super.key, this.number = false, this.lines = 1, this.hint});
  final TextEditingController controller;
  final bool number;
  final int lines;
  final String? hint;
  @override
  Widget build(BuildContext context) => TextField(
        controller: controller,
        keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : (lines > 1 ? TextInputType.multiline : null),
        minLines: lines,
        maxLines: lines,
        style: inter(16, color: Tk.of(context).text),
        decoration: InputDecoration(hintText: hint),
      );
}

class Pick extends StatelessWidget {
  const Pick({super.key, required this.value, required this.options, required this.onChanged});
  final String value;
  final Map<String, String> options;
  final void Function(String) onChanged;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return DropdownButtonFormField<String>(
      key: ValueKey('$value ${options.length}'),
      initialValue: options.containsKey(value) ? value : null,
      isExpanded: true,
      icon: Icon(Icons.keyboard_arrow_down_rounded, color: t.text3),
      style: inter(16, color: t.text),
      items: [for (final e in options.entries) DropdownMenuItem(value: e.key, child: Text(e.value, overflow: TextOverflow.ellipsis))],
      onChanged: (v) => onChanged(v ?? ''),
    );
  }
}

/// A date as 'YYYY-MM-DD', chosen from the calendar.
class DateBox extends StatelessWidget {
  const DateBox({super.key, required this.value, required this.onChanged});
  final String value;
  final void Function(String) onChanged;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return InkWell(
      borderRadius: BorderRadius.circular(Tk.rSm),
      onTap: () async {
        final d = await showDatePicker(context: context, initialDate: DateTime.tryParse(value) ?? DateTime.now(), firstDate: DateTime(2000), lastDate: DateTime(2100));
        if (d != null) onChanged(isoDay(d));
      },
      child: InputDecorator(
        decoration: const InputDecoration(suffixIcon: Icon(Icons.event)),
        child: Text(value.isEmpty ? '—' : date(value), style: inter(16, color: t.text)),
      ),
    );
  }
}

// ── The bottom sheet every form opens in ─────────────────────────────────

/// Opens a form from the bottom, as the web app does on a phone. [body] is rebuilt
/// by calling `refresh`. [save] returns true to close; a refusal from the server is
/// shown inside the sheet. Returns true once saved.
Future<bool> showSheet(
  BuildContext context, {
  required String title,
  required List<Widget> Function(BuildContext context, StateSetter refresh) body,
  required String action,
  required Future<bool> Function() save,
  String cancel = 'Cancel',
  bool danger = false,
}) async =>
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _Sheet(title: title, body: body, action: action, save: save, cancel: cancel, danger: danger),
    ) ??
    false;

class _Sheet extends StatefulWidget {
  const _Sheet({required this.title, required this.body, required this.action, required this.save, required this.cancel, required this.danger});
  final String title, action, cancel;
  final List<Widget> Function(BuildContext, StateSetter) body;
  final Future<bool> Function() save;
  final bool danger;
  @override
  State<_Sheet> createState() => _SheetState();
}

class _SheetState extends State<_Sheet> {
  bool _busy = false;
  String? _error;

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final close = await widget.save();
      if (!mounted) return;
      if (close) return Navigator.pop(context, true);
      setState(() => _busy = false);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(18, 0, 18, 10), child: Text(widget.title, style: display(16.5, weight: 700, color: t.text))),
        Flexible(
          child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(18, 4, 18, 4), children: [
            if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Note(_error!, tone: Tone.bad)),
            ...widget.body(context, setState),
          ]),
        ),
        Container(
          padding: EdgeInsets.fromLTRB(18, 12, 18, 12 + MediaQuery.paddingOf(context).bottom),
          decoration: BoxDecoration(color: t.surface2, border: Border(top: BorderSide(color: t.border))),
          child: Row(children: [
            Expanded(child: OutlinedButton(onPressed: _busy ? null : () => Navigator.pop(context, false), child: Text(widget.cancel))),
            const SizedBox(width: 8),
            Expanded(
              child: FilledButton(
                style: widget.danger ? FilledButton.styleFrom(backgroundColor: const Color(0xFFC92A2A)) : null,
                onPressed: _busy ? null : _save,
                child: Text(widget.action, textAlign: TextAlign.center),
              ),
            ),
          ]),
        ),
      ]),
    );
  }
}

// ── A form described by its fields ───────────────────────────────────────

enum Kind { text, number, money, lines, date, select, multi, check, phone, time }

/// One field of [formSheet]. [options] is key → label for select and multi.
class F {
  const F(this.key, this.label, {this.kind = Kind.text, this.options = const {}, this.optional = false, this.initial, this.hint, this.showIf});
  final String key, label;
  final Kind kind;
  final Map<String, String> options;
  final bool optional;
  final Object? initial;
  final String? hint;
  final bool Function(Map<String, Object?> values)? showIf;
}

/// Opens [fields] in the bottom sheet and hands the filled values to [send].
/// Text comes back trimmed, money as paise, numbers as num, multi as a list,
/// check as a bool. Empty optional fields are left out.
Future<bool> formSheet(
  BuildContext context, {
  required String title,
  required List<F> fields,
  required Future<void> Function(Map<String, Object?> values) send,
  String action = 'Save',
  String? note,
  bool danger = false,
}) {
  final values = <String, Object?>{
    for (final f in fields)
      f.key: switch (f.kind) {
        Kind.multi => <String>{...(f.initial as Iterable? ?? const []).map((e) => '$e')},
        Kind.check => f.initial == true,
        Kind.money => f.initial == null ? '' : '${numberOf(f.initial) / 100}'.replaceFirst(RegExp(r'\.0$'), ''),
        Kind.select => '${f.initial ?? (f.options.isEmpty || f.optional ? '' : f.options.keys.first)}',
        _ => '${f.initial ?? ''}',
      },
  };
  final text = {
    for (final f in fields)
      if (const [Kind.text, Kind.number, Kind.money, Kind.lines, Kind.phone].contains(f.kind)) f.key: TextEditingController(text: values[f.key] as String),
  };
  return showSheet(
    context,
    title: title,
    action: action,
    danger: danger,
    body: (context, refresh) {
      final t = Tk.of(context);
      final live = {...values, for (final e in text.entries) e.key: e.value.text};
      Widget input(F f) => switch (f.kind) {
            Kind.text => Input(text[f.key]!),
            Kind.phone => TextField(controller: text[f.key], keyboardType: TextInputType.phone, style: inter(16, color: t.text)),
            Kind.number || Kind.money => Input(text[f.key]!, number: true),
            Kind.lines => Input(text[f.key]!, lines: 3),
            Kind.date => DateBox(value: values[f.key] as String, onChanged: (v) => refresh(() => values[f.key] = v)),
            Kind.time => InkWell(
                onTap: () async {
                  final p = (values[f.key] as String).split(':');
                  final now = TimeOfDay(hour: int.tryParse(p.first) ?? 9, minute: p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0);
                  final v = await showTimePicker(context: context, initialTime: now);
                  if (v != null) refresh(() => values[f.key] = '${v.hour.toString().padLeft(2, '0')}:${v.minute.toString().padLeft(2, '0')}');
                },
                child: InputDecorator(
                  decoration: const InputDecoration(suffixIcon: Icon(Icons.schedule)),
                  child: Text((values[f.key] as String).isEmpty ? '—' : values[f.key] as String, style: inter(16, color: t.text)),
                ),
              ),
            Kind.select => Pick(value: values[f.key] as String, options: {if (f.optional) '': '—', ...f.options}, onChanged: (v) => refresh(() => values[f.key] = v)),
            Kind.multi => Wrap(spacing: 8, runSpacing: 8, children: [
                for (final o in f.options.entries)
                  FilterChip(
                    label: Text(o.value),
                    selected: (values[f.key] as Set).contains(o.key),
                    labelStyle: inter(13, weight: 550, color: (values[f.key] as Set).contains(o.key) ? Colors.white : t.text),
                    onSelected: (on) => refresh(() => on ? (values[f.key] as Set).add(o.key) : (values[f.key] as Set).remove(o.key)),
                  ),
              ]),
            Kind.check => SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: values[f.key] as bool,
                onChanged: (v) => refresh(() => values[f.key] = v),
                title: Text(f.label, style: inter(13.75, color: t.text)),
              ),
          };
      return [
        if (note != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Note(note, warn: danger)),
        for (final f in fields)
          if (f.showIf == null || f.showIf!(live))
            f.kind == Kind.check ? input(f) : Labelled(f.optional ? '${f.label} (optional)' : f.label, input(f), hint: f.hint),
      ];
    },
    save: () async {
      final live = {...values, for (final e in text.entries) e.key: e.value.text.trim()};
      final out = <String, Object?>{};
      for (final f in fields) {
        if (f.showIf != null && !f.showIf!(live)) continue;
        final v = live[f.key];
        final empty = (v is String && v.isEmpty) || (v is Set && v.isEmpty);
        if (empty) {
          if (!f.optional) throw ApiException(0, 'Please fill in: ${f.label}');
          continue;
        }
        if (f.kind == Kind.money) {
          final paise = paiseOf(v as String);
          if (paise == null) throw ApiException(0, '${f.label}: enter a number.');
          out[f.key] = paise;
        } else if (f.kind == Kind.number) {
          final n = num.tryParse(v as String);
          if (n == null) throw ApiException(0, '${f.label}: enter a number.');
          out[f.key] = n;
        } else {
          out[f.key] = v is Set ? v.toList() : v;
        }
      }
      await send(out);
      return true;
    },
  );
}

/// "Are you sure?" in the same bottom sheet. Runs [run] and returns true once done.
Future<bool> confirmSheet(BuildContext context, {required String title, required String body, required String action, required Future<void> Function() run, bool danger = true}) =>
    formSheet(context, title: title, fields: const [], note: body, action: action, danger: danger, send: (_) => run());

/// The web app's underline tabs.
class Tabs extends StatelessWidget {
  const Tabs({super.key, required this.items, required this.value, required this.onChanged});
  final Map<String, String> items;
  final String value;
  final void Function(String) onChanged;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: t.border))),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(children: [
          for (final e in items.entries)
            InkWell(
              onTap: () => onChanged(e.key),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                decoration: BoxDecoration(border: Border(bottom: BorderSide(width: 2, color: value == e.key ? t.brand : Colors.transparent))),
                child: Text(e.value, style: inter(13.5, weight: 600, color: value == e.key ? t.brand : t.text2, height: 1.2)),
              ),
            ),
        ]),
      ),
    );
  }
}

/// Label on the left, value on the right (the web app's details list).
class Detail extends StatelessWidget {
  const Detail(this.label, this.value, {super.key});
  final String label, value;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: inter(12.5, color: t.text2, height: 1.4)),
        const SizedBox(width: 16),
        Expanded(child: Text(value, textAlign: TextAlign.right, style: inter(13.5, color: t.text, height: 1.4))),
      ]),
    );
  }
}

// ── Classes and sections, for filters and forms ──────────────────────────

Future<List<Json>> loadClasses(Api api) async => rows(await api.get('/classes'));

Map<String, String> classOptions(List<Json> classes) => {for (final c in classes) '${c['id']}': '${c['name']}'};

Map<String, String> sectionOptions(List<Json> classes, [String classId = '']) => {
      for (final c in classes)
        if (classId.isEmpty || '${c['id']}' == classId)
          for (final s in rows(c['sections'])) '${s['id']}': '${c['name']}-${s['name']}',
    };

Future<void> push(BuildContext context, Widget page) => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => page));

/// The P · A · L · H buttons of a register.
class MarkToggle extends StatelessWidget {
  const MarkToggle({super.key, required this.value, required this.onPick});
  final String? value;
  final void Function(String)? onPick;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Row(children: [
      for (final o in const {'P': 'Present', 'A': 'Absent', 'L': 'Late', 'H': 'Half day'}.entries)
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(right: 6),
            child: Tooltip(
              message: o.value,
              child: InkWell(
                onTap: onPick == null ? null : () => onPick!(o.key),
                child: Container(
                  height: 36,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: value == o.key ? switch (o.key) { 'P' => t.ok, 'A' => t.bad, 'L' => t.warn, _ => t.info } : t.surface,
                    borderRadius: BorderRadius.circular(Tk.rSm),
                    border: Border.all(color: t.borderStrong),
                  ),
                  child: Text(o.key, style: inter(13.5, weight: 700, color: value == o.key ? Colors.white : t.text2)),
                ),
              ),
            ),
          ),
        ),
    ]);
  }
}

/// The web app's student search: type a name, tap the student.
class StudentFind extends StatefulWidget {
  const StudentFind({super.key, required this.api, required this.onPick, this.hint = 'Name or admission no.'});
  final Api api;
  final void Function(Json student) onPick;
  final String hint;
  @override
  State<StudentFind> createState() => _StudentFindState();
}

class _StudentFindState extends State<StudentFind> {
  final _q = TextEditingController();
  Timer? _wait;
  List<Json> _found = const [];
  bool _searched = false;

  @override
  void dispose() {
    _wait?.cancel();
    _q.dispose();
    super.dispose();
  }

  void _changed(String text) {
    _wait?.cancel();
    _wait = Timer(const Duration(milliseconds: 300), () async {
      final q = text.trim();
      var found = const <Json>[];
      if (q.length >= 2) {
        try {
          found = rows((await widget.api.get('/students', {'q': q, 'pageSize': '6'}) as Json)['items']);
        } on ApiException catch (e) {
          if (mounted) say(context, e.message);
        }
      }
      if (!mounted || q != _q.text.trim()) return;
      setState(() {
        _found = found;
        _searched = q.length >= 2;
      });
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextField(controller: _q, onChanged: _changed, style: inter(16, color: t.text), decoration: InputDecoration(hintText: widget.hint, prefixIcon: const Icon(Icons.search))),
      if (_searched && _found.isEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('No student found', style: inter(12.5, color: t.text2))),
      for (final s in _found)
        ListRow(
          leading: Avatar(fullName(s), size: 36),
          onTap: () {
            _q.clear();
            setState(() {
              _found = const [];
              _searched = false;
            });
            widget.onPick(s);
          },
          child: RowText(fullName(s), lines: ['${s['className'] ?? ''}-${s['sectionName'] ?? ''}']),
        ),
    ]);
  }
}

/// The chosen student with a Change button.
class Picked extends StatelessWidget {
  const Picked(this.student, {super.key, required this.onChange, this.note});
  final Json student;
  final VoidCallback onChange;
  final String? note;
  @override
  Widget build(BuildContext context) => Row(children: [
        Avatar(fullName(student), size: 36),
        const SizedBox(width: 10),
        Expanded(child: RowText(fullName(student), lines: [if (note != null) note!])),
        OutlinedButton(onPressed: onChange, child: const Text('Change')),
      ]);
}

/// "14:05" in the phone's time.
String clock(dynamic v) {
  final d = DateTime.tryParse('${v ?? ''}')?.toLocal();
  return d == null ? '' : '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}
