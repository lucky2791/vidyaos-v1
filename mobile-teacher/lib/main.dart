import 'package:flutter/material.dart';

import 'api.dart';
import 'screens/login.dart';
import 'screens/web.dart';
import 'shell.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final api = Api(SecureStore());
  try {
    await api.restore();
  } catch (_) {
    // A damaged key store must not stop the app: sign in again.
  }
  await restoreTheme(api.store);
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
    forgetWebSession();
    _nav.currentState?.popUntil((r) => r.isFirst);
    brandColor.value = Tk.defaultBrand;
    if (mounted) setState(() => _in = false);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: Listenable.merge([brandColor, themeMode]),
        builder: (context, _) => MaterialApp(
          title: 'VidyaOS',
          debugShowCheckedModeBanner: false,
          navigatorKey: _nav,
          themeMode: themeMode.value,
          theme: buildTheme(Tk.light(brandColor.value)),
          darkTheme: buildTheme(Tk.night(brandColor.value)),
          home: _in
              ? Shell(api: widget.api, onSignedOut: _signedOut)
              : LoginScreen(api: widget.api, onSignedIn: () => setState(() => _in = true)),
        ),
      );
}
