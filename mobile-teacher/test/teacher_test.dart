import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:vidyaos_teacher/api.dart';
import 'package:vidyaos_teacher/screens/classroom.dart';
import 'package:vidyaos_teacher/screens/marks.dart';
import 'package:vidyaos_teacher/theme.dart';

http.Response _json(Object body) => http.Response.bytes(utf8.encode(jsonEncode(body)), 200, headers: {'content-type': 'application/json; charset=utf-8'});

void main() {
  final puts = <(String, Object?)>[];
  final answers = <String, Object>{
    '/auth/me': {'role': {'key': 'teacher', 'name': 'Class Teacher'}, 'user': {'id': 'u1', 'name': 'Priya Verma'}, 'school': {'name': 'KVP'}, 'settings': {}},
    '/attendance/roster': {
      'date': '2026-12-09', 'today': '2026-12-09', 'section': {'id': 's1', 'name': 'A', 'className': 'Class 5'}, 'holiday': null, 'canEdit': true, 'editBlockedReason': null,
      'students': [
        {'id': 'a', 'firstName': 'Aarav', 'lastName': 'Singh', 'rollNo': 1, 'status': null},
        {'id': 'b', 'firstName': 'Ananya', 'lastName': 'Rai', 'rollNo': 2, 'status': null},
      ],
    },
    '/exams/papers/p1/marks': {
      'students': [
        {'id': 'a', 'firstName': 'Aarav', 'lastName': 'Singh', 'rollNo': 1, 'marks': null, 'absent': false},
        {'id': 'b', 'firstName': 'Ananya', 'lastName': 'Rai', 'rollNo': 2, 'marks': 18, 'absent': false},
      ],
    },
  };

  Future<Api> api() async {
    final store = MemoryStore()..values.addAll({'vos.server': 'http://t.test', 'vos.token': 't', 'vos.refresh': 'r'});
    final a = Api(store, server: 'http://t.test', client: MockClient((r) async {
      final path = r.url.path.replaceFirst('/api', '');
      if (r.method == 'PUT') {
        puts.add((path, jsonDecode(r.body)));
        return _json({'saved': 2});
      }
      final body = answers[path];
      return body == null ? http.Response('{"error":{"message":"none"}}', 404) : _json(body);
    }));
    await a.restore();
    await a.loadMe();
    return a;
  }

  Widget app(Widget home) => MaterialApp(theme: buildTheme(Tk.light(Tk.defaultBrand)), home: home);

  setUp(puts.clear);

  testWidgets('attendance is saved with the marks the teacher chose', (tester) async {
    tester.view.physicalSize = const Size(412 * 3, 892 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final a = await api();
    await tester.pumpWidget(app(RosterScreen(api: a, sectionId: 's1', title: 'Class 5-A', date: '2026-12-09')));
    await tester.pumpAndSettle();
    expect(find.text('Aarav Singh'), findsOneWidget);

    await tester.tap(find.text('A').first);
    await tester.pump();
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    final (path, body) = puts.single;
    expect(path, '/attendance');
    final entries = ((body as Map)['entries'] as List).cast<Map>();
    expect(entries.map((e) => e['status']).toList(), ['A', 'P']);
  });

  testWidgets('marks are sent, and an out-of-range mark is refused', (tester) async {
    tester.view.physicalSize = const Size(412 * 3, 892 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final a = await api();
    await tester.pumpWidget(app(MarkSheetScreen(
      api: a,
      locked: false,
      sheet: {'paperId': 'p1', 'sectionId': 's1', 'sectionLabel': '5-A', 'subject': 'Maths', 'maxMarks': 20},
    )));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, '25');
    await tester.tap(find.text('Save marks'));
    await tester.pumpAndSettle();
    expect(puts, isEmpty);
    await tester.pump(const Duration(seconds: 6)); // the warning goes away
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, '17.5');
    await tester.tap(find.text('Save marks'));
    await tester.pumpAndSettle();
    final entries = (((puts.single.$2) as Map)['entries'] as List).cast<Map>();
    expect(entries.first['marks'], 17.5);
    expect(entries.last['marks'], 18);
  });

  test('a parent account is refused by the teacher app', () async {
    final store = MemoryStore()..values.addAll({'vos.server': 'http://t.test', 'vos.token': 't'});
    final a = Api(store, server: 'http://t.test', client: MockClient((r) async => _json({'role': {'key': 'parent'}})));
    await a.restore();
    expect(a.loadMe(), throwsA(isA<ApiException>()));
  });
}
