import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:printing/printing.dart';

import 'api.dart';
import 'theme.dart';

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

/// "5m ago", "2h ago", "3d ago", then the date.
String timeAgo(dynamic v) {
  final d = DateTime.tryParse('${v ?? ''}');
  if (d == null) return '—';
  final s = DateTime.now().difference(d).inSeconds;
  if (s < 60) return 'just now';
  if (s < 3600) return '${s ~/ 60}m ago';
  if (s < 86400) return '${s ~/ 3600}h ago';
  if (s < 7 * 86400) return '${s ~/ 86400}d ago';
  return date(v);
}

const _longMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const _days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/// "December 2026".
String monthTitle(DateTime d) => '${_longMonths[d.month - 1]} ${d.year}';

/// "Tuesday, 9 December 2026".
String longDate(dynamic v) {
  final d = DateTime.tryParse('${v ?? ''}');
  return d == null ? '' : '${_days[d.weekday - 1]}, ${d.day} ${_longMonths[d.month - 1]} ${d.year}';
}

String initialsOf(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  final a = parts.first.characters.first;
  final b = parts.length > 1 ? parts.last.characters.first : '';
  return (a + b).toUpperCase();
}

// ── Small parts (the web app's .avatar, .badge, .m-icon, .card …) ────────

class Avatar extends StatelessWidget {
  const Avatar(this.name, {super.key, this.size = 36});
  final String name;
  final double size;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [t.brand50, t.brand100]),
        border: Border.all(color: t.brand.withValues(alpha: 0.14)),
      ),
      child: Text(initialsOf(name), style: display(size * 0.34, weight: 700, color: t.brand, spacing: 0.4, height: 1)),
    );
  }
}

/// The rounded square that carries an icon in lists.
class IconBox extends StatelessWidget {
  const IconBox(this.icon, {super.key, this.size = 38, this.color, this.bg});
  final IconData icon;
  final double size;
  final Color? color, bg;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: bg ?? t.brand50, borderRadius: BorderRadius.circular(11)),
      child: Icon(icon, size: 20, color: color ?? t.brand),
    );
  }
}

class Surface extends StatelessWidget {
  const Surface({super.key, required this.child, this.padding = const EdgeInsets.all(18), this.margin});
  final Widget child;
  final EdgeInsetsGeometry padding;
  final EdgeInsetsGeometry? margin;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Container(
      margin: margin,
      padding: padding,
      decoration: BoxDecoration(
        color: t.surface,
        borderRadius: BorderRadius.circular(Tk.rLg),
        border: Border.all(color: t.border),
        boxShadow: t.shadowSm,
      ),
      child: child,
    );
  }
}

// ── Pages ────────────────────────────────────────────────────────────────

typedef Reload = Future<void> Function();

/// The page header the web app shows on a phone: back arrow, big title, actions.
class PageHeader extends StatelessWidget {
  const PageHeader({super.key, required this.title, this.actions, this.scrolled = false, this.topInset = true});
  final String title;
  final List<Widget>? actions;
  final bool scrolled;
  final bool topInset;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final canPop = Navigator.of(context).canPop();
    return Container(
      padding: EdgeInsets.fromLTRB(canPop ? 8 : 16, (topInset ? MediaQuery.paddingOf(context).top : 0) + 10, 16, 10),
      decoration: BoxDecoration(color: t.bg, border: Border(bottom: BorderSide(color: scrolled ? t.border : Colors.transparent))),
      child: Row(children: [
        if (canPop)
          IconButton(
            tooltip: 'Back',
            icon: Icon(Icons.arrow_back_rounded, color: t.text2),
            onPressed: () => Navigator.maybePop(context),
          ),
        Expanded(child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: display(20, weight: 800, color: t.text, spacing: -0.5))),
        ...?actions,
      ]),
    );
  }
}

