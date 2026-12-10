import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../config.dart';
import '../theme.dart';
import '../ui.dart';

/// The app has its own menu and bottom bar, so the web app's are hidden inside it.
const _hideWebChrome = '''
(function () {
  if (document.getElementById('vos-app-css')) return;
  var s = document.createElement('style');
  s.id = 'vos-app-css';
  s.textContent = '.ask-fab,.m-tabs,.m-menu-overlay,.m-header h1{display:none!important}.m-content{padding-bottom:48px!important}';
  document.head.appendChild(s);
})();
''';

/// Signs the web pages out of this phone. Called when the app signs out, so the next
/// person does not find the last one's web session.
Future<void> forgetWebSession() async {
  try {
    await WebViewCookieManager().clearCookies();
    final c = WebViewController();
    await c.clearLocalStorage();
    await c.clearCache();
  } catch (_) {
    // No web view on this platform (tests).
  }
}

/// A screen of the web app that has no native version yet, shown inside the app.
/// The web app keeps its own sign-in, so it asks once on each phone.
class WebScreen extends StatefulWidget {
  const WebScreen({super.key, required this.title, required this.path});
  final String title;
  final String path;

  @override
  State<WebScreen> createState() => _WebScreenState();
}

class _WebScreenState extends State<WebScreen> {
  late final WebViewController _web;
  late final Uri _start = Uri.parse('$webUrl${widget.path}');
  int _progress = 0;
  bool _failed = false;
  bool _canGoBack = false;

  @override
  void initState() {
    super.initState();
    _web = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(NavigationDelegate(
        onNavigationRequest: (r) {
          final uri = Uri.parse(r.url);
          if (uri.host == _start.host) return NavigationDecision.navigate;
          launchUrl(uri, mode: LaunchMode.externalApplication);
          return NavigationDecision.prevent;
        },
        onProgress: (p) {
          if (mounted) setState(() => _progress = p);
        },
        onPageStarted: (_) {
          if (mounted) setState(() => _failed = false);
        },
        onPageFinished: (_) => _web.runJavaScript(_hideWebChrome),
        onUrlChange: (_) async {
          final back = await _web.canGoBack();
          if (mounted && back != _canGoBack) setState(() => _canGoBack = back);
        },
        onWebResourceError: (e) {
          if ((e.isForMainFrame ?? false) && mounted) setState(() => _failed = true);
        },
      ))
      ..loadRequest(_start);
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return PopScope(
      canPop: !_canGoBack,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _web.goBack();
      },
      child: Scaffold(
        backgroundColor: t.bg,
        body: Column(children: [
          PageHeader(title: widget.title, actions: [
            IconButton(tooltip: 'Reload', icon: Icon(Icons.refresh_rounded, color: t.text2), onPressed: () => _web.reload()),
            IconButton(
              tooltip: 'Open in browser',
              icon: Icon(Icons.open_in_new_rounded, color: t.text2),
              onPressed: () => launchUrl(_start, mode: LaunchMode.externalApplication),
            ),
          ]),
          if (_progress < 100 && !_failed) LinearProgressIndicator(value: _progress / 100, minHeight: 2),
          Expanded(
            child: _failed
                ? Center(
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Text('Could not open this page. Check the internet connection.', textAlign: TextAlign.center, style: inter(13.5, color: t.text2)),
                      const SizedBox(height: 12),
                      FilledButton(onPressed: () => _web.loadRequest(_start), child: const Text('Try again')),
                    ]),
                  )
                : WebViewWidget(controller: _web),
          ),
        ]),
      ),
    );
  }
}
