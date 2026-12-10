import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:vidyaos_staff/api.dart';
import 'package:vidyaos_staff/screens/desk.dart';
import 'package:vidyaos_staff/screens/home.dart';
import 'package:vidyaos_staff/theme.dart';

http.Response _json(Object body) => http.Response.bytes(utf8.encode(jsonEncode(body)), 200, headers: {'content-type': 'application/json; charset=utf-8'});

Future<Api> _api(String role, {List<String> permissions = const [], List<(String, Object?)>? posts}) async {
  final store = MemoryStore()..values.addAll({'vos.server': 'http://t.test', 'vos.token': 't', 'vos.refresh': 'r'});
  final a = Api(store, server: 'http://t.test', client: MockClient((r) async {
    final path = r.url.path.replaceFirst('/api', '');
    if (r.method == 'POST') {
      posts?.add((path, jsonDecode(r.body)));
      return _json({'ok': true});
    }
    return switch (path) {
      '/auth/me' => _json({'role': {'key': role, 'name': 'Accountant'}, 'user': {'id': 'u', 'name': 'Alok'}, 'school': {'name': 'KVP'}, 'permissions': permissions, 'settings': {}}),
      '/hr/me' => _json({'month': '2026-12', 'attendance': [{'date': '2026-12-01', 'status': 'P'}], 'leaves': [
          {'id': 'x', 'kind': 'casual', 'fromDate': '2026-12-20', 'toDate': '2026-12-21', 'reason': 'Family function', 'status': 'pending'},
        ]}),
      _ => http.Response('{"error":{"message":"none"}}', 404),
    };
  }));
  await a.restore();
  await a.loadMe();
  return a;
}

void main() {
  testWidgets('a pending leave can be cancelled', (tester) async {
    tester.view.physicalSize = const Size(412 * 3, 892 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final posts = <(String, Object?)>[];
    final api = await _api('accountant', posts: posts);
    await tester.pumpWidget(MaterialApp(theme: buildTheme(Tk.light(Tk.defaultBrand)), home: LeaveScreen(api: api)));
    await tester.pumpAndSettle();
    expect(find.textContaining('Family function'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(posts.single.$1, '/hr/leaves/x/cancel');
  });

  test('permissions come from the sign-in', () async {
    final api = await _api('accountant', permissions: ['fees.read']);
    expect(api.can('fees.read'), isTrue);
    expect(api.can('fees.write'), isFalse);
  });

  test('the menu gives an accountant and a counsellor their web screens', () async {
    List<String> menu(Api a) => features.where((f) => f.allowed(a)).map((f) => f.label).toList();
    final accountant = await _api('accountant', permissions: [
      'dashboard.read', 'academics.read', 'students.read', 'students.export', 'fees.read', 'fees.write', 'fees.collect', 'circulars.read', 'reports.read',
    ]);
    expect(menu(accountant), containsAll(['Ask Vidya', 'Students', 'Fees & invoices', 'Payments', 'Accounts', 'Reports', 'Staff desk', 'Staff leave', 'Classes & calendar']));
    expect(menu(accountant), isNot(contains('Counsellor desk')));
    final counsellor = await _api('counsellor', permissions: ['dashboard.read', 'academics.read', 'students.read', 'counsellor.manage']);
    expect(menu(counsellor), contains('Counsellor desk'));
    expect(menu(counsellor), isNot(contains('Fees & invoices')));
  });

  test('teachers, admins and parents are refused by the staff app', () async {
    for (final role in ['teacher', 'school_admin', 'principal', 'parent', 'driver']) {
      expect(_api(role), throwsA(isA<ApiException>()), reason: role);
    }
  });
}
