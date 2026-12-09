import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' show FontFeature;

import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';
import 'classroom.dart';
import 'contact.dart';
import 'marks.dart';
import 'messages.dart';

/// One screen the teacher can open from the menu or the home grid.
/// [module] hides it when the school's plan leaves it out.
class Feature {
  const Feature(this.label, this.icon, this.page, {this.module});
  final String label;
  final IconData icon;
  final Widget Function(Api api) page;
  final String? module;
}

final features = <Feature>[
  Feature('Attendance', Icons.how_to_reg, (a) => AttendanceScreen(api: a)),
  Feature('Homework', Icons.edit_note, (a) => HomeworkScreen(api: a), module: 'homework'),
  Feature('Marks', Icons.emoji_events, (a) => ExamsScreen(api: a), module: 'exams'),
  Feature('Timetable', Icons.schedule, (a) => TimetableScreen(api: a), module: 'timetable'),
  Feature('Messages', Icons.chat, (a) => MessagesScreen(api: a), module: 'messages'),
  Feature('Notice to parents', Icons.campaign_outlined, (a) => NoticeScreen(api: a)),
  Feature('My leave', Icons.event_busy, (a) => LeaveScreen(api: a)),
  Feature('Circulars', Icons.campaign, (a) => CircularsScreen(api: a)),
];

/// The school's logo, or its initials on the school colour (the web app's .school-mark).
class SchoolMark extends StatefulWidget {
  const SchoolMark({super.key, required this.api});
  final Api api;
  @override
  State<SchoolMark> createState() => _SchoolMarkState();
}

