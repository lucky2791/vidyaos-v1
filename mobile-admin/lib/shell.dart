import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'api.dart';
import 'ask_dock.dart';
import 'screens/account.dart';
import 'screens/attendance.dart';
import 'screens/contact.dart';
import 'screens/fees.dart';
import 'screens/home.dart';
import 'screens/office.dart';
import 'theme.dart';
import 'ui.dart';

/// Tile colours, repeated in order so neighbours never look the same (same list as the web app).
const _tones = [
  Color(0xFF2D5BFF), Color(0xFF0E9F6E), Color(0xFFD97706), Color(0xFF7C3AED),
  Color(0xFFDB2777), Color(0xFF0891B2), Color(0xFFDC2626), Color(0xFF4F46E5),
];

class _Tab {
  const _Tab(this.label, this.icon);
  final String label;
  final IconData icon;
}

const _tabs = [
  _Tab('Home', Icons.home_outlined),
  _Tab('Attendance', Icons.event_available_outlined),
  _Tab('Fees', Icons.currency_rupee_rounded),
  _Tab('Circulars', Icons.campaign_outlined),
];

const _barHeight = 64.0;

/// The signed-in app: pages above, the same raised-menu bottom bar as the web app below.
class Shell extends StatefulWidget {
  const Shell({super.key, required this.api, required this.onSignedOut});
  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  final _nav = GlobalKey<NavigatorState>();
  final _active = ValueNotifier<int>(0);
  final _label = ValueNotifier<String>('Home');
  late final _watch = _TabWatcher(_active, _label);
  final _counts = ValueNotifier<({int notices, int alerts})>((notices: 0, alerts: 0));
  Timer? _poll;
  bool _menu = false;
  bool _ask = false;

  Api get api => widget.api;

  @override
  void initState() {
    super.initState();
    _refreshCounts();
    // Same rhythm as the web app: alerts every minute, circulars every two.
    _poll = Timer.periodic(const Duration(seconds: 60), (_) => _refreshCounts());
  }

  Future<void> _refreshCounts() async {
    try {
      final n = await api.get('/notifications', {'pageSize': '1'});
      final c = await api.get('/circulars', {'pageSize': '1'});
      if (!mounted) return;
      _counts.value = (
        alerts: n is Map ? numberOf(n['unread']).toInt() : 0,
        notices: c is Map ? numberOf(c['unread']).toInt() : 0,
      );
    } catch (_) {
      // The badges just stay as they were.
    }
  }

  @override
  void dispose() {
    _poll?.cancel();
    _active.dispose();
    _label.dispose();
    _counts.dispose();
    super.dispose();
  }

  Widget _tabPage(int i) => switch (i) {
        1 => AttendanceScreen(api: api),
        2 => InvoicesScreen(api: api),
        3 => PublishScreen(api: api),
        _ => HomeScreen(api: api, onSignedOut: widget.onSignedOut),
      };

  Route<void> _tabRoute(int i) => PageRouteBuilder<void>(
        settings: RouteSettings(name: 'tab$i'),
        transitionDuration: Duration.zero,
        reverseTransitionDuration: Duration.zero,
        pageBuilder: (_, __, ___) => _tabPage(i),
      );

  void _goTab(int i) {
    setState(() => _menu = _ask = false);
    if (_active.value == i && !(_nav.currentState?.canPop() ?? false)) return;
    _nav.currentState?.pushAndRemoveUntil(_tabRoute(i), (_) => false);
  }

  void _open(Widget page, String label) {
    setState(() => _menu = false);
    _nav.currentState?.push(MaterialPageRoute<void>(settings: RouteSettings(name: 'page:$label'), builder: (_) => page));
    _refreshCounts();
  }

