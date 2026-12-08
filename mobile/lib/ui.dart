import 'package:flutter/material.dart';
import 'package:printing/printing.dart';

import 'api.dart';

// ── Values from the server ────────────────────────────────────────────────

/// Some totals arrive as text (database decimals), so read both.
num numberOf(dynamic v) => v is num ? v : num.tryParse('${v ?? ''}') ?? 0;

List<Json> rows(dynamic v) => (v as List? ?? const []).cast<Json>();

String rupees(dynamic paise) {
  final p = numberOf(paise).round();
  final whole = (p.abs() ~/ 100).toString();
  // Indian grouping: the last three digits, then pairs.
  var out = whole.length <= 3 ? whole : whole.substring(whole.length - 3);
  var rest = whole.length <= 3 ? '' : whole.substring(0, whole.length - 3);
  while (rest.isNotEmpty) {
    final cut = rest.length > 2 ? rest.length - 2 : 0;
    out = '${rest.substring(cut)},$out';
    rest = rest.substring(0, cut);
  }
  final paisa = p.abs() % 100;
  return '${p < 0 ? '-' : ''}₹$out${paisa == 0 ? '' : '.${paisa.toString().padLeft(2, '0')}'}';
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

String monthName(DateTime d) => '${_months[d.month - 1]} ${d.year}';

String date(dynamic v) {
  final d = DateTime.tryParse('${v ?? ''}')?.toLocal();
  return d == null ? '—' : '${d.day} ${_months[d.month - 1]} ${d.year}';
}

String dateTime(dynamic v) {
  final d = DateTime.tryParse('${v ?? ''}')?.toLocal();
  return d == null ? '—' : '${date(v)}, ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}

String isoDay(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

// ── Pages ────────────────────────────────────────────────────────────────

typedef Reload = Future<void> Function();

/// A screen that loads something, with pull-to-refresh and a retry on failure.
class LoadPage<T> extends StatefulWidget {
  const LoadPage({super.key, required this.title, required this.load, required this.children, this.actions, this.footer});
  final String title;
  final Future<T> Function() load;
  final List<Widget> Function(BuildContext context, T data, Reload reload) children;
  final List<Widget>? actions;

  /// Fixed bar under the list, for example the message box.
  final Widget Function(Reload reload)? footer;

  @override
  State<LoadPage<T>> createState() => _LoadPageState<T>();
}

class _LoadPageState<T> extends State<LoadPage<T>> {
  T? _data;
  bool _loaded = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  Future<void> _reload() async {
    try {
      final d = await widget.load();
      if (!mounted) return;
      setState(() {
        _data = d;
        _loaded = true;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final Widget body;
    if (_loaded) {
      body = RefreshIndicator(
        onRefresh: _reload,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 24),
          physics: const AlwaysScrollableScrollPhysics(),
          children: widget.children(context, _data as T, _reload),
        ),
      );
    } else if (_error != null) {
      body = Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text('$_error', textAlign: TextAlign.center),
            const SizedBox(height: 12),
            FilledButton.tonal(
              onPressed: () {
                setState(() => _error = null);
                _reload();
              },
              child: const Text('Try again'),
            ),
          ]),
        ),
      );
    } else {
      body = const Center(child: CircularProgressIndicator());
    }
    return Scaffold(
      appBar: AppBar(title: Text(widget.title), actions: widget.actions),
      body: SafeArea(
        child: Column(children: [
          Expanded(child: body),
          if (_loaded && widget.footer != null) widget.footer!(_reload),
        ]),
      ),
    );
  }
}

class Empty extends StatelessWidget {
  const Empty(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) =>
      Padding(padding: const EdgeInsets.all(24), child: Center(child: Text(text, textAlign: TextAlign.center)));
}

class Heading extends StatelessWidget {
  const Heading(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 16, 4, 6),
        child: Text(text, style: Theme.of(context).textTheme.titleSmall),
      );
}

class Note extends StatelessWidget {
  const Note(this.text, {super.key, this.warn = false});
  final String text;
  final bool warn;
  @override
  Widget build(BuildContext context) {
    final c = Theme.of(context).colorScheme;
    return Card(
      color: warn ? c.errorContainer : c.secondaryContainer,
      child: Padding(padding: const EdgeInsets.all(12), child: Text(text)),
    );
  }
}

class Item extends StatelessWidget {
  const Item({super.key, required this.title, this.subtitle, this.leading, this.trailing, this.onTap});
  final String title;
  final String? subtitle;
  final Widget? leading;
  final Widget? trailing;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Card(
        child: ListTile(
          leading: leading,
          title: Text(title),
          subtitle: subtitle == null || subtitle!.isEmpty ? null : Text(subtitle!),
          trailing: trailing,
          onTap: onTap,
        ),
      );
}