class _SchoolMarkState extends State<SchoolMark> {
  Uint8List? _logo;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await widget.api.get('/school/logo');
      final url = r is Map ? r['logo'] as String? : null;
      if (url != null && url.contains(',') && mounted) setState(() => _logo = base64Decode(url.split(',').last));
    } catch (_) {
      // The initials stand in.
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    if (_logo != null) {
      return ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.memory(_logo!, width: 36, height: 36, fit: BoxFit.contain, errorBuilder: (_, __, ___) => const SizedBox(width: 36, height: 36)));
    }
    final name = '${(widget.api.me?['school'] as Map?)?['name'] ?? ''}';
    final letters = name.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).take(2).map((w) => w.characters.first).join().toUpperCase();
    return Container(
      width: 36,
      height: 36,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: t.brand, shape: BoxShape.circle),
      child: Text(letters, style: inter(13, weight: 800, color: Colors.white, height: 1)),
    );
  }
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.api, required this.onSignedOut});
  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  Future<Json> _load() async {
    final api = widget.api;
    try {
      await api.loadMe();
      brandColor.value = brandFrom((api.me?['settings'] as Map?)?['branding.primary_color']);
    } on ApiException catch (e) {
      if (e.status == 401 || e.status == 403) widget.onSignedOut();
      rethrow;
    }
    // Each part is optional: a school's plan may leave a module out.
    Future<dynamic> soft(String path) async {
      try {
        return await api.get(path);
      } on ApiException {
        return null;
      }
    }

    final results = await Future.wait([soft('/attendance/sections'), soft('/timetable/mine'), soft('/circulars?pageSize=3'), soft('/teacher/substitutions')]);
    return {'attendance': results[0], 'timetable': results[1], 'circulars': results[2], 'cover': results[3]};
  }

  Future<void> _open(Widget page, Reload reload) async {
    await Navigator.push(context, MaterialPageRoute<void>(builder: (_) => page));
    if (mounted) await reload();
  }

  @override
  Widget build(BuildContext context) {
    final api = widget.api;
    final t = Tk.of(context);
    final first = '${((api.me?['user'] as Map?)?['name'] ?? '')}'.replaceFirst(RegExp(r'^(Mr|Ms|Mrs|Dr)\.?\s+'), '').split(' ').first;
    final school = (api.me?['school'] as Map?)?['name'];
    return LoadPage<Json>(
      title: first.isEmpty ? 'Namaste' : 'Namaste, $first',
      load: _load,
      above: school == null
          ? null
          : Container(
              color: t.bg,
              padding: EdgeInsets.fromLTRB(16, MediaQuery.paddingOf(context).top + 10, 16, 0),
              child: Row(children: [
                SchoolMark(api: api),
                const SizedBox(width: 10),
                Expanded(child: Text('$school', maxLines: 2, overflow: TextOverflow.ellipsis, style: inter(14, weight: 700, color: t.text, height: 1.3))),
              ]),
            ),
      children: (context, data, reload) {
        final att = data['attendance'] as Json?;
        final sections = rows(att?['sections']);
        final pending = sections.where((s) => numberOf(s['marked']) < numberOf(s['total']) || numberOf(s['total']) == 0).length;
        final tt = data['timetable'] as Json?;
        final periods = rows(tt?['periods']);
        final today = DateTime.now().weekday;
        final mine = rows(tt?['entries']).where((e) => numberOf(e['day']).toInt() == today).toList();
        mine.sort((a, b) {
          int at(Json e) => periods.indexWhere((p) => p['id'] == e['periodId']);
          return at(a).compareTo(at(b));
        });
        final cover = rows((data['cover'] as Json?)?['items']);
        final holiday = att?['holiday'];
        final notices = rows((data['circulars'] as Json?)?['items']);

        final quick = [for (final f in features.where((f) => api.hasModule(f.module))) f];

        return [
          Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text(longDate(att?['date'] ?? DateTime.now().toIso8601String()), style: inter(12.5, color: t.text2, height: 1.4))),
          if (holiday != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Note('School is closed today for $holiday.')),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              gradient: t.hero,
              borderRadius: BorderRadius.circular(Tk.rXl),
              boxShadow: [BoxShadow(color: t.brand.withValues(alpha: 0.8), blurRadius: 30, spreadRadius: -14, offset: const Offset(0, 14))],
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Today', style: inter(12.5, color: Colors.white.withValues(alpha: 0.78))),
              const SizedBox(height: 4),
              Text(
                pending == 0 && sections.isNotEmpty ? 'Attendance is done' : sections.isEmpty ? 'No class of your own' : '$pending attendance pending',
                style: display(20, weight: 750, color: Colors.white),
              ),
              const SizedBox(height: 14),
              IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  _HeroStat('${mine.length}', 'Periods today'),
                  const SizedBox(width: 10),
                  _HeroStat('${sections.length}', 'My classes'),
                  const SizedBox(width: 10),
                  _HeroStat('${cover.length}', 'Cover periods'),
                ]),
              ),
            ]),
          ),
          const SizedBox(height: 12),
          if (sections.isNotEmpty && holiday == null && pending > 0)
            Surface(
              child: Row(children: [
                Expanded(child: Text('Take attendance for ${sections.where((s) => numberOf(s['marked']) < numberOf(s['total'])).map((s) => '${s['className']}-${s['name']}').join(', ')}', style: inter(13.5, weight: 600, color: t.text))),
                const SizedBox(width: 10),
                FilledButton(onPressed: () => _open(AttendanceScreen(api: api), reload), child: const Text('Open')),
              ]),
            ),
          if (sections.isNotEmpty && holiday == null && pending > 0) const SizedBox(height: 12),
          GridView.count(
            crossAxisCount: 3,
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 1.08,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              for (final f in quick)
                Material(
                  color: t.surface,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Tk.rLg), side: BorderSide(color: t.border)),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(Tk.rLg),
                    onTap: () => _open(f.page(api), reload),
                    child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                      IconBox(f.icon),
                      const SizedBox(height: 6),
                      Text(f.label, textAlign: TextAlign.center, maxLines: 2, style: inter(12.5, weight: 600, color: t.text, height: 1.3)),
                    ]),
                  ),
                ),
            ],
          ),
          const Heading('My periods today'),
          if (mine.isEmpty) Surface(padding: EdgeInsets.zero, child: const Empty('No period today.')),
          for (final e in mine)
            Item(
              leading: const Icon(Icons.schedule),
              title: '${e['sectionLabel']} · ${e['subject']}',
              subtitle: () {
                final p = periods.where((p) => p['id'] == e['periodId']).firstOrNull;
                return p == null ? null : '${p['label']} · ${p['startsAt']}–${p['endsAt']}';
              }(),
            ),
          if (cover.isNotEmpty) const Heading('You are covering'),
          for (final c in cover) Item(leading: const Icon(Icons.swap_horiz), title: '${c['sectionLabel']}', subtitle: '${c['period']}'),
          Heading(
            'Latest from school',
            trailing: GestureDetector(
              onTap: () => _open(CircularsScreen(api: api), reload),
              child: Text('See all', style: inter(12.5, weight: 500, color: t.brand, height: 1.4)),
            ),
          ),
          if (notices.isEmpty) Surface(padding: EdgeInsets.zero, child: const Empty('No circulars yet')),
          for (final c in notices)
            Item(
              leading: const Icon(Icons.campaign_outlined),
              title: '${c['title']}',
              subtitle: '${timeAgo(c['publishedAt'])} · ${c['preview']}',
              trailing: Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
              onTap: () => _open(CircularScreen(api: api, id: c['id'] as String), reload),
            ),
        ];
      },
    );
  }
}

class _HeroStat extends StatelessWidget {
  const _HeroStat(this.value, this.label);
  final String value, label;
  @override
  Widget build(BuildContext context) => Expanded(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(14)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(value, maxLines: 1, style: display(18, weight: 750, color: Colors.white, spacing: 0, height: 1.3).copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
            ),
            Text(label, style: inter(11, color: Colors.white.withValues(alpha: 0.8), height: 1.35)),
          ]),
        ),
      );
}