  void _openFeature(Feature f) {
    if (f.label == 'Attendance') return _goTab(1);
    if (f.label == 'Fees & invoices') return _goTab(2);
    if (f.label == 'Circulars') return _goTab(3);
    _open(f.open(api), f.label);
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final safe = MediaQuery.viewPaddingOf(context).bottom;
    final bar = _barHeight + safe;
    final w = MediaQuery.sizeOf(context).width;
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        if (_menu) return setState(() => _menu = false);
        if (_ask) return setState(() => _ask = false);
        final n = _nav.currentState!;
        if (n.canPop()) {
          n.maybePop(); // a web page first goes back inside itself
          return;
        }
        if (_active.value != 0) return _goTab(0);
        SystemNavigator.pop();
      },
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        value: (t.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(statusBarColor: Colors.transparent),
        child: Scaffold(
          backgroundColor: t.bg,
          resizeToAvoidBottomInset: false,
          body: Stack(children: [
            Positioned.fill(
              bottom: bar,
              child: MediaQuery.removePadding(
                context: context,
                removeBottom: true,
                // The bar is a sibling below, so the pages stop above it.
                child: Navigator(
                  key: _nav,
                  observers: [_watch],
                  onGenerateRoute: (_) => _tabRoute(0),
                ),
              ),
            ),
            // Under the menu, so opening the menu covers the chat.
            Positioned.fill(
              key: const ValueKey('ask'),
              child: ValueListenableBuilder<String>(
                valueListenable: _label,
                builder: (_, label, __) => AskDock(api: api, open: _ask, hidden: _menu || label == 'Ask Vidya', bar: bar, onChanged: (v) => setState(() => _ask = v)),
              ),
            ),
            if (_menu)
              Positioned.fill(
                child: _Launcher(
                  api: api,
                  current: _label,
                  counts: _counts,
                  bottomGap: 96 + safe,
                  onClose: () => setState(() => _menu = false),
                  onHome: () => _goTab(0),
                  onFeature: _openFeature,
                  onNotifications: () => _open(NotificationsScreen(api: api), 'Notifications'),
                  onAccount: () => _open(AccountScreen(api: api, onSignedOut: widget.onSignedOut), 'My account'),
                  onSignedOut: widget.onSignedOut,
                ),
              ),
            Positioned(left: 0, right: 0, bottom: 0, height: bar, child: _Bar(active: _active, counts: _counts, menuOpen: _menu, safe: safe, onTab: _goTab)),
            Positioned(
              left: (w - 58) / 2,
              bottom: safe + _barHeight - 34,
              child: _MenuButton(open: _menu, counts: _counts, onTap: () => setState(() => _menu = !_menu)),
            ),
          ]),
        ),
      ),
    );
  }
}

/// Keeps the highlighted tab in step with the page on top.
class _TabWatcher extends NavigatorObserver {
  _TabWatcher(this.active, this.label);
  final ValueNotifier<int> active;
  final ValueNotifier<String> label;

  static const _tabLabels = ['Home', 'Attendance', 'Fees', 'Circulars'];

  void _set(Route<dynamic>? r) => WidgetsBinding.instance.addPostFrameCallback((_) {
        final n = r?.settings.name ?? '';
        if (n.startsWith('tab')) {
          final i = int.parse(n.substring(3));
          active.value = i;
          label.value = _tabLabels[i];
        } else {
          active.value = -1;
          label.value = n.startsWith('page:') ? n.substring(5) : '';
        }
      });

  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) => _set(route);
  @override
  void didReplace({Route<dynamic>? newRoute, Route<dynamic>? oldRoute}) => _set(newRoute);
  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) => _set(previousRoute);
}

/// The red number on a tab or tile (the web app's .count).
class _Count extends StatelessWidget {
  const _Count(this.n);
  final int n;
  @override
  Widget build(BuildContext context) {
    if (n <= 0) return const SizedBox.shrink();
    final t = Tk.of(context);
    return Container(
      constraints: const BoxConstraints(minWidth: 20),
      height: 20,
      padding: const EdgeInsets.symmetric(horizontal: 5),
      alignment: Alignment.center,
      decoration: BoxDecoration(color: t.bad, borderRadius: BorderRadius.circular(99), border: Border.all(color: t.surface, width: 2)),
      child: Text(n > 9 ? '9+' : '$n', style: inter(10, weight: 700, color: Colors.white, height: 1)),
    );
  }
}

// ── Bottom bar ───────────────────────────────────────────────────────────

