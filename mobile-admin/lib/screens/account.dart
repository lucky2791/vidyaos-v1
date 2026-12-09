import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

/// "My account": who is signed in, light/dark, password and sign out.
class AccountScreen extends StatefulWidget {
  const AccountScreen({super.key, required this.api, required this.onSignedOut});
  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends State<AccountScreen> {
  Future<void> _changePassword() async {
    final sent = await askForm(
      context,
      title: 'Change password',
      action: 'Change and sign out',
      fields: const [
        Field('current', 'Current password (empty if you sign in with OTP)', required: false, secret: true),
        Field('next', 'New password', secret: true),
      ],
      send: (v) => widget.api.post('/auth/password', v),
    );
    if (!sent || !mounted) return;
    say(context, 'Password changed. Sign in with the new one.');
    await widget.api.forget();
    widget.onSignedOut();
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final me = widget.api.me;
    final user = (me?['user'] as Map?) ?? const {};
    final name = '${user['name'] ?? ''}';
    final school = (me?['school'] as Map?)?['name'];
    final contact = [user['phone'], user['email']].where((v) => v != null && '$v'.isNotEmpty).join(' · ');

    return Scaffold(
      backgroundColor: t.bg,
      body: Column(children: [
        const PageHeader(title: 'My account'),
        Expanded(
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 40), children: [
            Surface(
              child: Row(children: [
                Avatar(name, size: 56),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(name, style: display(17, weight: 750, color: t.text, height: 1.3)),
                    Text('${(me?['role'] as Map?)?['name'] ?? 'School admin'}${school != null ? ' · $school' : ''}', style: inter(12.5, color: t.text2, height: 1.4)),
                    if (contact.isNotEmpty) Text(contact, style: inter(12.5, color: t.text3, height: 1.4)),
                  ]),
                ),
              ]),
            ),
            const Heading('Appearance'),
            ValueListenableBuilder<ThemeMode>(
              valueListenable: themeMode,
              builder: (_, mode, __) => Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(color: t.surface3, borderRadius: BorderRadius.circular(10)),
                child: Row(children: [
                  for (final (label, m) in const [('System', ThemeMode.system), ('Light', ThemeMode.light), ('Dark', ThemeMode.dark)])
                    Expanded(
                      child: GestureDetector(
                        onTap: () {
                          themeMode.value = m;
                          widget.api.store.write('vos.theme', m == ThemeMode.system ? null : m.name);
                        },
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 140),
                          height: 36,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: mode == m ? t.surface : Colors.transparent,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: mode == m ? t.border : Colors.transparent),
                            boxShadow: mode == m ? t.shadowSm : null,
                          ),
                          child: Text(label, style: inter(12.5, weight: 600, color: mode == m ? t.text : t.text2, height: 1.2)),
                        ),
                      ),
                    ),
                ]),
              ),
            ),
            const Heading('Security'),
            Item(title: 'Change password', subtitle: 'You will be signed out after changing it', leading: const Icon(Icons.key_rounded), onTap: _changePassword),
            const Heading('Session'),
            Item(
              title: 'Sign out',
              leading: Icon(Icons.logout_rounded, color: t.bad),
              onTap: () async {
                await widget.api.signOut();
                widget.onSignedOut();
              },
            ),
          ]),
        ),
      ]),
    );
  }
}
