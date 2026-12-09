import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import 'api.dart';

/// Watches the school bus of every child while the app is alive and keeps one ongoing
/// notification (lock screen included) up to date while a trip is running.
///
/// Without a server push this works as long as the app process lives: the
/// notification runs as a foreground service, which stops Android from putting the
/// app to sleep when the screen goes off.
class BusTracker {
  BusTracker(this.api, {this.notify = true});

  final Api api;
  final bool notify;

  static const _id = 7101;
  static const _channel = 'bus_live';

  final _plugin = FlutterLocalNotificationsPlugin();
  Timer? _timer;
  bool _ready = false;
  bool _showing = false;
  bool _stopped = false;

  /// Latest answer of /parent/children/:id/bus per child.
  final Map<String, Json> latest = {};

  void start() {
    _stopped = false;
    _tick();
  }

  void stop() {
    _stopped = true;
    _timer?.cancel();
    _timer = null;
    _hide();
  }

  Future<void> _tick() async {
    _timer?.cancel();
    var running = false;
    try {
      for (final kid in api.children) {
        if (!api.hasModule('transport')) break;
        final d = await api.get('/parent/children/${kid['id']}/bus');
        if (d is! Json) continue;
        latest['${kid['id']}'] = d;
        if (d['trip'] != null) running = true;
      }
    } catch (_) {
      // Keep the last notification; try again on the next round.
      running = _showing;
    }
    if (_stopped) return;
    if (running) {
      await _show();
    } else {
      await _hide();
    }
    // Fast while a bus is out, slow otherwise.
    _timer = Timer(Duration(seconds: running ? 10 : 60), _tick);
  }

  Future<void> _init() async {
    if (_ready) return;
    await _plugin.initialize(const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')));
    final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    await android?.requestNotificationsPermission();
    _ready = true;
  }

  String _two(int n) => n.toString().padLeft(2, '0');

  Future<void> _show() async {
    if (!notify) return;
    try {
      await _init();
      final kids = api.children.where((k) => (latest['${k['id']}']?['trip']) != null).toList();
      if (kids.isEmpty) return;
      final lines = <String>[];
      for (final k in kids) {
        final d = latest['${k['id']}']!;
        final trip = d['trip'] as Json;
        final route = (d['route'] as Json?) ?? const {};
        final name = '${k['firstName']}';
        final status = trip['childStatus'];
        final what = status == 'boarded'
            ? '$name is on the bus'
            : status == 'dropped'
                ? '$name has been dropped'
                : trip['direction'] == 'drop'
                    ? "$name's bus is bringing them home"
                    : "$name's bus is on the way";
        final at = DateTime.tryParse('${trip['locatedAt'] ?? ''}')?.toLocal();
        final seen = trip['lat'] == null || at == null ? 'waiting for the bus location' : 'location ${_two(at.hour)}:${_two(at.minute)}';
        lines.add('$what · ${route['vehicleNo'] ?? 'bus'} · $seen');
      }
      final first = api.children.firstWhere((k) => latest['${k['id']}']?['trip'] != null);
      final details = AndroidNotificationDetails(
        _channel,
        'Live bus tracking',
        channelDescription: 'Shows where the school bus is while a trip is running.',
        importance: Importance.low,
        priority: Priority.low,
        ongoing: true,
        onlyAlertOnce: true,
        showWhen: true,
        visibility: NotificationVisibility.public,
        category: AndroidNotificationCategory.transport,
        icon: '@mipmap/ic_launcher',
        styleInformation: BigTextStyleInformation(lines.join('\n')),
      );
      final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
      final title = 'School bus · ${first['firstName']}';
      if (!_showing) {
        await android?.startForegroundService(
          _id,
          title,
          lines.first,
          notificationDetails: details,
          foregroundServiceTypes: {AndroidServiceForegroundType.foregroundServiceTypeDataSync},
        );
        _showing = true;
      } else {
        await _plugin.show(_id, title, lines.first, NotificationDetails(android: details));
      }
    } catch (e) {
      debugPrint('bus notification: $e');
    }
  }

  Future<void> _hide() async {
    if (!_showing) return;
    _showing = false;
    try {
      await _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()?.stopForegroundService();
      await _plugin.cancel(_id);
    } catch (_) {}
  }
}