class _Bar extends StatelessWidget {
  const _Bar({required this.active, required this.counts, required this.menuOpen, required this.safe, required this.onTab});
  final ValueNotifier<int> active;
  final ValueNotifier<({int notices, int alerts})> counts;
  final bool menuOpen;
  final double safe;
  final void Function(int) onTab;

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Stack(children: [
      Positioned.fill(child: CustomPaint(painter: _BarPainter(t.surface, t.dark))),
      Padding(
        padding: EdgeInsets.only(bottom: safe),
        child: ValueListenableBuilder<int>(
          valueListenable: active,
          builder: (_, a, __) => Row(children: [
            for (var i = 0; i < 4; i++) ...[
              if (i == 2) SizedBox(width: 84, child: Align(alignment: Alignment.bottomCenter, child: Padding(padding: const EdgeInsets.only(bottom: 7), child: Text('Menu', style: inter(10.5, weight: 600, color: t.text3, height: 1.2))))),
              Expanded(
                child: ValueListenableBuilder(
                  valueListenable: counts,
                  builder: (_, c, __) => _TabButton(tab: _tabs[i], on: !menuOpen && a == i, count: i == 3 ? c.notices : 0, onTap: () => onTab(i)),
                ),
              ),
            ],
          ]),
        ),
      ),
    ]);
  }
}

class _TabButton extends StatelessWidget {
  const _TabButton({required this.tab, required this.on, required this.onTap, this.count = 0});
  final _Tab tab;
  final int count;
  final bool on;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final color = on ? t.brand : t.text3;
    return Semantics(
      button: true,
      selected: on,
      label: tab.label,
      child: InkResponse(
        onTap: onTap,
        highlightShape: BoxShape.rectangle,
        radius: 36,
        child: Column(mainAxisAlignment: MainAxisAlignment.end, children: [
          AnimatedContainer(
            duration: const Duration(milliseconds: 200),
            width: 46,
            height: 30,
            decoration: BoxDecoration(color: on ? t.brand100 : Colors.transparent, borderRadius: BorderRadius.circular(99)),
            child: Stack(clipBehavior: Clip.none, alignment: Alignment.center, children: [
              Icon(tab.icon, size: 22, color: color),
              Positioned(top: -3, right: 2, child: _Count(count)),
            ]),
          ),
          const SizedBox(height: 2),
          Padding(
            padding: const EdgeInsets.only(bottom: 7),
            child: Text(tab.label, maxLines: 1, overflow: TextOverflow.ellipsis, style: inter(10.5, weight: on ? 750 : 600, color: color, height: 1.2)),
          ),
        ]),
      ),
    );
  }
}

/// The bar with its dip for the raised button: the same curve as the web app's SVG.
class _BarPainter extends CustomPainter {
  _BarPainter(this.color, this.dark);
  final Color color;
  final bool dark;

  @override
  void paint(Canvas canvas, Size size) {
    const r = 24.0;
    final w = size.width, h = size.height;
    final x = w / 2 - 60; // notch is 120 wide, centred
    final p = Path()
      ..moveTo(0, h)
      ..lineTo(0, r)
      ..arcToPoint(const Offset(r, 0), radius: const Radius.circular(r))
      ..lineTo(x + 8, 0)
      ..cubicTo(x + 26, 0, x + 26, 42, x + 60, 42)
      ..cubicTo(x + 94, 42, x + 94, 0, x + 112, 0)
      ..lineTo(w - r, 0)
      ..arcToPoint(Offset(w, r), radius: const Radius.circular(r))
      ..lineTo(w, h)
      ..close();
    canvas.drawPath(
      p.shift(const Offset(0, -6)),
      Paint()
        ..color = Color(dark ? 0x66000000 : 0x1F0F172A)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 8),
    );
    canvas.drawPath(p, Paint()..color = color);
  }

  @override
  bool shouldRepaint(_BarPainter old) => old.color != color || old.dark != dark;
}

