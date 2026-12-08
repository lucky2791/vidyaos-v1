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
  final _id = TextEditingController();
  final _pw = TextEditingController();
  final _code = TextEditingController();
  bool _otp = false;
  bool _codeSent = false;
  bool _busy = false;
  String? _error;
  String? _info;

  @override
  void dispose() {
    for (final c in [_id, _pw, _code]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _run(Future<void> Function() work) async {
    if (_id.text.trim().isEmpty) {
      setState(() => _error = 'Enter your ${_otp ? 'mobile number' : 'phone or email'}.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await work();
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _signIn({String? schoolId}) async {
    final api = widget.api;
    final r = _otp
        ? await api.verifyOtp(_id.text.trim(), _code.text.trim(), schoolId: schoolId)
        : await api.login(_id.text.trim(), _pw.text, schoolId: schoolId);
    if (!mounted) return;
    switch (r) {
      case LoggedIn():
        widget.onSignedIn();
      case ChooseSchool(:final profiles):
        final pick = await showDialog<String>(
          context: context,
          builder: (c) => SimpleDialog(
            title: const Text('Choose school'),
            children: [
              for (final p in profiles)
                SimpleDialogOption(
                  onPressed: () => Navigator.pop(c, p['schoolId'] as String?),
                  child: Text('${p['schoolName']}'),
                ),
            ],
          ),
        );
        if (pick != null) await _signIn(schoolId: pick);
    }
  }

  Future<void> _sendCode() async {
    final devCode = await widget.api.requestOtp(_id.text.trim());
    if (!mounted) return;
    setState(() {
      _codeSent = true;
      _info = devCode == null ? 'We sent a code to your mobile.' : 'Test server code: $devCode';
    });
  }

  @override
  Widget build(BuildContext context) {
    final needCode = _otp && !_codeSent;
    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          const SizedBox(height: 24),
          Text('VidyaOS', style: Theme.of(context).textTheme.headlineMedium),
          const Text('Parent app'),
          const SizedBox(height: 24),
          SegmentedButton<bool>(
            segments: const [
              ButtonSegment(value: false, label: Text('Password')),
              ButtonSegment(value: true, label: Text('OTP')),
            ],
            selected: {_otp},
            onSelectionChanged: (s) => setState(() {
              _otp = s.first;
              _codeSent = false;
              _error = null;
              _info = null;
            }),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _id,
            keyboardType: _otp ? TextInputType.phone : TextInputType.emailAddress,
            autocorrect: false,
            decoration: InputDecoration(labelText: _otp ? 'Mobile number' : 'Phone or email'),
          ),
          const SizedBox(height: 12),
          if (!_otp)
            TextField(controller: _pw, obscureText: true, decoration: const InputDecoration(labelText: 'Password')),
          if (_otp && _codeSent)
            TextField(
              controller: _code,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Code'),
            ),
          if (_info != null && _otp) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_info!)),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: _busy ? null : () => _run(needCode ? _sendCode : _signIn),
            child: _busy
                ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : Text(needCode ? 'Send code' : 'Sign in'),
          ),
        ]),
      ),
    );
  }
}