/// A screen that loads something, with pull-to-refresh and a retry on failure.
class LoadPage<T> extends StatefulWidget {
  const LoadPage({super.key, required this.title, required this.load, required this.children, this.actions, this.footer, this.above, this.sub});
  final String title;

  /// Shown over the header (the home screen's school name) and under it (the date).
  final Widget? above;
  final String? sub;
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
  bool _scrolled = false;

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

  /// Runs of [Item] become one rounded list, like the web app's .m-list.
  List<Widget> _grouped(List<Widget> kids) {
    final out = <Widget>[];
    var run = <Item>[];
    void flush() {
      if (run.isNotEmpty) out.add(ItemList(run));
      run = <Item>[];
    }

    for (final k in kids) {
      if (k is Item) {
        run.add(k);
      } else {
        flush();
        out.add(k);
      }
    }
    flush();
    return out;
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final Widget body;
    if (_loaded) {
      body = RefreshIndicator(
        color: t.brand,
        onRefresh: _reload,
        child: NotificationListener<ScrollNotification>(
          onNotification: (n) {
            final s = n.metrics.pixels > 4;
            if (n.depth == 0 && s != _scrolled) setState(() => _scrolled = s);
            return false;
          },
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 40),
            physics: const AlwaysScrollableScrollPhysics(),
            children: [
              if (widget.sub != null) Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text(widget.sub!, style: inter(12.5, color: t.text2, height: 1.4))),
              ..._grouped(widget.children(context, _data as T, _reload)),
            ],
          ),
        ),
      );
    } else if (_error != null) {
      body = ListView(padding: const EdgeInsets.fromLTRB(16, 12, 16, 24), children: [
        Note('$_error', tone: Tone.bad),
        const SizedBox(height: 12),
        OutlinedButton(
          onPressed: () {
            setState(() => _error = null);
            _reload();
          },
          child: const Text('Try again'),
        ),
      ]);
    } else {
      body = const _Skeletons();
    }
    return Scaffold(
      backgroundColor: t.bg,
      body: Column(children: [
        if (widget.above != null) widget.above!,
        PageHeader(title: widget.title, actions: widget.actions, scrolled: _scrolled, topInset: widget.above == null),
        Expanded(child: body),
        if (_loaded && widget.footer != null) widget.footer!(_reload),
      ]),
    );
  }
}

/// Grey shimmering blocks while a page loads.
class _Skeletons extends StatefulWidget {
  const _Skeletons();
  @override
  State<_Skeletons> createState() => _SkeletonsState();
}

class _SkeletonsState extends State<_Skeletons> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300))..repeat();
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    Widget block(double h, double r) => AnimatedBuilder(
          animation: _c,
          builder: (_, __) => Container(
            height: h,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(r),
              gradient: LinearGradient(
                begin: Alignment(-2 + _c.value * 4, 0),
                end: Alignment(-1 + _c.value * 4, 0),
                colors: [t.surface3, t.surface2, t.surface3],
              ),
            ),
          ),
        );
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      child: Column(children: [block(150, 22), const SizedBox(height: 12), block(80, 16), const SizedBox(height: 12), block(140, 16)]),
    );
  }
}

class Empty extends StatelessWidget {
  const Empty(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 36, horizontal: 20),
      child: Column(children: [
        Container(
          width: 48,
          height: 48,
          decoration: BoxDecoration(color: t.surface3, borderRadius: BorderRadius.circular(14)),
          child: Icon(Icons.inbox_outlined, size: 24, color: t.text3),
        ),
        const SizedBox(height: 10),
        Text(text, textAlign: TextAlign.center, style: inter(13.75, color: t.text2)),
      ]),
    );
  }
}

/// A section title, like the web app's .m-section-title.
class Heading extends StatelessWidget {
  const Heading(this.text, {super.key, this.trailing});
  final String text;
  final Widget? trailing;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 20, 4, 8),
      child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        Expanded(child: Text(text, style: inter(13, weight: 650, color: t.text2, height: 1.4))),
        if (trailing != null) trailing!,
      ]),
    );
  }
}

