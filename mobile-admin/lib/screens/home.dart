import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' show FontFeature;

import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact.dart';
import 'office.dart';

/// One screen the admin can open from the menu or the home grid.
/// [module] hides it when the school's plan leaves it out.
class Feature {
  const Feature(this.label, this.icon, this.page, {this.group = 'School', this.module});
  final String label;
  /// The heading it sits under in the menu.
  final String group;
  final IconData icon;
  final Widget Function(Api api) page;
  final String? module;
}

final features = <Feature>[
  Feature('Attendance', Icons.how_to_reg, (a) => AttendanceScreen(api: a), group: 'Academics'),
  Feature('Leave requests', Icons.fact_check_outlined, (a) => ApprovalsScreen(api: a), group: 'Academics'),
  Feature('Students', Icons.school_outlined, (a) => StudentsScreen(api: a), group: 'Academics'),
  Feature('Circulars', Icons.campaign, (a) => PublishScreen(api: a), group: 'Communication'),
  Feature('Fees', Icons.currency_rupee, (a) => FeesScreen(api: a), group: 'Fees & Accounts'),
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
    return await api.get('/dashboard') as Json;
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
      children: (context, d, reload) {
        final att = d['attendance'] as Json?;
        final fees = d['fees'] as Json?;
        final students = d['students'] as Json?;
        final comms = d['comms'] as Json?;
        final notices = rows(comms?['circulars']);
        final present = att?['presentPercent'];
        return [
          Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text(longDate(d['today']), style: inter(12.5, color: t.text2, height: 1.4))),
          if (att?['holiday'] != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Note('School is closed today for ${att!['holiday']}.')),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              gradient: t.hero,
              borderRadius: BorderRadius.circular(Tk.rXl),
              boxShadow: [BoxShadow(color: t.brand.withValues(alpha: 0.8), blurRadius: 30, spreadRadius: -14, offset: const Offset(0, 14))],
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Today at school', style: inter(12.5, color: Colors.white.withValues(alpha: 0.78))),
              const SizedBox(height: 4),
              Text(present == null ? 'Attendance not marked yet' : '$present% present', style: display(22, weight: 750, color: Colors.white)),
              const SizedBox(height: 14),
              IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  _HeroStat(att == null ? '—' : '${att['sectionsMarked']}/${att['sectionsTotal']}', 'Sections marked'),
                  const SizedBox(width: 10),
                  _HeroStat(students == null ? '—' : '${students['active']}', 'Students'),
                  const SizedBox(width: 10),
                  _HeroStat('${numberOf(comms?['unreadNotifications']).toInt()}', 'New alerts'),
                ]),
              ),
            ]),
          ),
          const SizedBox(height: 12),
          if (fees != null)
            Surface(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Fees collected today', style: inter(12.5, color: t.text2)),
                Text(rupees(pick(fees, 'collectedTodayPaise', 'collected_today_paise')), style: inter(24, weight: 600, color: t.text, height: 1.3).copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
                const SizedBox(height: 6),
                Text('Outstanding ${rupees(pick(fees, 'outstandingPaise', 'outstanding_paise'))} · overdue ${rupees(pick(fees, 'overduePaise', 'overdue_paise'))}', style: inter(12.5, color: t.text2)),
              ]),
            ),
          if (fees != null) const SizedBox(height: 12),
          GridView.count(
            crossAxisCount: 3,
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 1.08,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              for (final f in features)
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
          Heading(
            'Latest circulars',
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
              subtitle: timeAgo(c['publishedAt']),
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