enum Tone { ok, warn, bad, plain }

class Tag extends StatelessWidget {
  const Tag(this.text, {super.key, this.tone = Tone.plain});
  final String text;
  final Tone tone;
  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final color = switch (tone) {
      Tone.ok => dark ? Colors.green.shade300 : Colors.green.shade800,
      Tone.warn => dark ? Colors.orange.shade300 : Colors.orange.shade900,
      Tone.bad => Theme.of(context).colorScheme.error,
      Tone.plain => Theme.of(context).colorScheme.onSurfaceVariant,
    };
    return Text(text, style: TextStyle(color: color, fontWeight: FontWeight.w600));
  }
}

class Stats extends StatelessWidget {
  const Stats(this.items, {super.key});
  final List<(String, String)> items;
  @override
  Widget build(BuildContext context) => Row(children: [
        for (final (label, value) in items)
          Expanded(
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(children: [
                  FittedBox(child: Text(value, style: Theme.of(context).textTheme.titleLarge)),
                  Text(label, style: Theme.of(context).textTheme.bodySmall, textAlign: TextAlign.center),
                ]),
              ),
            ),
          ),
      ]);
}

// ── Actions ──────────────────────────────────────────────────────────────

void say(BuildContext context, String text) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

/// Runs a change and shows the server's message if it is refused.
Future<bool> attempt(BuildContext context, Future<void> Function() change, {String? done}) async {
  try {
    await change();
    if (done != null && context.mounted) say(context, done);
    return true;
  } on ApiException catch (e) {
    if (context.mounted) say(context, e.message);
    return false;
  }
}

Future<void> openPdf(BuildContext context, Api api, String path, String name) =>
    attempt(context, () async {
      final bytes = await api.bytes(path);
      await Printing.sharePdf(bytes: bytes, filename: name);
    });

class Field {
  const Field(this.key, this.label,
      {this.lines = 1, this.required = true, this.options, this.isDate = false, this.secret = false, this.initial = ''});
  final String key;
  final String label;
  final int lines;
  final bool required;
  final List<String>? options;
  final bool isDate;
  final bool secret;
  final String initial;
}

/// A short form. Stays open, with the message, when the server refuses it.
/// Returns true once sent.
Future<bool> askForm(
  BuildContext context, {
  required String title,
  required List<Field> fields,
  required Future<void> Function(Map<String, String> values) send,
  String action = 'Send',
}) async =>
    await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => _FormPage(title: title, fields: fields, send: send, action: action)),
    ) ??
    false;

class _FormPage extends StatefulWidget {
  const _FormPage({required this.title, required this.fields, required this.send, required this.action});
  final String title;
  final List<Field> fields;
  final Future<void> Function(Map<String, String>) send;
  final String action;
  @override
  State<_FormPage> createState() => _FormPageState();
}

class _FormPageState extends State<_FormPage> {
  late final _text = {for (final f in widget.fields) f.key: TextEditingController(text: f.initial)};
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    final values = {for (final e in _text.entries) e.key: e.value.text.trim()};
    final missing = widget.fields.where((f) => f.required && values[f.key]!.isEmpty).firstOrNull;
    if (missing != null) {
      setState(() => _error = 'Please fill in: ${missing.label}');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.send(values);
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e.message;
        });
      }
    }
  }

  Widget _field(Field f) {
    final c = _text[f.key]!;
    if (f.options != null) {
      return DropdownButtonFormField<String>(
        initialValue: c.text.isEmpty ? null : c.text,
        isExpanded: true,
        decoration: InputDecoration(labelText: f.label),
        items: [for (final o in f.options!) DropdownMenuItem(value: o, child: Text(o))],
        onChanged: (v) => c.text = v ?? '',
      );
    }
    return TextField(
      controller: c,
      obscureText: f.secret,
      readOnly: f.isDate,
      minLines: f.lines,
      maxLines: f.lines,
      decoration: InputDecoration(labelText: f.label, suffixIcon: f.isDate ? const Icon(Icons.event) : null),
      onTap: !f.isDate
          ? null
          : () async {
              final now = DateTime.now();
              final d = await showDatePicker(
                context: context,
                initialDate: DateTime.tryParse(c.text) ?? now,
                firstDate: DateTime(now.year, now.month, now.day),
                lastDate: now.add(const Duration(days: 365)),
              );
              if (d != null) c.text = isoDay(d);
            },
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(widget.title)),
        body: SafeArea(
          child: ListView(padding: const EdgeInsets.all(16), children: [
            for (final f in widget.fields) Padding(padding: const EdgeInsets.only(bottom: 12), child: _field(f)),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ),
            FilledButton(onPressed: _busy ? null : _submit, child: Text(widget.action)),
          ]),
        ),
      );
}