/// A message box. [tone] is info, ok, warn or bad.
class Note extends StatelessWidget {
  const Note(this.text, {super.key, this.warn = false, this.tone, this.title});
  final String text;
  final bool warn;
  final Tone? tone;
  final String? title;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final which = tone ?? (warn ? Tone.warn : Tone.plain);
    final (fg, bg, ic) = switch (which) {
      Tone.ok => (t.ok, t.okBg, Icons.check_circle_outline),
      Tone.warn => (t.warn, t.warnBg, Icons.warning_amber_rounded),
      Tone.bad => (t.bad, t.badBg, Icons.error_outline),
      Tone.plain => (t.info, t.infoBg, Icons.info_outline),
    };
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      padding: const EdgeInsets.all(14).copyWith(top: 12, bottom: 12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(Tk.r),
        border: Border.all(color: Color.lerp(bg, fg, 0.2)!),
      ),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(padding: const EdgeInsets.only(top: 1), child: Icon(ic, size: 18, color: fg)),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (title != null) Text(title!, style: inter(13.5, weight: 700, color: t.text, height: 1.4)),
            Text(text, style: inter(13.5, color: t.text, height: 1.45)),
          ]),
        ),
      ]),
    );
  }
}

/// One row of a list. Runs of rows are drawn together in a single rounded box.
class Item extends StatelessWidget {
  const Item({super.key, required this.title, this.subtitle, this.leading, this.trailing, this.onTap});
  final String title;
  final String? subtitle;
  final Widget? leading;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => ItemList([this]);

  Widget _row(BuildContext context) {
    final t = Tk.of(context);
    final lead = leading is Icon ? IconBox((leading as Icon).icon!, color: (leading as Icon).color) : leading;
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 60),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          child: Row(children: [
            if (lead != null) ...[lead, const SizedBox(width: 12)],
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: inter(14.5, weight: 600, color: t.text, height: 1.35)),
                if (subtitle != null && subtitle!.isNotEmpty) Text(subtitle!, style: inter(12.5, color: t.text2, height: 1.4)),
              ]),
            ),
            if (trailing != null) ...[const SizedBox(width: 8), trailing!],
            if (trailing == null && onTap != null) Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
          ]),
        ),
      ),
    );
  }
}

class ItemList extends StatelessWidget {
  const ItemList(this.items, {super.key});
  final List<Item> items;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: t.surface,
        borderRadius: BorderRadius.circular(Tk.rLg),
        border: Border.all(color: t.border),
        boxShadow: t.shadowSm,
      ),
      child: Material(
        color: Colors.transparent,
        child: Column(children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) Divider(height: 1, color: t.border),
            items[i]._row(context),
          ],
        ]),
      ),
    );
  }
}

enum Tone { ok, warn, bad, plain }

/// A small coloured pill, like the web app's .badge.
class Tag extends StatelessWidget {
  const Tag(this.text, {super.key, this.tone = Tone.plain});
  final String text;
  final Tone tone;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final (fg, bg) = switch (tone) {
      Tone.ok => (t.ok, t.okBg),
      Tone.warn => (t.warn, t.warnBg),
      Tone.bad => (t.bad, t.badBg),
      Tone.plain => (t.text2, t.surface3),
    };
    return Container(
      height: 22,
      padding: const EdgeInsets.symmetric(horizontal: 9),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(99),
        border: Border.all(color: fg.withValues(alpha: 0.14)),
      ),
      // A row, so the pill is as wide as its text even where the space is unbounded.
      child: Row(mainAxisSize: MainAxisSize.min, children: [Text(text, style: inter(11.5, weight: 600, color: fg, height: 1))]),
    );
  }
}

