import 'package:flutter/material.dart';

import 'api.dart';
import 'screens/home.dart';
import 'screens/login.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final api = Api(SecureStore());
  try {
    await api.restore();
  } catch (_) {
    // A damaged key store must not stop the app: sign in again.
  }
  runApp(VidyaApp(api: api));
}

class VidyaApp extends StatefulWidget {
  const VidyaApp({super.key, required this.api});
  final Api api;

  @override
  State<VidyaApp> createState() => _VidyaAppState();
}

class _VidyaAppState extends State<VidyaApp> {
  final _nav = GlobalKey<NavigatorState>();
  late bool _in = widget.api.signedIn;

  @override
  void initState() {
    super.initState();
    widget.api.onSignedOut = _signedOut;
  }

  void _signedOut() {
    _nav.currentState?.popUntil((r) => r.isFirst);
    if (mounted) setState(() => _in = false);
  }

  ThemeData _theme(Brightness b) => ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF2D5BFF), brightness: b),
        useMaterial3: true,
      );

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'VidyaOS',
        navigatorKey: _nav,
        theme: _theme(Brightness.light),
        darkTheme: _theme(Brightness.dark),
        home: _in
            ? HomeScreen(api: widget.api, onSignedOut: _signedOut)
            : LoginScreen(api: widget.api, onSignedIn: () => setState(() => _in = true)),
      );
}
