import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vidyaos_admin/screens/gps.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:vidyaos_admin/api.dart';
import 'package:vidyaos_admin/shell.dart';
import 'package:vidyaos_admin/screens/ask.dart';
import 'package:vidyaos_admin/screens/fees.dart';
import 'package:vidyaos_admin/screens/home.dart';
import 'package:vidyaos_admin/screens/office.dart';
import 'package:vidyaos_admin/theme.dart';

http.Response _json(Object body) => http.Response.bytes(utf8.encode(jsonEncode(body)), 200, headers: {'content-type': 'application/json; charset=utf-8'});

void main() {
  final posts = <(String, Object?)>[];
  final answers = <String, Object>{
    '/auth/me': {'role': {'key': 'school_admin', 'name': 'School Admin'}, 'user': {'id': 'u1', 'name': 'Rajiv'}, 'school': {'name': 'KVP'}, 'settings': {}},
    '/fees/invoices': {
      'total': 1,
      'totals': {'billedPaise': 250000, 'paidPaise': 0},
      'items': [{'id': 'i1', 'firstName': 'Diya', 'lastName': 'Sharma', 'className': '5', 'sectionName': 'A', 'periodLabel': 'Dec 2026', 'dueDate': '2026-12-10', 'status': 'due', 'totalPaise': 250000, 'paidPaise': 0}],
    },
    '/fees/invoices/i1': {
      'number': 'INV-1', 'status': 'due', 'periodLabel': 'Dec 2026', 'firstName': 'Diya', 'lastName': 'Sharma', 'className': '5', 'sectionName': 'A', 'admissionNo': 'ADM-1',
      'issueDate': '2026-12-01', 'dueDate': '2026-12-10', 'totalPaise': 250000, 'paidPaise': 0, 'balancePaise': 250000, 'lateFeePaise': 0, 'discountPaise': 0,
      'lines': [{'id': 'x', 'description': 'Tuition fee', 'amountPaise': 250000}], 'payments': <Object>[],
    },
    '/leaves': {
      'items': [
        {'id': 'l1', 'firstName': 'Aarav', 'lastName': 'Singh', 'sectionLabel': '5-A', 'fromDate': '2026-12-10', 'toDate': '2026-12-11', 'reason': 'Fever', 'status': 'pending'},
      ],
    },
    '/hr/leaves': [],
    '/ai/status': {'enabled': true, 'remaining': 7},
    '/ai/ask': {'answer': 'Class 5-A has the lowest attendance.'},
    '/dashboard': {
      'today': '2026-12-09',
      'fees': {'collectedTodayPaise': 150000, 'collectedMonthPaise': 900000, 'outstandingPaise': 5000000, 'overduePaise': 120000, 'monthly': [], 'recent': [], 'defaulters': []},
    },
  };

  Future<Api> api(String role) async {
    final store = MemoryStore()..values.addAll({'vos.server': 'http://t.test', 'vos.token': 't', 'vos.refresh': 'r'});
    final a = Api(store, server: 'http://t.test', client: MockClient((r) async {
      final path = r.url.path.replaceFirst('/api', '');
      if (r.method == 'POST') {
        posts.add((path, jsonDecode(r.body)));
        return _json(answers[path] ?? {'ok': true});
      }
      if (path == '/auth/me') return _json({...(answers['/auth/me']! as Map), 'role': {'key': role}});
      final body = answers[path];
      return body == null ? http.Response('{"error":{"message":"none"}}', 404) : _json(body);
    }));
    await a.restore();
    await a.loadMe();
    return a;
  }

  Widget app(Widget home) => MaterialApp(theme: buildTheme(Tk.light(Tk.defaultBrand)), home: home);
  setUp(posts.clear);

  test('the menu has every web menu entry of the school admin, under the web headings', () {
    final byGroup = <String, List<String>>{};
    for (final f in features) {
      (byGroup[f.group] ??= []).add(f.label);
    }
    expect(byGroup.keys.toList(), ['Overview', 'Academics', 'Fees & Accounts', 'Communication', 'Transport', 'Campus', 'Reports', 'HR', 'Administration']);
    expect(byGroup['Fees & Accounts'], ['Fees & invoices', 'Payments', 'Accounts']);
    expect(byGroup['HR'], ['Staff & roles', 'Staff leave', 'Check in', 'Salary', 'Staff desk']);
    expect(byGroup['Administration'], hasLength(8));
    final labels = features.map((f) => f.label).toList();
    expect(labels.toSet().length, labels.length);
    expect(features, hasLength(41)); // the web menu without Dashboard and Notifications, which the menu adds itself
  });

  test('a menu entry is shown only with the permission the web asks for', () async {
    final a = await api('school_admin');
    a.me = {...a.me!, 'permissions': ['library.manage'], 'excludedModules': ['hr']};
    final shown = features.where((f) => f.allowed(a)).map((f) => f.label).toList();
    expect(shown, ['Parent services', 'Library']);
  });

  testWidgets('a question to Ask Vidya is sent and the answer shows as a chat', (tester) async {
    tester.view.physicalSize = const Size(412 * 3, 892 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(app(AskScreen(api: await api('school_admin'))));
    await tester.pumpAndSettle();
    expect(find.textContaining('7 left this month'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'Which class has the lowest attendance?');
    await tester.tap(find.byIcon(Icons.send_rounded));
    await tester.pumpAndSettle();
    expect(posts.single.$1, '/ai/ask');
    expect(find.text('Class 5-A has the lowest attendance.'), findsOneWidget);
  });

  testWidgets('the floating Ask Vidya button opens a chat that keeps its answer when closed', (tester) async {
    tester.view.physicalSize = const Size(412 * 3, 892 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final signedIn = await api('school_admin');
    // The home screen asks for the profile again, so the server must give the permission too.
    final before = answers['/auth/me']!;
    answers['/auth/me'] = {...before as Map<String, Object>, 'permissions': ['reports.read']};
    addTearDown(() => answers['/auth/me'] = before);
    signedIn.me = {...?signedIn.me, 'permissions': ['reports.read']};
    await tester.pumpWidget(app(Shell(api: signedIn, onSignedOut: () {})));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Ask Vidya'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Which class has the lowest attendance?');
    await tester.tap(find.byIcon(Icons.send_rounded));
    await tester.pumpAndSettle();
    expect(find.text('Class 5-A has the lowest attendance.'), findsOneWidget);
    await tester.tap(find.byTooltip('Close'));
    await tester.pumpAndSettle();
    expect(find.text('Class 5-A has the lowest attendance.'), findsNothing);
    await tester.tap(find.byTooltip('Ask Vidya'));
    await tester.pumpAndSettle();
    expect(find.text('Class 5-A has the lowest attendance.'), findsOneWidget);
    // Take the shell down so its refresh timer stops.
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('a student leave is approved with a note', (tester) async {
    tester.view.physicalSize = const Size(412 * 3, 892 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(app(ApprovalsScreen(api: await api('school_admin'))));
    await tester.pumpAndSettle();
    expect(find.textContaining('Aarav Singh'), findsOneWidget);
    await tester.tap(find.text('Approve'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Get well soon');
    await tester.tap(find.text('Approve').last);
    await tester.pumpAndSettle();
    expect(posts.single.$1, '/leaves/l1/decide');
    expect(posts.single.$2, {'decision': 'approved', 'note': 'Get well soon'});
  });

  testWidgets('an invoice is opened from the list and a payment is collected', (tester) async {
    tester.view.physicalSize = const Size(412 * 3, 892 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final a = await api('school_admin');
    a.me = {...a.me!, 'permissions': ['fees.read', 'fees.collect']};
    await tester.pumpWidget(app(InvoicesScreen(api: a)));
    await tester.pumpAndSettle();
    expect(find.text('Billed'), findsOneWidget);
    expect(find.text('₹2.5K'), findsNWidgets(2)); // billed and balance
    await tester.tap(find.text('Diya Sharma'));
    await tester.pumpAndSettle();
    expect(find.text('Tuition fee'), findsOneWidget);
    expect(find.text('Concession'), findsNothing); // needs fees.write
    await tester.tap(find.text('Collect payment'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Record & print receipt'));
    await tester.pumpAndSettle();
    expect(posts.single.$1, '/fees/invoices/i1/payments');
    expect(posts.single.$2, {'amountPaise': 250000, 'method': 'cash'});
  });

  test('a teacher account is refused by the admin app', () async {
    final a = await api('school_admin');
    expect(a.me, isNotNull);
    final store = MemoryStore()..values.addAll({'vos.server': 'http://t.test', 'vos.token': 't'});
    final t = Api(store, server: 'http://t.test', client: MockClient((r) async => _json({'role': {'key': 'teacher'}})));
    await t.restore();
    expect(t.loadMe(), throwsA(isA<ApiException>()));
  });

  testWidgets('check-in sends where the phone is, with a name for the phone', (tester) async {
    final sent = <Object?>[];
    final a = Api(MemoryStore()..values['vos.token'] = 't', server: 'http://t.test', client: MockClient((r) async {
      if (r.method == 'POST') sent.add(jsonDecode(r.body));
      return http.Response(jsonEncode(r.method == 'POST' ? {'time': '08:05'} : {'enabled': true, 'checkOut': true, 'radiusM': 150, 'inTime': null, 'outTime': null, 'status': null}), 200, headers: {'content-type': 'application/json'});
    }));
    await a.restore();
    a.me = {'permissions': <String>[]};
    await tester.pumpWidget(MaterialApp(theme: buildTheme(Tk.light(Tk.defaultBrand)), home: GpsScreen(api: a, place: () async => {'lat': 25.1, 'lng': 82.9, 'accuracy': 8.0, 'mocked': false})));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Check in').last);
    await tester.pumpAndSettle();
    final body = sent.single as Map;
    expect(body['kind'], 'in');
    expect(body['lat'], 25.1);
    expect((body['deviceId'] as String).length, 32);
  });
}
