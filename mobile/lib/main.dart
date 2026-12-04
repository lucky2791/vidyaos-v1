import 'package:flutter/material.dart';

import 'api.dart';
import 'screens/home.dart';
import 'screens/login.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(VidyaApp(api: await Api.load()));
}

class VidyaApp extends StatefulWidget {
  const VidyaApp({super.key, required this.api});
  final Api api;

  @override
  State<VidyaApp> createState() => _VidyaAppState();
}

class _VidyaAppState extends State<VidyaApp> {
  late bool _in = widget.api.signedIn;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'VidyaOS',
      theme: ThemeData(colorSchemeSeed: const Color(0xFF2D5BFF), useMaterial3: true),
      home: _in
          ? HomeScreen(api: widget.api, onSignedOut: () => setState(() => _in = false))
          : LoginScreen(api: widget.api, onSignedIn: () => setState(() => _in = true)),
    );
  }
}
