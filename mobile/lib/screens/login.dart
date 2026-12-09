import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

/// Sign-in, laid out like the web app's sign-in page on a phone.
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
  bool _show = false;
  int _length = 6;
  int _cooldown = 0;
  Timer? _timer;
  String? _error;
  String? _info;
  List<Json>? _profiles;

  @override
  void dispose() {
    _timer?.cancel();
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
        setState(() => _profiles = profiles);
    }
  }

  Future<void> _sendCode() async {
    final devCode = await widget.api.requestOtp(_id.text.trim());
    if (!mounted) return;
    setState(() {
      _codeSent = true;
      _length = devCode?.length ?? 6;
      _code.clear();
      _cooldown = 30;
      _info = devCode == null ? null : devCode;
    });
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted || _cooldown <= 1) {
        t.cancel();
      }
      if (mounted) setState(() => _cooldown = _cooldown > 0 ? _cooldown - 1 : 0);
    });
  }

  void _mode(bool otp) => setState(() {
        _otp = otp;
        _codeSent = false;
        _error = null;
        _info = null;
      });

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final needCode = _otp && !_codeSent;
    final top = MediaQuery.paddingOf(context).top;

    final Widget form;
    if (_profiles != null) {
      form = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Choose a school', style: display(18, weight: 700, color: t.text)),
        const SizedBox(height: 4),
        Text('Your number is linked to more than one school.', style: inter(12.5, color: t.text2, height: 1.4)),
        const SizedBox(height: 12),
        if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Note(_error!, tone: Tone.bad)),
        ItemList([
          for (final p in _profiles!)
            Item(
              leading: const Icon(Icons.verified_user_outlined),
              title: '${p['schoolName'] ?? 'Ethersoftex platform'}',
              subtitle: '${p['role'] ?? ''}${p['name'] != null ? ' · ${p['name']}' : ''}',
              onTap: _busy ? null : () => _run(() => _signIn(schoolId: p['schoolId'] as String?)),
            ),
        ]),
        TextButton(onPressed: () => setState(() => _profiles = null), child: const Text('Back to sign in')),
      ]);
    } else {
      form = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Welcome back', style: display(26, weight: 750, color: t.text, spacing: -0.8)),
        const SizedBox(height: 4),
        Text('Sign in with your password, or with an OTP on your mobile.', style: inter(13.75, color: t.text2)),
        const SizedBox(height: 16),
        Segmented(
          value: _otp ? 1 : 0,
          labels: const ['Password', 'Mobile OTP'],
          icons: const [Icons.key_rounded, Icons.smartphone_rounded],
          onChanged: (i) => _mode(i == 1),
        ),
        if (_error != null) Padding(padding: const EdgeInsets.only(top: 16), child: Note(_error!, tone: Tone.bad)),
        const SizedBox(height: 16),
        _Label(_otp ? 'Mobile number' : 'Email or mobile number'),
        TextField(
          controller: _id,
          keyboardType: _otp ? TextInputType.phone : TextInputType.emailAddress,
          autocorrect: false,
          enabled: !_codeSent,
          style: inter(16, color: t.text),
          decoration: InputDecoration(
            hintText: _otp ? '98765 43210' : 'you@school.edu.in',
            prefixIcon: _otp ? Icon(Icons.phone_outlined, size: 16, color: t.text3) : null,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
          ),
        ),
        if (_otp && !_codeSent) Padding(padding: const EdgeInsets.only(top: 6), child: Text('We will send a one-time code by SMS.', style: inter(12, color: t.text3, height: 1.4))),
        const SizedBox(height: 12),
        if (!_otp) ...[
          const _Label('Password'),
          TextField(
            controller: _pw,
            obscureText: !_show,
            style: inter(16, color: t.text),
            onSubmitted: (_) => _run(_signIn),
            decoration: InputDecoration(
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
              suffixIcon: IconButton(
                tooltip: _show ? 'Hide password' : 'Show password',
                icon: Icon(_show ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 17, color: t.text3),
                onPressed: () => setState(() => _show = !_show),
              ),
            ),
          ),
          const SizedBox(height: 16),
        ],
        if (_otp && _codeSent) ...[
          Text('Enter the code sent to ${_id.text.trim()}.', style: inter(12.5, color: t.text2, height: 1.4)),
          if (_info != null) Padding(padding: const EdgeInsets.only(top: 10), child: Note('SMS is not connected on this server. Your code is $_info.', title: 'Demo mode')),
          const SizedBox(height: 12),
          _OtpBoxes(controller: _code, length: _length, onChanged: () => setState(() {})),
          const SizedBox(height: 16),
        ],
        GradientButton(
          label: needCode ? 'Send OTP' : (_otp ? 'Verify & sign in' : 'Sign in'),
          busy: _busy,
          onPressed: _otp && _codeSent && _code.text.length < _length ? null : () => _run(needCode ? _sendCode : _signIn),
        ),
        if (_otp && _codeSent) ...[
          const SizedBox(height: 4),
          TextButton(
            onPressed: _cooldown > 0 || _busy ? null : () => _run(_sendCode),
            child: Text(_cooldown > 0 ? 'Resend OTP in ${_cooldown}s' : 'Resend OTP'),
          ),
          TextButton(onPressed: () => setState(() => _codeSent = false), child: const Text('Change number')),
        ],
      ]);
    }

    return Scaffold(
      backgroundColor: t.surface,
      body: Column(children: [
        Expanded(
          child: ListView(padding: EdgeInsets.fromLTRB(20, top + 40, 20, 20), children: [
            Align(
              alignment: Alignment.centerLeft,
              child: Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: Image.asset('assets/brand/logo-full.png', height: 66, errorBuilder: (_, __, ___) => const SizedBox(height: 66)),
              ),
            ),
            form,
          ]),
        ),
        Padding(
          padding: EdgeInsets.fromLTRB(16, 0, 16, 20 + MediaQuery.paddingOf(context).bottom),
          child: Text('© ${DateTime.now().year} Ethersoftex Pvt Ltd · Varanasi · Lucknow · +91 91707 04141',
              textAlign: TextAlign.center, style: inter(12, color: t.text3, height: 1.4)),
        ),
      ]),
    );
  }
}

