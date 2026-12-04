import 'package:flutter/material.dart';

import '../api.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, required this.api, required this.onSignedIn});
  final Api api;
  final VoidCallback onSignedIn;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  late final _base = TextEditingController(text: widget.api.baseUrl);
  final _id = TextEditingController();
  final _pw = TextEditingController();
  bool _busy = false;
  String? _error;

  Future<void> _go({String? schoolId}) async {
    setState(() { _busy = true; _error = null; });
    try {
      final r = await widget.api.login(_base.text, _id.text.trim(), _pw.text, schoolId: schoolId);
      if (!mounted) return;
      switch (r) {
        case LoggedIn():
          widget.onSignedIn();
        case ChooseSchool(:final profiles):
          final pick = await showDialog<String>(
            context: context,
            builder: (c) => SimpleDialog(
              title: const Text('Choose school'),
              children: [for (final p in profiles) SimpleDialogOption(onPressed: () => Navigator.pop(c, p['schoolId'] as String?), child: Text('${p['schoolName']}'))],
            ),
          );
          if (pick != null) await _go(schoolId: pick);
        case NeedsCode():
          setState(() => _error = 'This account needs a second sign-in step, which the app does not support yet. Use the web app.');
      }
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } catch (_) {
      setState(() => _error = 'Could not reach the school. Check the address and your internet.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          const SizedBox(height: 32),
          Text('VidyaOS', style: Theme.of(context).textTheme.headlineMedium),
          const SizedBox(height: 24),
          TextField(controller: _base, keyboardType: TextInputType.url, decoration: const InputDecoration(labelText: 'School address', hintText: 'https://your-school.example.com')),
          const SizedBox(height: 12),
          TextField(controller: _id, decoration: const InputDecoration(labelText: 'Phone or email')),
          const SizedBox(height: 12),
          TextField(controller: _pw, obscureText: true, decoration: const InputDecoration(labelText: 'Password')),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy ? null : _go, child: _busy ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Sign in')),
        ]),
      ),
    );
  }
}
