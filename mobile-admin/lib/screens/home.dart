import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' show FontFeature;

import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';
import 'ask.dart';
import 'contact.dart';
import 'office.dart';
import 'web.dart';

/// One screen the admin can open from the menu or the home grid.
/// [module] hides it when the school's plan leaves it out.
/// [needs]: the person needs one of these permissions (as the web menu asks).
class Feature {
  const Feature(this.label, this.icon, this.page, {this.group = 'School', this.module, this.needs = const []}) : path = null;
  /// A screen of the web app, shown inside the app.
  const Feature.web(this.label, this.icon, String this.path, {required this.group, this.module, this.needs = const []}) : page = null;
  final String label;
  /// The heading it sits under in the menu.
  final String group;
  final IconData icon;
  final Widget Function(Api api)? page;
  final String? path;
  final String? module;
  final List<String> needs;

  Widget open(Api api) => page?.call(api) ?? WebScreen(title: label, path: path!);
  bool allowed(Api api) => api.hasModule(module) && (needs.isEmpty || needs.any(api.can));
}

/// The web app's menu, with the same names, headings and order.
final features = <Feature>[
  Feature('Ask Vidya', Icons.auto_awesome_outlined, (a) => AskScreen(api: a), group: 'Overview', module: 'ai', needs: ['reports.read']),

  Feature('Students', Icons.school_outlined, (a) => StudentsScreen(api: a), group: 'Academics', needs: ['students.read']),
  Feature('Attendance', Icons.how_to_reg, (a) => AttendanceScreen(api: a), group: 'Academics', needs: ['attendance.read']),
  const Feature.web('Timetable', Icons.schedule, '/timetable', group: 'Academics', module: 'timetable', needs: ['academics.read']),
  const Feature.web('Homework', Icons.edit_note, '/homework', group: 'Academics', module: 'homework', needs: ['academics.read']),
  const Feature.web('Exams & marks', Icons.emoji_events_outlined, '/exams', group: 'Academics', module: 'exams', needs: ['marks.enter', 'exams.manage']),
  const Feature.web('Academic desk', Icons.assignment_outlined, '/academic', group: 'Academics', module: 'exams', needs: ['marks.enter', 'exams.manage', 'observation.manage']),
  const Feature.web('Exam incidents', Icons.gpp_maybe_outlined, '/incidents', group: 'Academics', module: 'exams', needs: ['exams.manage']),
  Feature('Leave requests', Icons.fact_check_outlined, (a) => ApprovalsScreen(api: a), group: 'Academics', needs: ['leave.decide']),
  const Feature.web('Counsellor desk', Icons.monitor_heart_outlined, '/counsellor', group: 'Academics', module: 'counsellor', needs: ['counsellor.manage']),

  const Feature.web('Fees & invoices', Icons.currency_rupee, '/fees', group: 'Fees & Accounts', needs: ['fees.read']),
  const Feature.web('Payments', Icons.payments_outlined, '/fees/payments', group: 'Fees & Accounts', needs: ['fees.read']),
  const Feature.web('Accounts', Icons.receipt_long_outlined, '/accounts', group: 'Fees & Accounts', needs: ['reports.read', 'fees.write']),

  Feature('Circulars', Icons.campaign, (a) => PublishScreen(api: a), group: 'Communication', needs: ['circulars.read']),
  const Feature.web('Messages', Icons.chat_outlined, '/messages', group: 'Communication', module: 'messages', needs: ['messages.use']),
  const Feature.web('Parent services', Icons.layers_outlined, '/family', group: 'Communication', module: 'comms', needs: ['circulars.write', 'fees.write', 'marks.enter', 'library.manage']),
  const Feature.web('Pickup check', Icons.qr_code_scanner, '/pickup', group: 'Communication', module: 'pickup', needs: ['pickup.verify']),

  const Feature.web('School buses', Icons.directions_bus_outlined, '/transport', group: 'Transport', module: 'transport', needs: ['transport.manage']),
  const Feature.web('Fuel & service', Icons.local_gas_station_outlined, '/fuel', group: 'Transport', module: 'transport', needs: ['transport.manage']),

  const Feature.web('Front office', Icons.phone_in_talk_outlined, '/office', group: 'Campus', needs: ['office.manage', 'pettycash.manage']),
  const Feature.web('Library', Icons.menu_book_outlined, '/library', group: 'Campus', module: 'library', needs: ['library.manage']),
  const Feature.web('Hostel', Icons.bed_outlined, '/hostel', group: 'Campus', module: 'hostel', needs: ['hostel.manage']),
  const Feature.web('Canteen', Icons.restaurant_outlined, '/canteen', group: 'Campus', module: 'canteen', needs: ['canteen.manage']),
  const Feature.web('Store & maintenance', Icons.inventory_2_outlined, '/store', group: 'Campus', module: 'store', needs: ['store.manage']),
  const Feature.web('Sports & clubs', Icons.sports_soccer_outlined, '/sports', group: 'Campus', module: 'sports', needs: ['sports.manage']),
  const Feature.web('Health camp', Icons.health_and_safety_outlined, '/camp', group: 'Campus', module: 'health', needs: ['health.manage']),
  const Feature.web('Security patrol', Icons.shield_outlined, '/patrol', group: 'Campus', module: 'security', needs: ['security.patrol']),

  const Feature.web('Reports', Icons.bar_chart_outlined, '/reports', group: 'Reports', needs: ['reports.read', 'attendance.read']),

  const Feature.web('Leadership', Icons.speed_outlined, '/leader', group: 'Administration', module: 'leader', needs: ['leader.read']),
  const Feature.web('Staff desk', Icons.how_to_reg_outlined, '/desk', group: 'Administration', module: 'hr'),
  const Feature.web('Staff leave', Icons.work_outline, '/hr', group: 'Administration', module: 'hr'),
  const Feature.web('Staff & roles', Icons.group_outlined, '/staff', group: 'Administration', needs: ['users.read']),
  const Feature.web('Master entry', Icons.checklist_outlined, '/master', group: 'Administration', needs: ['academics.write']),
  const Feature.web('Classes & calendar', Icons.calendar_month_outlined, '/academics', group: 'Administration', needs: ['academics.read']),
  const Feature.web('Settings', Icons.settings_outlined, '/settings', group: 'Administration', needs: ['settings.read']),
  const Feature.web('ID & admit cards', Icons.badge_outlined, '/id-cards', group: 'Administration', needs: ['settings.write', 'students.write', 'users.write', 'exams.manage']),
  const Feature.web('Attendance machines', Icons.fingerprint, '/biometric', group: 'Administration', module: 'biometric', needs: ['settings.write']),
  const Feature.web('Plan & billing', Icons.credit_card_outlined, '/subscription', group: 'Administration', needs: ['settings.write']),
  const Feature.web('Audit log', Icons.verified_user_outlined, '/audit', group: 'Administration', needs: ['audit.read']),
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
              // The home grid keeps the everyday screens; the menu has all of them.
              for (final f in features.where((f) => f.page != null && f.allowed(api)))
                Material(
                  color: t.surface,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Tk.rLg), side: BorderSide(color: t.border)),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(Tk.rLg),
                    onTap: () => _open(f.open(api), reload),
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
