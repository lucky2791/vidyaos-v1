import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../config.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact.dart';
import 'extras.dart';
import 'fees.dart';
import 'library.dart';
import 'school.dart';

/// One tile on the home screen. [module] hides it when the school's plan leaves it out.
class Feature {
  const Feature(this.label, this.icon, this.page, {this.module});
  final String label;
  final IconData icon;
  final Widget Function(Api api, Json child) page;
  final String? module;
}

final features = <Feature>[
  Feature('Attendance', Icons.how_to_reg, (a, c) => AttendanceScreen(api: a, child: c)),
  Feature('Fees', Icons.currency_rupee, (a, c) => FeesScreen(api: a, child: c)),
  Feature('Homework', Icons.edit_note, (a, c) => HomeworkScreen(api: a, child: c), module: 'homework'),
  Feature('Timetable', Icons.schedule, (a, c) => TimetableScreen(api: a, child: c), module: 'timetable'),
  Feature('Leave', Icons.event_busy, (a, c) => LeaveScreen(api: a, child: c)),
  Feature('Results', Icons.emoji_events, (a, c) => ResultsScreen(api: a, child: c), module: 'exams'),
  Feature('Messages', Icons.chat, (a, c) => MessagesScreen(api: a, child: c), module: 'messages'),
  Feature('Pickup pass', Icons.badge, (a, c) => PickupScreen(api: a, child: c), module: 'pickup'),
  Feature('School bus', Icons.directions_bus, (a, c) => BusScreen(api: a, child: c), module: 'transport'),
  Feature('Library', Icons.menu_book, (a, c) => LibraryScreen(api: a, child: c), module: 'library'),
  Feature('Ask a teacher', Icons.help_outline, (a, c) => QuestionsScreen(api: a, child: c)),
  Feature('Counsellor', Icons.volunteer_activism, (a, c) => CounsellorScreen(api: a, child: c), module: 'counsellor'),
  Feature('Practice cards', Icons.style, (a, c) => FlashcardsScreen(api: a, child: c)),
  Feature('E-books', Icons.auto_stories, (a, c) => EbooksScreen(api: a, child: c)),
  Feature('House & clubs', Icons.groups, (a, c) => ActivitiesScreen(api: a, child: c), module: 'sports'),
  Feature('Career quiz', Icons.explore, (a, c) => CareerScreen(api: a, child: c)),
  Feature('Surveys', Icons.poll, (a, c) => SurveysScreen(api: a)),
  Feature('Scholarship', Icons.school, (a, c) => ScholarshipScreen(api: a, child: c)),
  Feature('School store', Icons.storefront, (a, c) => StoreScreen(api: a, child: c), module: 'store'),
  Feature('Circulars', Icons.campaign, (a, c) => CircularsScreen(api: a)),
  Feature('Feedback', Icons.star_outline, (a, c) => FeedbackScreen(api: a, child: c)),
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
  const HomeScreen({super.key, required this.api, required this.onSignedOut, this.onChild});
  final Api api;
  final VoidCallback onSignedOut;

  /// Called when another child is picked, so the tabs follow.
  final VoidCallback? onChild;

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
    return await api.get('/parent/home') as Json;
  }

  Future<void> _open(Widget page, Reload reload) async {
    await Navigator.push(context, MaterialPageRoute<void>(builder: (_) => page));
    if (mounted) await reload();
  }

  @override
  Widget build(BuildContext context) {
    final api = widget.api;
    final t = Tk.of(context);
    final first = '${((api.me?['user'] as Map?)?['name'] ?? '')}'.split(' ').first;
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
        final kids = rows(data['children']);
        if (kids.isEmpty) return const [Empty('No children are linked to this account. Please contact the school office.')];
        final kid = kids.firstWhere((k) => k['id'] == api.activeChildId, orElse: () => kids.first);
        final holiday = data['holiday'];
        final today = switch (kid['todayStatus']) { 'P' => 'Present', 'A' => 'Absent', 'L' => 'Late', 'H' => 'Half day', _ => null };
        final invoice = kid['nextInvoice'] as Json?;
        final unread = numberOf(data['unreadNotifications']);
        final name = '${kid['firstName']} ${kid['lastName']}';
        final pct = kid['yearPercent'] == null ? '—' : '${numberOf(kid['yearPercent']).toStringAsFixed(numberOf(kid['yearPercent']) % 1 == 0 ? 0 : 1)}%';

        final quick = <(String, IconData, Widget Function())>[];
        void add(String label, IconData icon, String? module, Widget Function() page) {
          if (api.hasModule(module)) quick.add((label, icon, page));
        }

        add('Attendance', Icons.event_available_outlined, null, () => AttendanceScreen(api: api, child: kid));
        add('Fees', Icons.currency_rupee_rounded, null, () => FeesScreen(api: api, child: kid));
        add('Homework', Icons.edit_note_rounded, 'homework', () => HomeworkScreen(api: api, child: kid));
        add('Timetable', Icons.schedule_rounded, 'timetable', () => TimetableScreen(api: api, child: kid));
        add('Leave', Icons.event_busy_outlined, null, () => LeaveScreen(api: api, child: kid));
        add('Results', Icons.emoji_events_outlined, 'exams', () => ResultsScreen(api: api, child: kid));
        add('Messages', Icons.chat_bubble_outline_rounded, 'messages', () => MessagesScreen(api: api, child: kid));
        add('Pickup', Icons.qr_code_2_rounded, 'pickup', () => PickupScreen(api: api, child: kid));
        add('Bus', Icons.directions_bus_outlined, 'transport', () => BusScreen(api: api, child: kid));
        add('Ask teacher', Icons.help_outline_rounded, null, () => QuestionsScreen(api: api, child: kid));

        return [
          Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 12), child: Text(longDate(data['today']), style: inter(12.5, color: t.text2, height: 1.4))),
          if (kids.length > 1)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(children: [
                  for (final k in kids)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: _ChildPill(
                        kid: k,
                        selected: k['id'] == kid['id'],
                        onTap: () {
                          api.activeChildId = k['id'] as String;
                          widget.onChild?.call();
                          setState(() {});
                        },
                      ),
                    ),
                ]),
              ),
            ),
          if (holiday != null)
            Padding(padding: const EdgeInsets.only(bottom: 12), child: Note('School is closed today for $holiday.')),
          // Hero
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              gradient: t.hero,
              borderRadius: BorderRadius.circular(Tk.rXl),
              boxShadow: [BoxShadow(color: t.brand.withValues(alpha: 0.8), blurRadius: 30, spreadRadius: -14, offset: const Offset(0, 14))],
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Avatar(name, size: 56),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(name, style: inter(19, weight: 750, color: Colors.white, height: 1.3)),
                    Text(
                      '${kid['className']}-${kid['sectionName']} · Roll ${kid['rollNo'] ?? '—'}${kid['classTeacherName'] != null ? ' · ${kid['classTeacherName']}' : ''}',
                      style: inter(12.5, color: Colors.white.withValues(alpha: 0.78), height: 1.4),
                    ),
                  ]),
                ),
              ]),
              const SizedBox(height: 12),
              Align(
                alignment: Alignment.centerLeft,
                child: Container(
                  height: 22,
                  padding: const EdgeInsets.symmetric(horizontal: 9),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(99)),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Text(
                      holiday != null ? 'Holiday · $holiday' : today != null ? 'Today: $today' : 'Today: not marked yet',
                      style: inter(11.5, weight: 600, color: Colors.white, height: 1),
                    ),
                  ]),
                ),
              ),
              const SizedBox(height: 16),
              IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  _HeroStat(pct, 'Attendance (year)'),
                  const SizedBox(width: 10),
                  _HeroStat(rupees(kid['duePaise']), 'Fees due'),
                  const SizedBox(width: 10),
                  _HeroStat('${unread.toInt()}', 'New alerts'),
                ]),
              ),
            ]),
          ),
          const SizedBox(height: 12),
          // Fees
          if (invoice != null)
            Surface(
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${invoice['periodLabel']} · ${invoice['number']}', style: inter(12.5, color: t.text2, height: 1.4)),
                      Text(rupees(invoice['balancePaise']), style: inter(24, weight: 600, color: t.text, height: 1.3).copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
                    ]),
                  ),
                  Tag(invoice['status'] == 'overdue' ? 'Overdue' : 'Due ${date(invoice['dueDate'])}', tone: invoice['status'] == 'overdue' ? Tone.bad : Tone.plain),
                ]),
                const SizedBox(height: 12),
                if ((api.me?['settings'] as Map?)?['payments.online_enabled'] == true)
                  FilledButton.icon(
                    icon: const Icon(Icons.currency_rupee_rounded, size: 16),
                    label: Text('Pay ${rupees(invoice['balancePaise'])} now'),
                    onPressed: () => launchUrl(Uri.parse('$webUrl/fees'), mode: LaunchMode.externalApplication),
                  )
                else
                  const Note('Please pay at the school fee counter.'),
              ]),
            )
          else
            Note('Nothing is due for ${kid['firstName']} right now.', tone: Tone.ok, title: 'All fees paid'),
          const SizedBox(height: 12),
          // Quick links
          GridView.count(
            crossAxisCount: 3,
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 1.08,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              for (final q in quick)
                Material(
                  color: t.surface,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Tk.rLg), side: BorderSide(color: t.border)),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(Tk.rLg),
                    onTap: () => _open(q.$3(), reload),
                    child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                      IconBox(q.$2),
                      const SizedBox(height: 6),
                      Text(q.$1, textAlign: TextAlign.center, style: inter(12.5, weight: 600, color: t.text, height: 1.3)),
                    ]),
                  ),
                ),
            ],
          ),
          Heading(
            'Latest from school',
            trailing: GestureDetector(
              onTap: () => _open(CircularsScreen(api: api), reload),
              child: Text('See all', style: inter(12.5, weight: 500, color: t.brand, height: 1.4)),
            ),
          ),
          if (rows(data['circulars']).isEmpty) Surface(padding: EdgeInsets.zero, child: const Empty('No circulars yet')),
          for (final c in rows(data['circulars']))
            Item(
              leading: const Icon(Icons.campaign_outlined),
              title: '${c['title']}',
              subtitle: '${timeAgo(c['publishedAt'])} · ${c['preview']}',
              trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                if (c['readAt'] == null) Container(width: 7, height: 7, margin: const EdgeInsets.only(right: 6), decoration: BoxDecoration(color: t.brand, shape: BoxShape.circle)),
                Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
              ]),
              onTap: () => _open(CircularScreen(api: api, id: c['id'] as String), reload),
            ),
          const SizedBox(height: 4),
          FeedbackCard(api: api, child: kid),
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

class _ChildPill extends StatelessWidget {
  const _ChildPill({required this.kid, required this.selected, required this.onTap});
  final Json kid;
  final bool selected;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final cls = '${kid['className'] ?? ''}'.replaceFirst('Class ', '');
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.fromLTRB(6, 6, 12, 6),
        decoration: BoxDecoration(
          color: selected ? t.brand50 : t.surface,
          borderRadius: BorderRadius.circular(99),
          border: Border.all(color: selected ? t.brand : t.border),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Avatar('${kid['firstName']} ${kid['lastName']}', size: 28),
          const SizedBox(width: 8),
          Text('${kid['firstName']}', style: inter(13, weight: 600, color: selected ? t.brand : t.text, height: 1.2)),
          if (cls.isNotEmpty) ...[const SizedBox(width: 8), Text('$cls-${kid['sectionName'] ?? ''}', style: inter(11.5, color: t.text2, height: 1.2))],
        ]),
      ),
    );
  }
}
