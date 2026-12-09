import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vidyaos_parent/screens/login.dart';
import 'package:vidyaos_parent/shell.dart';
import 'package:vidyaos_parent/theme.dart';

import 'fake_server.dart';

/// Takes pictures of the main screens (run with --update-goldens) so they can be
/// compared with the web app on a phone.
Future<void> font(String family, String path) async {
  final bytes = File(path).readAsBytesSync();
  await (FontLoader(family)..addFont(Future.value(ByteData.view(bytes.buffer)))).load();
}

void main() {
  final server = FakeServer();
  setUpAll(() async {
    await font('Inter', 'assets/fonts/Inter.ttf');
    await font('PlusJakartaSans', 'assets/fonts/PlusJakartaSans.ttf');
    await font('MaterialIcons', 'D:/dev/vidyaos-tools/flutter/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf');
  });

  void phone(WidgetTester tester) {
    tester.view.physicalSize = const Size(390 * 2, 844 * 2);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.reset);
  }

  Widget app(Widget home, {bool dark = false}) => MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: buildTheme(Tk.light(Tk.defaultBrand)),
        darkTheme: buildTheme(Tk.night(Tk.defaultBrand)),
        themeMode: dark ? ThemeMode.dark : ThemeMode.light,
        home: home,
      );

  Future<void> shot(WidgetTester tester, String name) async {
    await tester.pumpAndSettle();
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/$name.png'));
  }

  testWidgets('pictures', skip: !Platform.environment.containsKey('VOS_PICTURES'), (tester) async {
    phone(tester);
    final api = await server.signedIn();
    await tester.pumpWidget(app(Shell(api: api, onSignedOut: () {})));
    await shot(tester, 'home');

    await tester.drag(find.byType(ListView).first, const Offset(0, -700));
    await shot(tester, 'home-scrolled');

    await tester.tapAt(const Offset(195, 785));
    await shot(tester, 'menu');
    await tester.tapAt(const Offset(195, 785));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Fees').last);
    await shot(tester, 'fees');
    await tester.tap(find.text('Attendance').last);
    await shot(tester, 'attendance');

    await tester.tap(find.text('Home').last);
    await tester.pumpAndSettle();
    await tester.tapAt(const Offset(195, 785));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Homework').last);
    await shot(tester, 'homework');
    await tester.tapAt(const Offset(195, 785));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Messages').last);
    await shot(tester, 'messages');
    await tester.tapAt(const Offset(195, 785));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pickup pass').last);
    await shot(tester, 'pickup');
    await tester.tapAt(const Offset(195, 785));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Sunil Maurya'));
    await shot(tester, 'account');

    await tester.pumpWidget(app(Shell(api: api, onSignedOut: () {}), dark: true));
    await shot(tester, 'home-dark');

    await tester.pumpWidget(app(LoginScreen(api: api, onSignedIn: () {})));
    await shot(tester, 'login');
  });
}
