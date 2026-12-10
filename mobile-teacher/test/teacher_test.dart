import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:vidyaos_teacher/api.dart';
import 'package:vidyaos_teacher/screens/classroom.dart';
import 'package:vidyaos_teacher/screens/home.dart';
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
    '/homework/sections': [
      {'id': 's1', 'label': 'Class 5-A'},
    ],
    '/homework': {
      'items': [
        {
          'id': 'h1', 'sectionId': 's1', 'sectionLabel': 'Class 5-A', 'subject': 'Maths', 'title': 'Fractions sheet', 'details': 'Do Q1-5',
          'dueDate': '2026-12-20T00:00:00.000Z', 'createdBy': 'u1', 'author': 'Priya Verma', 'editedAt': '2026-12-10T05:00:00.000Z',
          'files': [
            {'id': 'f1', 'name': 'sheet.pdf', 'mime': 'application/pdf', 'sizeBytes': 1200},
          ],
        },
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

  testWidgets('homework shows its file and Edited, and saving a change sends a PUT', (tester) async {
    tester.view.physicalSize = const Size(412 * 3, 892 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final a = await api();
    await tester.pumpWidget(app(HomeworkScreen(api: a)));
    await tester.pumpAndSettle();
    expect(find.text('sheet.pdf'), findsOneWidget);
    expect(find.textContaining('Edited'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.edit_outlined));
    await tester.pumpAndSettle();
    expect(find.text('Change homework'), findsOneWidget);
    expect(find.text('Add a photo'), findsOneWidget);
    await tester.tap(find.text('Save changes'));
    await tester.pumpAndSettle();

    final (path, body) = puts.single;
    expect(path, '/homework/h1');
    expect((body as Map)['title'], 'Fractions sheet');
    expect(body['dueDate'], '2026-12-20');
    expect(body['sectionId'], 's1');
  });

  test('the menu gives a teacher the same screens as the web menu', () async {
    final a = await api();
    a.me = {...a.me!, 'permissions': [
      'dashboard.read', 'academics.read', 'students.read', 'attendance.read', 'attendance.mark', 'circulars.read', 'homework.write',
      'leave.decide', 'marks.enter', 'messages.use', 'pickup.verify', 'sports.manage',
    ]};
    expect(features.where((f) => f.allowed(a)).map((f) => f.label).toList(), [
      'My class', 'Students', 'Attendance', 'Timetable', 'Homework', 'Exams & marks', 'Academic desk', 'Leave requests',
      'Circulars', 'Notice to parents', 'Messages', 'Parent services', 'Pickup check', 'Sports & clubs', 'Reports',
      'Staff leave', 'Check in', 'Salary', 'Staff desk', 'Classes & calendar',
    ]);
  });

  test('a parent account is refused by the teacher app', () async {
    final store = MemoryStore()..values.addAll({'vos.server': 'http://t.test', 'vos.token': 't'});
    final a = Api(store, server: 'http://t.test', client: MockClient((r) async => _json({'role': {'key': 'parent'}})));
    await a.restore();
    expect(a.loadMe(), throwsA(isA<ApiException>()));
  });
}