class _MenuButton extends StatelessWidget {
  const _MenuButton({required this.open, required this.counts, required this.onTap});
  final bool open;
  final ValueNotifier<({int notices, int alerts})> counts;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Semantics(
      button: true,
      label: open ? 'Close menu' : 'Open menu',
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedRotation(
          turns: open ? 0.25 : 0,
          duration: const Duration(milliseconds: 180),
          child: Container(
            width: 58,
            height: 58,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              gradient: open ? null : t.menuButton,
              color: open ? t.text : null,
              boxShadow: open ? null : [BoxShadow(color: t.brand.withValues(alpha: 0.7), blurRadius: 22, spreadRadius: -6, offset: const Offset(0, 10))],
            ),
            child: Stack(alignment: Alignment.center, children: [
              Icon(open ? Icons.close_rounded : Icons.grid_view_rounded, size: 25, color: open ? t.surface : Colors.white),
              // Unread alerts have no tab of their own, so the menu button shows a dot.
              if (!open)
                Positioned(
                  top: 5,
                  right: 6,
                  child: ValueListenableBuilder(
                    valueListenable: counts,
                    builder: (_, c, __) => c.alerts > 0
                        ? Container(width: 11, height: 11, decoration: BoxDecoration(color: t.bad, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)))
                        : const SizedBox.shrink(),
                  ),
                ),
            ]),
          ),
        ),
      ),
    );
  }
}

// ── Menu launcher ────────────────────────────────────────────────────────

class _Launcher extends StatefulWidget {
  const _Launcher({
    required this.api,
    required this.current,
    required this.counts,
    required this.bottomGap,
    required this.onClose,
    required this.onHome,
    required this.onFeature,
    required this.onNotifications,
    required this.onAccount,
    required this.onSignedOut,
  });
  final Api api;
  final ValueNotifier<String> current;
  final ValueNotifier<({int notices, int alerts})> counts;
  final double bottomGap;
  final VoidCallback onClose, onHome, onNotifications, onAccount, onSignedOut;
  final void Function(Feature) onFeature;

  @override
  State<_Launcher> createState() => _LauncherState();
}