/// Total tiles, like the web app's .m-kpis.
class Stats extends StatelessWidget {
  const Stats(this.items, {super.key});
  final List<(String, String)> items;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    Widget tile((String, String) s) => Surface(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(s.$2, maxLines: 1, style: display(21, weight: 750, color: t.text, spacing: -0.4, height: 1.2)
                  .copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
            ),
            const SizedBox(height: 2),
            Text(s.$1, style: inter(12, weight: 550, color: t.text2, height: 1.35)),
          ]),
        );
    final cols = items.length >= 3 ? 2 : items.length;
    final lines = <Widget>[];
    for (var i = 0; i < items.length; i += cols) {
      final part = items.skip(i).take(cols).toList();
      lines.add(Padding(
        padding: EdgeInsets.only(top: i == 0 ? 0 : 10),
        child: Row(children: [
          for (var j = 0; j < cols; j++) ...[
            if (j > 0) const SizedBox(width: 10),
            Expanded(child: j < part.length ? tile(part[j]) : const SizedBox()),
          ],
        ]),
      ));
    }
    return Padding(padding: const EdgeInsets.only(bottom: 4), child: Column(children: lines));
  }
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

/// Opens a homework file: a photo in a viewer, a PDF through the share sheet.
Future<void> openFile(BuildContext context, Api api, String path, Json file) async {
  final name = '${file['name'] ?? 'file'}';
  if ('${file['mime']}' == 'application/pdf') return openPdf(context, api, path, name);
  try {
    final data = await api.bytes(path);
    if (!context.mounted) return;
    await showDialog<void>(
      context: context,
      builder: (c) => Dialog(
        clipBehavior: Clip.antiAlias,
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Flexible(child: InteractiveViewer(child: Image.memory(data, fit: BoxFit.contain))),
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Close')),
        ]),
      ),
    );
  } on ApiException catch (e) {
    if (context.mounted) say(context, e.message);
  }
}

/// The files of a homework item, as small tappable chips.
class FileChips extends StatelessWidget {
  const FileChips({super.key, required this.files, required this.onOpen});
  final List<Json> files;
  final void Function(Json file) onOpen;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Wrap(spacing: 8, runSpacing: 6, children: [
      for (final f in files)
        ActionChip(
          avatar: Icon('${f['mime']}' == 'application/pdf' ? Icons.picture_as_pdf_outlined : Icons.image_outlined, size: 16, color: t.brand),
          label: Text('${f['name']}', overflow: TextOverflow.ellipsis, style: inter(12, color: t.text2)),
          onPressed: () => onOpen(f),
        ),
    ]);
  }
}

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

/// Photos a form carries along. The caller keeps this and reads it in `send`.
class Attach {
  Attach({List<Json>? existing}) : existing = [...?existing];
  static const maxFiles = 3;
  static const maxBytes = 2 * 1024 * 1024;
  final List<Json> existing; // already on the server
  final removed = <String>[]; // ids of existing files the teacher dropped
  final picked = <({String name, String dataUrl})>[];
  int get count => existing.length + picked.length;

  /// Uploads what was picked and removes what was dropped.
  Future<void> save(Api api, String homeworkId) async {
    for (final id in removed) {
      await api.delete('/homework/$homeworkId/files/$id');
    }
    for (final f in picked) {
      await api.post('/homework/$homeworkId/files', {'name': f.name, 'dataUrl': f.dataUrl});
    }
  }
}

class _AttachBox extends StatefulWidget {
  const _AttachBox(this.attach);
  final Attach attach;
  @override
  State<_AttachBox> createState() => _AttachBoxState();
}

class _AttachBoxState extends State<_AttachBox> {
  String? _problem;

