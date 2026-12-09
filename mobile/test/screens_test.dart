import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vidyaos_mobile/screens/contact.dart';
import 'package:vidyaos_mobile/screens/extras.dart';
import 'package:vidyaos_mobile/screens/home.dart';
import 'package:vidyaos_mobile/screens/school.dart';
import 'package:vidyaos_mobile/theme.dart';

import 'fake_server.dart';

/// A narrow phone, tall enough that lists build every row.
void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(360, 6000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

Future<void> show(WidgetTester tester, Widget screen) async {
  await tester.pumpWidget(MaterialApp(theme: buildTheme(Tk.light(Tk.defaultBrand)), home: screen));
  await tester.pumpAndSettle();
}

void main() {
  final server = FakeServer();

  testWidgets('home shows the child and every feature', (tester) async {
    phone(tester);
    final api = await server.signedIn();
    await show(tester, HomeScreen(api: api, onSignedOut: () {}));

    expect(find.textContaining(server.children.first['firstName'] as String), findsWidgets);
    // The quick links; every other screen is in the menu.
    for (final label in ['Attendance', 'Fees', 'Leave', 'Ask teacher', 'Latest from school']) {
      expect(find.text(label), findsWidgets, reason: label);
    }
  });

  // Every screen, for every child (one child has data, the other has empty lists).
  for (var i = 0; i < server.children.length; i++) {
    for (final f in features) {
      testWidgets('child ${i + 1}: ${f.label} opens with the server\'s data', (tester) async {
        phone(tester);
        final api = await server.signedIn();
        await show(tester, f.page(api, server.children[i]));

        expect(tester.takeException(), isNull);
        expect(find.text('Try again'), findsNothing, reason: 'loading failed');
        expect(find.byType(CircularProgressIndicator), findsNothing);
      });
    }
  }

  testWidgets('notifications and a circular open', (tester) async {
    phone(tester);
    final api = await server.signedIn();
    await show(tester, NotificationsScreen(api: api));
    expect(find.text('Try again'), findsNothing);

    final circular = (server.answers['/circulars'] as Map)['items'][0] as Map;
    await show(tester, CircularScreen(key: const Key('c'), api: api, id: circular['id'] as String));
    expect(find.text(circular['title'] as String), findsOneWidget);
  });

  testWidgets('asking for leave sends the days and the reason', (tester) async {
    phone(tester);
    final api = await server.signedIn();
    final child = server.children.first;
    server.posts.clear();
    await show(tester, LeaveScreen(api: api, child: child));

    await tester.tap(find.text('Ask for leave'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();
    expect(find.text('Please fill in: Reason'), findsOneWidget);

    await tester.enterText(find.byType(TextField).last, 'Fever');
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();

    final (path, body) = server.posts.single;
    expect(path, '/parent/children/${child['id']}/leaves');
    expect(body['reason'], 'Fever');
    expect(body['fromDate'], matches(r'^\d{4}-\d{2}-\d{2}$'));
  });

  testWidgets('a message is sent to the class teacher', (tester) async {
    phone(tester);
    final api = await server.signedIn();
    server.posts.clear();
    await show(tester, MessagesScreen(api: api, child: server.children.first));

    await tester.enterText(find.byType(TextField), 'Namaste');
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();

    expect(server.posts.single.$2, {'body': 'Namaste'});
  });

  testWidgets('a store order lists the chosen items', (tester) async {
    phone(tester);
    final api = await server.signedIn();
    server.posts.clear();
    await show(tester, StoreScreen(api: api, child: server.children.first));

    await tester.tap(find.byTooltip('More').first);
    await tester.tap(find.byTooltip('More').first);
    await tester.pump();
    await tester.tap(find.textContaining('Place order'));
    await tester.pumpAndSettle();

    final lines = server.posts.single.$2['lines'] as List;
    expect(lines.single['qty'], 2);
  });
}