class _LauncherState extends State<_Launcher> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final api = widget.api;
    final me = api.me;
    final name = '${(me?['user'] as Map?)?['name'] ?? ''}';
    final role = '${(me?['role'] as Map?)?['name'] ?? 'School admin'}';
    final school = (me?['school'] as Map?)?['name'];

    // (label, icon, action, heading). The headings use the same names as the web app's menu.
    final items = <(String, IconData, VoidCallback, String)>[
      ('Home', Icons.home_outlined, widget.onHome, 'Overview'),
      ('Notifications', Icons.notifications_none_rounded, widget.onNotifications, 'Overview'),
      for (final f in features.where((f) => f.allowed(api))) (f.label, f.icon, () => widget.onFeature(f), f.group),
    ];
    final headings = <String>[for (final i in items) i.$4].toSet().toList();
    final shown = items.where((i) => i.$1.toLowerCase().contains(_q.trim().toLowerCase())).toList();
    final theme = themeMode.value;

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: widget.onClose,
      child: BackdropFilter(
        filter: ui.ImageFilter.blur(sigmaX: 3, sigmaY: 3),
        child: Container(
          color: const Color(0x800F172A),
          alignment: Alignment.bottomCenter,
          padding: EdgeInsets.fromLTRB(10, MediaQuery.paddingOf(context).top + 10, 10, widget.bottomGap),
          child: GestureDetector(
            onTap: () {},
            child: Container(
              constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.76),
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(color: t.surface, borderRadius: BorderRadius.circular(26), boxShadow: t.shadowLg),
              child: Material(
                color: Colors.transparent,
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  InkWell(
                    onTap: widget.onAccount,
                    child: Container(
                      padding: const EdgeInsets.all(14).copyWith(left: 16, right: 16),
                      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: t.border))),
                      child: Row(children: [
                        Avatar(name, size: 56),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: inter(13.75, weight: 600, color: t.text)),
                            Text('$role${school != null ? ' · $school' : ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: inter(11.5, color: t.text2)),
                          ]),
                        ),
                        Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
                      ]),
                    ),
                  ),
                  if (items.length > 12)
                    Container(
                      margin: const EdgeInsets.fromLTRB(14, 12, 14, 0),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      height: 40,
                      decoration: BoxDecoration(color: t.surface3, borderRadius: BorderRadius.circular(99)),
                      child: Row(children: [
                        Icon(Icons.search_rounded, size: 17, color: t.text3),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            onChanged: (v) => setState(() => _q = v),
                            style: inter(16, color: t.text),
                            decoration: InputDecoration(
                              isCollapsed: true, border: InputBorder.none, enabledBorder: InputBorder.none, focusedBorder: InputBorder.none,
                              filled: false, hintText: 'Search menu', hintStyle: inter(16, color: t.text3),
                            ),
                          ),
                        ),
                      ]),
                    ),
                  Flexible(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.fromLTRB(8, 10, 8, 10),
                      child: shown.isEmpty
                          ? Padding(padding: const EdgeInsets.all(16), child: Text('Nothing matches “$_q”.', style: inter(12.5, color: t.text2)))
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                for (final h in headings)
                                  if (shown.any((i) => i.$4 == h)) ...[
                                    Padding(
                                      padding: const EdgeInsets.fromLTRB(10, 8, 10, 2),
                                      child: Text(h.toUpperCase(), style: inter(11, weight: 700, color: t.text3, spacing: 0.8)),
                                    ),
                                    GridView.count(
                                      crossAxisCount: 4,
                                      mainAxisSpacing: 2,
                                      crossAxisSpacing: 2,
                                      mainAxisExtent: 100,
                                      shrinkWrap: true,
                                      physics: const NeverScrollableScrollPhysics(),
                                      children: [
                                        for (final i in shown.where((i) => i.$4 == h))
                                          _Tile(
                                            label: i.$1,
                                            icon: i.$2,
                                            tone: _tones[items.indexOf(i) % _tones.length],
                                            current: widget.current.value == i.$1,
                                            count: switch (i.$1) { 'Circulars' => widget.counts.value.notices, 'Notifications' => widget.counts.value.alerts, _ => 0 },
                                            onTap: i.$3,
                                          ),
                                      ],
                                    ),
                                  ],
                              ],
                            ),
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
                    decoration: BoxDecoration(border: Border(top: BorderSide(color: t.border))),
                    child: Row(children: [
                      Expanded(
                        child: _FootButton(
                          icon: switch (theme) { ThemeMode.dark => Icons.dark_mode_outlined, ThemeMode.light => Icons.light_mode_outlined, _ => Icons.brightness_auto_outlined },
                          label: switch (theme) { ThemeMode.dark => 'Dark', ThemeMode.light => 'Light', _ => 'System' },
                          onTap: () {
                            cycleTheme(api);
                            setState(() {});
                          },
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: _FootButton(
                          icon: Icons.logout_rounded,
                          label: 'Sign out',
                          danger: true,
                          onTap: () async {
                            widget.onClose();
                            await api.signOut();
                            widget.onSignedOut();
                          },
                        ),
                      ),
                    ]),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Tile extends StatelessWidget {
  const _Tile({required this.label, required this.icon, required this.tone, required this.onTap, this.current = false, this.count = 0});
  final String label;
  final IconData icon;
  final Color tone;
  final bool current;
  final int count;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Material(
      color: current ? t.surface3 : Colors.transparent,
      borderRadius: BorderRadius.circular(16),
      child: InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(2, 8, 2, 8),
        child: Column(children: [
          Container(
            width: 50,
            height: 50,
            decoration: BoxDecoration(color: current ? tone : Color.lerp(t.surface, tone, 0.12), borderRadius: BorderRadius.circular(17)),
            child: Stack(clipBehavior: Clip.none, alignment: Alignment.center, children: [
              Icon(icon, size: 23, color: current ? Colors.white : tone),
              Positioned(top: -3, right: 2, child: _Count(count)),
            ]),
          ),
          const SizedBox(height: 6),
          Text(label, maxLines: 2, textAlign: TextAlign.center, overflow: TextOverflow.ellipsis, style: inter(11, weight: 600, color: t.text, height: 1.25)),
        ]),
      ),
      ),
    );
  }
}

class _FootButton extends StatelessWidget {
  const _FootButton({required this.icon, required this.label, required this.onTap, this.danger = false});
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool danger;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final fg = danger ? t.bad : t.text;
    return Material(
      color: danger ? t.badBg : t.surface3,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: SizedBox(
          height: 42,
          child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            Icon(icon, size: 17, color: fg),
            const SizedBox(width: 8),
            Text(label, style: inter(14, weight: 650, color: fg, height: 1.2)),
          ]),
        ),
      ),
    );
  }
}