  Future<void> _pick(ImageSource source) async {
    try {
      final x = await ImagePicker().pickImage(source: source, maxWidth: 1600, maxHeight: 1600, imageQuality: 82);
      if (x == null) return;
      final data = await x.readAsBytes();
      if (data.length > Attach.maxBytes) {
        setState(() => _problem = 'That photo is over 2 MB. Pick a smaller one.');
        return;
      }
      final png = data.length > 3 && data[1] == 0x50 && data[2] == 0x4E;
      var name = x.name.isEmpty ? 'photo.jpg' : x.name;
      if (!name.contains('.')) name += png ? '.png' : '.jpg';
      setState(() {
        _problem = null;
        widget.attach.picked.add((name: name, dataUrl: 'data:${png ? 'image/png' : 'image/jpeg'};base64,${base64Encode(data)}'));
      });
    } catch (_) {
      setState(() => _problem = 'Could not open the photo. Check the camera or gallery permission.');
    }
  }

  void _choose() => showModalBottomSheet<void>(
        context: context,
        builder: (c) => SafeArea(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: const Text('Take a photo'),
              onTap: () {
                Navigator.pop(c);
                _pick(ImageSource.camera);
              },
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Choose from gallery'),
              onTap: () {
                Navigator.pop(c);
                _pick(ImageSource.gallery);
              },
            ),
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final a = widget.attach;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Wrap(spacing: 8, runSpacing: 6, children: [
        for (final f in List<Json>.of(a.existing))
          InputChip(
            label: Text('${f['name']}', overflow: TextOverflow.ellipsis),
            onDeleted: () => setState(() {
              a.existing.remove(f);
              a.removed.add('${f['id']}');
            }),
          ),
        for (final f in List.of(a.picked))
          InputChip(
            avatar: const Icon(Icons.image_outlined, size: 16),
            label: Text(f.name, overflow: TextOverflow.ellipsis),
            onDeleted: () => setState(() => a.picked.remove(f)),
          ),
      ]),
      if (a.count < Attach.maxFiles)
        TextButton.icon(onPressed: _choose, icon: const Icon(Icons.attach_file), label: const Text('Add a photo')),
      Text('Up to 3 files, 2 MB each. To attach a PDF, use the web app.', style: inter(11.5, color: t.text3)),
      if (_problem != null) Padding(padding: const EdgeInsets.only(top: 6), child: Note(_problem!, tone: Tone.bad)),
    ]);
  }
}

/// A short form. Stays open, with the message, when the server refuses it.
/// Returns true once sent.
Future<bool> askForm(
  BuildContext context, {
  required String title,
  required List<Field> fields,
  required Future<void> Function(Map<String, String> values) send,
  String action = 'Send',
  Attach? attach,
}) async =>
    await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => _FormPage(title: title, fields: fields, send: send, action: action, attach: attach)),
    ) ??
    false;

class _FormPage extends StatefulWidget {
  const _FormPage({required this.title, required this.fields, required this.send, required this.action, this.attach});
  final Attach? attach;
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

  Widget _input(Field f) {
    final c = _text[f.key]!;
    if (f.options != null) {
      return DropdownButtonFormField<String>(
        initialValue: c.text.isEmpty ? null : c.text,
        isExpanded: true,
        icon: Icon(Icons.keyboard_arrow_down_rounded, color: Tk.of(context).text3),
        style: inter(16, color: Tk.of(context).text),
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
      style: inter(16, color: Tk.of(context).text),
      decoration: InputDecoration(suffixIcon: f.isDate ? const Icon(Icons.event) : null),
      onTap: !f.isDate
          ? null
          : () async {
              final now = DateTime.now();
              final d = await showDatePicker(
                context: context,
                initialDate: (DateTime.tryParse(c.text) ?? now).isBefore(now) ? now : (DateTime.tryParse(c.text) ?? now),
                firstDate: DateTime(now.year, now.month, now.day),
                lastDate: now.add(const Duration(days: 365)),
              );
              if (d != null) c.text = isoDay(d);
            },
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Scaffold(
      backgroundColor: t.bg,
      body: Column(children: [
        PageHeader(title: widget.title),
        Expanded(
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
            for (final f in widget.fields)
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(f.label, style: inter(12.5, weight: 600, color: t.text, height: 1.3))),
                  _input(f),
                ]),
              ),
            if (widget.attach != null)
              Padding(padding: const EdgeInsets.only(bottom: 14), child: _AttachBox(widget.attach!)),
            if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Note(_error!, tone: Tone.bad)),
            FilledButton(onPressed: _busy ? null : _submit, child: Text(widget.action)),
          ]),
        ),
      ]),
    );
  }
}