class _Label extends StatelessWidget {
  const _Label(this.text);
  final String text;
  @override
  Widget build(BuildContext context) =>
      Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(text, style: inter(12.5, weight: 600, color: Tk.of(context).text, height: 1.3)));
}

/// The code boxes. One hidden field takes the typing and pasting; the boxes only show it.
class _OtpBoxes extends StatefulWidget {
  const _OtpBoxes({required this.controller, required this.length, required this.onChanged});
  final TextEditingController controller;
  final int length;
  final VoidCallback onChanged;
  @override
  State<_OtpBoxes> createState() => _OtpBoxesState();
}

class _OtpBoxesState extends State<_OtpBoxes> {
  final _focus = FocusNode();
  @override
  void dispose() {
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final v = widget.controller.text;
    return GestureDetector(
      onTap: () => _focus.requestFocus(),
      child: Stack(children: [
        ListenableBuilder(
          listenable: Listenable.merge([widget.controller, _focus]),
          builder: (_, __) {
            final text = widget.controller.text;
            return Row(children: [
              for (var i = 0; i < widget.length; i++) ...[
                if (i > 0) const SizedBox(width: 8),
                Expanded(
                  child: Container(
                    height: 50,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: t.surface,
                      borderRadius: BorderRadius.circular(Tk.rSm),
                      border: Border.all(color: _focus.hasFocus && i == text.length.clamp(0, widget.length - 1) ? t.brand : t.borderStrong, width: _focus.hasFocus && i == text.length ? 1.6 : 1),
                    ),
                    child: Text(i < text.length ? text[i] : '', style: inter(20, weight: 700, color: t.text, height: 1.2)),
                  ),
                ),
              ],
            ]);
          },
        ),
        Positioned.fill(
          child: Opacity(
            opacity: 0,
            child: TextField(
              controller: widget.controller,
              focusNode: _focus,
              autofocus: true,
              keyboardType: TextInputType.number,
              autofillHints: const [AutofillHints.oneTimeCode],
              inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(widget.length)],
              onChanged: (_) => widget.onChanged(),
              showCursor: false,
              enableInteractiveSelection: false,
            ),
          ),
        ),
        if (v.isEmpty) const SizedBox.shrink(),
      ]),
    );
  }
}