// ── Controls used by sign-in ─────────────────────────────────────────────

/// Two or three choices in a grey track (the web app's .seg).
class Segmented extends StatelessWidget {
  const Segmented({super.key, required this.value, required this.labels, required this.onChanged, this.icons});
  final int value;
  final List<String> labels;
  final List<IconData>? icons;
  final void Function(int) onChanged;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: t.surface3, borderRadius: BorderRadius.circular(10)),
      child: Row(children: [
        for (var i = 0; i < labels.length; i++)
          Expanded(
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => onChanged(i),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 140),
                height: 36,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: value == i ? t.surface : Colors.transparent,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: value == i ? t.border : Colors.transparent),
                  boxShadow: value == i ? t.shadowSm : null,
                ),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  if (icons != null) ...[Icon(icons![i], size: 14, color: value == i ? t.text : t.text2), const SizedBox(width: 4)],
                  Text(labels[i], style: inter(12.5, weight: 600, color: value == i ? t.text : t.text2, height: 1.2)),
                ]),
              ),
            ),
          ),
      ]),
    );
  }
}

/// The blue-to-violet sign-in button of the web app.
class GradientButton extends StatelessWidget {
  const GradientButton({super.key, required this.label, required this.onPressed, this.busy = false});
  final String label;
  final VoidCallback? onPressed;
  final bool busy;
  @override
  Widget build(BuildContext context) {
    final off = onPressed == null;
    return Opacity(
      opacity: off ? 0.5 : 1,
      child: Container(
        height: 46,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(14),
          gradient: const LinearGradient(colors: [Color(0xFF1E63F0), Color(0xFF4F46E5), Color(0xFF7C3AED)], stops: [0, 0.5, 1]),
          boxShadow: const [BoxShadow(color: Color(0xB34F46E5), blurRadius: 24, spreadRadius: -10, offset: Offset(0, 12))],
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: busy ? null : onPressed,
            child: Center(
              child: busy
                  ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : Text(label, style: inter(15.5, weight: 560, color: Colors.white, height: 1.2)),
            ),
          ),
        ),
      ),
    );
  }
}

// ── Cards, meter and child switcher (the web app's Card, Meter, ChildSwitcher) ──

/// A card with an optional title bar.
class CardBox extends StatelessWidget {
  const CardBox({super.key, this.title, required this.child, this.pad = true, this.margin});
  final String? title;
  final Widget child;
  final bool pad;
  final EdgeInsetsGeometry? margin;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Container(
      margin: margin,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(color: t.surface, borderRadius: BorderRadius.circular(Tk.rLg), border: Border.all(color: t.border), boxShadow: t.shadowSm),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (title != null)
          Container(
            constraints: const BoxConstraints(minHeight: 54),
            padding: const EdgeInsets.symmetric(horizontal: 18),
            alignment: Alignment.centerLeft,
            decoration: BoxDecoration(border: Border(bottom: BorderSide(color: t.border))),
            child: Text(title!, style: display(14.5, weight: 700, color: t.text)),
          ),
        Padding(padding: pad ? (title != null ? const EdgeInsets.symmetric(horizontal: 18, vertical: 16) : const EdgeInsets.all(18)) : EdgeInsets.zero, child: child),
      ]),
    );
  }
}

/// A thin progress bar.
class Meter extends StatelessWidget {
  const Meter(this.value, {super.key, this.tone});
  final num value;
  final Tone? tone;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final color = switch (tone) { Tone.bad => t.bad, Tone.warn => t.warn, Tone.ok => t.ok, _ => null };
    return ClipRRect(
      borderRadius: BorderRadius.circular(99),
      child: SizedBox(
        height: 6,
        child: Stack(children: [
          Container(color: t.surface3),
          FractionallySizedBox(
            widthFactor: (value / 100).clamp(0, 1).toDouble(),
            child: Container(decoration: BoxDecoration(color: color, gradient: color == null ? t.meter : null)),
          ),
        ]),
      ),
    );
  }
}

/// The row of child pills. Hidden when there is only one child.
class ChildSwitcher extends StatelessWidget {
  const ChildSwitcher({super.key, required this.kids, required this.selectedId, required this.onPick});
  final List<Json> kids;
  final String? selectedId;
  final void Function(Json kid) onPick;
  @override
  Widget build(BuildContext context) {
    if (kids.length < 2) return const SizedBox.shrink();
    final t = Tk.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(children: [
          for (final k in kids)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: GestureDetector(
                onTap: () => onPick(k),
                child: Container(
                  padding: const EdgeInsets.fromLTRB(6, 6, 12, 6),
                  decoration: BoxDecoration(
                    color: k['id'] == selectedId ? t.brand50 : t.surface,
                    borderRadius: BorderRadius.circular(99),
                    border: Border.all(color: k['id'] == selectedId ? t.brand : t.border),
                  ),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Avatar('${k['firstName']} ${k['lastName']}', size: 28),
                    const SizedBox(width: 8),
                    Text('${k['firstName']}', style: inter(13, weight: 600, color: k['id'] == selectedId ? t.brand : t.text, height: 1.2)),
                    if ('${k['className'] ?? ''}'.isNotEmpty) ...[
                      const SizedBox(width: 8),
                      Text('${'${k['className']}'.replaceFirst('Class ', '')}-${k['sectionName'] ?? ''}', style: inter(11.5, color: t.text2, height: 1.2)),
                    ],
                  ]),
                ),
              ),
            ),
        ]),
      ),
    );
  }
}

/// A row inside a [CardBox] list (the web app's .m-item), with room for any content.
class ListRow extends StatelessWidget {
  const ListRow({super.key, required this.child, this.leading, this.trailing, this.onTap, this.tint, this.top = false});
  final Widget child;
  final Widget? leading;
  final Widget? trailing;
  final VoidCallback? onTap;
  final Color? tint;
  final bool top;
  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: Container(
          color: tint,
          constraints: const BoxConstraints(minHeight: 60),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          child: Row(crossAxisAlignment: top ? CrossAxisAlignment.start : CrossAxisAlignment.center, children: [
            if (leading != null) ...[leading!, const SizedBox(width: 12)],
            Expanded(child: child),
            if (trailing != null) ...[const SizedBox(width: 8), trailing!],
          ]),
        ),
      );
}

/// Rows with a line between them.
class RowList extends StatelessWidget {
  const RowList(this.rows, {super.key});
  final List<Widget> rows;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Material(
      color: Colors.transparent,
      child: Column(children: [
        for (var i = 0; i < rows.length; i++) ...[if (i > 0) Divider(height: 1, color: t.border), rows[i]],
      ]),
    );
  }
}

/// Title and small lines under it, in the web app's list-row type.
class RowText extends StatelessWidget {
  const RowText(this.title, {super.key, this.lines = const [], this.bold = true, this.titleLines = 3});
  final String title;
  final List<String> lines;
  final bool bold;
  final int titleLines;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(title, maxLines: titleLines, overflow: TextOverflow.ellipsis, style: inter(14.5, weight: bold ? 600 : 550, color: t.text, height: 1.35)),
      for (final l in lines) Text(l, style: inter(12.5, color: t.text2, height: 1.4)),
    ]);
  }
}
