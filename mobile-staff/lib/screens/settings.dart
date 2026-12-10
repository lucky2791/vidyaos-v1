import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:printing/printing.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../config.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// School settings and the VidyaOS plan, as the web app shows them on a phone.

const _gap = SizedBox(height: 10);

const _colours = {
  '#2D5BFF': 'Blue', '#1E63F0': 'Royal blue', '#4F46E5': 'Indigo', '#7048E8': 'Purple', '#C2255C': 'Pink', '#C92A2A': 'Red',
  '#D9480F': 'Orange', '#E67700': 'Amber', '#2F9E44': 'Green', '#0C8599': 'Teal', '#1971C2': 'Sky', '#343A40': 'Charcoal',
};

Color _hex(String v) => Color(0xFF000000 | (int.tryParse(v.replaceFirst('#', ''), radix: 16) ?? 0x2D5BFF));

/// The school colour: the common ones as dots, any other typed as #RRGGBB.
Widget _colourField(BuildContext context, TextEditingController c, void Function() changed) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Wrap(spacing: 8, runSpacing: 8, children: [
        for (final e in _colours.entries)
          Tooltip(
            message: e.value,
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: () {
                c.text = e.key;
                changed();
              },
              child: Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(color: _hex(e.key), shape: BoxShape.circle, border: Border.all(width: 3, color: c.text.toUpperCase() == e.key ? Tk.of(context).text : Colors.transparent)),
              ),
            ),
          ),
      ]),
      _gap,
      TextField(controller: c, onChanged: (_) => changed(), style: inter(16, color: Tk.of(context).text), decoration: const InputDecoration(hintText: '#RRGGBB')),
    ]);

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, required this.api});
  final Api api;
  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  String _tab = 'preferences';
  /// Preferences changed on screen and not yet saved.
  final _draft = <String, Object?>{};
  final _boxes = <String, TextEditingController>{};
  Api get api => widget.api;
  bool get _write => api.can('settings.write');

  @override
  void dispose() {
    for (final c in _boxes.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _box(String key, Object? value) => _boxes.putIfAbsent(key, () => TextEditingController(text: '${value ?? ''}'));

  void _forget() {
    _draft.clear();
    for (final c in _boxes.values) {
      c.dispose();
    }
    _boxes.clear();
  }

  Future<Json> _load() async => switch (_tab) {
        'profile' => {
            'school': await api.get('/school'),
            if (_write) 'logo': await api.get('/school/logo'),
            if (_write) 'address': await api.get('/school/web-address'),
          },
        'features' => await api.get('/school/modules') as Json,
        'payments' => await api.get('/school/payment-account') as Json,
        _ => {'items': await api.get('/settings')},
      };

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey(_tab),
        title: 'Settings',
        sub: 'School profile and the rules VidyaOS follows for this school',
        load: _load,
        children: (context, d, reload) => [
          Tabs(
            items: {'preferences': 'Preferences', 'profile': 'School profile', if (_write) ...{'features': 'Features', 'payments': 'Online payments'}},
            value: _tab,
            onChanged: (v) => setState(() {
              _tab = v;
              _forget();
            }),
          ),
          ...switch (_tab) { 'profile' => _profile(d, reload), 'features' => _features(d, reload), 'payments' => _payments(d, reload), _ => _preferences(d, reload) },
        ],
      );

  // ── Preferences: built from the server's list of settings ──

  Widget _control(Json s) {
    final key = '${s['key']}';
    final value = _draft.containsKey(key) ? _draft[key] : s['value'];
    void set(Object? v) => setState(() => _draft[key] = v);
    switch (s['input']) {
      case 'boolean':
        return Align(alignment: Alignment.centerLeft, child: Switch(value: value == true, onChanged: _write ? set : null));
      case 'select':
        final options = {for (final o in rows(s['options'])) '${o['value']}': '${o['label']}'};
        return IgnorePointer(ignoring: !_write, child: Pick(value: '$value', options: options, onChanged: set));
      case 'color':
        final c = _box(key, value);
        return IgnorePointer(ignoring: !_write, child: _colourField(context, c, () => set(c.text.toUpperCase())));
      default:
        final number = s['input'] == 'number' || s['input'] == 'money';
        return TextField(
          controller: _box(key, value),
          enabled: _write,
          keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : null,
          style: inter(16, color: Tk.of(context).text),
          onChanged: (v) => set(number ? num.tryParse(v) ?? v : v),
        );
    }
  }

  Future<void> _save(Reload reload) async {
    try {
      final r = await api.put('/settings', {'values': _draft}) as Json;
      final n = (r['saved'] as List? ?? const []).length;
      _forget();
      if (mounted) say(context, '$n ${n == 1 ? 'setting' : 'settings'} saved');
      await api.loadMe();
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    }
    await reload();
  }

  List<Widget> _preferences(Json d, Reload reload) {
    final t = Tk.of(context);
    final groups = <String, List<Json>>{};
    for (final s in rows(d['items'])) {
      (groups['${s['group']}'] ??= []).add(s);
    }
    return [
      if (!_write) const Note('You can view settings. Only the school admin can change them.'),
      for (final g in groups.entries)
        CardBox(
          title: g.key,
          pad: false,
          margin: const EdgeInsets.only(bottom: 10),
          child: RowList([
            for (final s in g.value)
              ListRow(
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text('${s['label']}', style: inter(14.5, weight: 600, color: t.text)),
                  if ('${s['help'] ?? ''}'.isNotEmpty) Text('${s['help']}', style: inter(12.5, color: t.text2, height: 1.4)),
                  const SizedBox(height: 6),
                  Wrap(spacing: 6, children: [if (s['isDefault'] != true) const Pill('Custom', tone: PillTone.brand), if (_draft.containsKey(s['key'])) const Pill('Unsaved', tone: PillTone.warn)]),
                  _control(s),
                  if (_write && s['isDefault'] != true)
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton.icon(
                        icon: const Icon(Icons.restart_alt, size: 18),
                        label: const Text('Reset to default'),
                        onPressed: () async {
                          if (await attempt(context, () => api.delete('/settings/${Uri.encodeComponent('${s['key']}')}'), done: '${s['label']} reset to default')) _forget();
                          await reload();
                        },
                      ),
                    ),
                ]),
              ),
          ]),
        ),
      if (_write) ...[
        Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(_draft.isEmpty ? 'All changes saved' : '${_draft.length} unsaved ${_draft.length == 1 ? 'change' : 'changes'}', style: inter(12.5, color: t.text2))),
        Row(children: [
          Expanded(
            child: OutlinedButton(
              onPressed: _draft.isEmpty
                  ? null
                  : () async {
                      setState(_forget);
                      await reload();
                    },
              child: const Text('Discard'),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(child: FilledButton(onPressed: _draft.isEmpty ? null : () => _save(reload), child: const Text('Save settings'))),
        ]),
      ],
    ];
  }

  // ── School profile, logo, colour and web address ──

  Future<void> _pickLogo(Reload reload) async {
    final file = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 384, maxHeight: 384, imageQuality: 85);
    if (file == null) return;
    final bytes = await file.readAsBytes();
    if (!mounted) return;
    if (bytes.length > 300 * 1024) return say(context, 'This picture is too large. Choose a simpler logo (up to 300 KB).');
    final png = bytes.length > 4 && bytes[0] == 0x89 && bytes[1] == 0x50;
    await attempt(context, () => api.put('/school/logo', {'dataUrl': 'data:image/${png ? 'png' : 'jpeg'};base64,${base64Encode(bytes)}'}), done: 'Logo saved');
    await reload();
  }

  Future<void> _colour(Reload reload) async {
    final c = TextEditingController(text: '${(api.me?['settings'] as Map?)?['branding.primary_color'] ?? '#2D5BFF'}');
    final ok = await showSheet(
      context,
      title: 'School colour',
      action: 'Save colour',
      body: (context, refresh) => [_colourField(context, c, () => refresh(() {}))],
      save: () async {
        await api.put('/settings', {'values': {'branding.primary_color': c.text.trim()}});
        await api.loadMe();
        brandColor.value = brandFrom((api.me?['settings'] as Map?)?['branding.primary_color']);
        return true;
      },
    );
    if (!ok || !mounted) return;
    say(context, 'Colour saved');
    await reload();
  }

  Future<void> _address(String? value, Reload reload) async {
    await attempt(context, () => api.put('/school/web-address', {'subdomain': value}), done: value == null ? 'Web address removed' : 'Web address saved');
    await reload();
  }

  List<Widget> _profile(Json d, Reload reload) {
    final t = Tk.of(context);
    final school = d['school'] as Json;
    final logo = '${(d['logo'] as Map?)?['logo'] ?? ''}';
    final a = d['address'] as Json?;
    return [
      if (_write)
        CardBox(
          title: 'Logo and colour',
          margin: const EdgeInsets.only(bottom: 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Center(
              child: logo.contains(',')
                  ? Image.memory(base64Decode(logo.split(',').last), height: 80, errorBuilder: (_, _, _) => const Icon(Icons.broken_image_outlined))
                  : Text('No logo', style: inter(13, color: t.text2)),
            ),
            _gap,
            FilledButton.icon(icon: const Icon(Icons.add_photo_alternate_outlined, size: 18), label: Text(logo.isEmpty ? 'Upload logo' : 'Change logo'), onPressed: () => _pickLogo(reload)),
            if (logo.isNotEmpty)
              OutlinedButton(
                onPressed: () async {
                  if (await confirmSheet(context, title: 'Remove the logo?', body: 'Documents and sign-in show the school\'s initials instead.', action: 'Remove', run: () => api.delete('/school/logo'))) await reload();
                },
                child: const Text('Remove'),
              ),
            OutlinedButton.icon(icon: const Icon(Icons.palette_outlined, size: 18), label: const Text('School colour'), onPressed: () => _colour(reload)),
            Text('The logo, colour, name, address, phone and email appear after sign-in and on fee invoices, receipts, report cards and printed lists.', style: inter(12.5, color: t.text2, height: 1.4)),
          ]),
        ),
      if (a != null)
        CardBox(
          title: 'Your school\'s web address',
          margin: const EdgeInsets.only(bottom: 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Choose a short name. Your staff and parents then sign in at that address, with your school\'s logo and colour.', style: inter(12.5, color: t.text2, height: 1.4)),
            if (a['baseDomain'] == null) const Note('You can reserve a name now. The address starts working once VidyaOS is set up on its own domain.'),
            if (a['url'] != null) ...[
              _gap,
              SelectableText('${a['url']}', style: inter(13.5, weight: 600, color: t.brand)),
              Wrap(spacing: 8, children: [
                OutlinedButton(onPressed: () => Clipboard.setData(ClipboardData(text: '${a['url']}')).then((_) => context.mounted ? say(context, 'Address copied') : null), child: const Text('Copy')),
                OutlinedButton(onPressed: () => launchUrl(Uri.parse('${a['url']}/login'), mode: LaunchMode.externalApplication), child: const Text('Open')),
              ]),
            ],
            _gap,
            FilledButton(
              onPressed: () async {
                final ok = await formSheet(
                  context,
                  title: a['subdomain'] == null ? 'Create address' : 'Change address',
                  note: a['subdomain'] == null ? null : 'The old address stops working. Tell your staff and parents the new one.',
                  fields: [F('subdomain', 'Short name', initial: a['subdomain'] ?? a['suggestion'], hint: '3 to 30 letters, digits or hyphens')],
                  send: (v) => api.put('/school/web-address', {'subdomain': '${v['subdomain']}'.toLowerCase()}),
                );
                if (ok) await reload();
              },
              child: Text(a['subdomain'] == null ? 'Create address' : 'Change address'),
            ),
            if (a['subdomain'] != null) TextButton(onPressed: () => _address(null, reload), child: const Text('Remove')),
          ]),
        ),
      CardBox(
        title: 'School profile',
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Wrap(spacing: 6, children: [Pill('${school['code']}'), Pill('${school['plan']} plan', tone: PillTone.brand)]),
          for (final (label, key) in const [('School name', 'name'), ('Board', 'board'), ('City', 'city'), ('State', 'state'), ('Phone', 'phone'), ('Email', 'email'), ('Address', 'address')])
            Detail(label, '${school[key] ?? ''}'.isEmpty ? '—' : '${school[key]}'),
          if (_write) ...[
            _gap,
            FilledButton(
              onPressed: () async {
                final ok = await formSheet(
                  context,
                  title: 'School profile',
                  fields: [
                    F('name', 'School name', initial: school['name']),
                    F('board', 'Board', kind: Kind.select, initial: school['board'], options: {for (final b in const ['CBSE', 'ICSE', 'UP Board', 'IB', 'Cambridge', 'State Board']) b: b}),
                    F('city', 'City', optional: true, initial: school['city']),
                    F('state', 'State', optional: true, initial: school['state']),
                    F('phone', 'Phone', kind: Kind.phone, optional: true, initial: school['phone']),
                    F('email', 'Email', optional: true, initial: school['email']),
                    F('address', 'Address (printed on receipts)', optional: true, initial: school['address']),
                  ],
                  send: (v) async {
                    await api.put('/school', {'city': '', 'state': '', 'phone': '', 'email': '', 'address': '', ...v});
                    await api.loadMe();
                  },
                );
                if (ok) await reload();
              },
              child: const Text('Edit profile'),
            ),
          ],
          if (_write && api.can('students.export')) ...[
            _gap,
            Text('All the school\'s records as one file, for your own keeping or if you leave VidyaOS. It holds pupils\' details: keep it safe.', style: inter(12.5, color: t.text2, height: 1.4)),
            OutlinedButton.icon(
              icon: const Icon(Icons.download, size: 18),
              label: const Text('Download all data'),
              onPressed: () => attempt(context, () async => Printing.sharePdf(bytes: await api.bytes('/school/data-export'), filename: 'school-data.json')),
            ),
          ],
        ]),
      ),
    ];
  }

  // ── Features ──

  List<Widget> _features(Json d, Reload reload) {
    final t = Tk.of(context);
    final items = rows(d['items']);
    return [
      const Note('Switch off the parts your school does not use. They disappear from the menu for everyone, and their data is kept. Parts outside your plan cannot be switched on here.'),
      _gap,
      CardBox(
        title: 'Features',
        pad: false,
        child: RowList([
          for (final p in items)
            ListRow(
              trailing: Switch(
                value: p['enabled'] == true,
                onChanged: p['inPlan'] != true
                    ? null
                    : (on) async {
                        final off = [
                          for (final x in items)
                            if (x['inPlan'] == true && (x['key'] == p['key'] ? !on : x['enabled'] != true)) x['key'],
                        ];
                        if (await attempt(context, () => api.put('/school/modules', {'off': off}), done: '${p['name']} is now ${on ? 'on' : 'off'}')) await api.loadMe();
                        await reload();
                      },
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${p['name']}', style: inter(14.5, weight: 600, color: t.text)),
                if (p['inPlan'] != true) Text('Not in your plan', style: inter(12.5, color: t.text2)),
              ]),
            ),
        ]),
      ),
    ];
  }

  // ── The school's own payment gateway ──

  Future<void> _gateway(Json a, Reload reload) async {
    var provider = '${a['provider'] ?? 'razorpay'}', mode = '${a['mode'] ?? 'sandbox'}';
    final keyId = TextEditingController(text: '${a['keyId'] ?? ''}'), secret = TextEditingController(), hook = TextEditingController();
    final ok = await showSheet(
      context,
      title: 'Online fee payments',
      action: 'Save',
      body: (context, refresh) {
        final saved = a['configured'] == true && a['provider'] == provider;
        final url = '${(a['webhookUrls'] as Map?)?[provider] ?? ''}';
        return [
          Labelled('Payment gateway account', Pick(value: provider, options: const {'razorpay': 'Razorpay', 'cashfree': 'Cashfree'}, onChanged: (v) => refresh(() {
                provider = v;
                keyId.text = a['provider'] == v ? '${a['keyId'] ?? ''}' : '';
                secret.clear();
                hook.clear();
              }))),
          if (provider == 'cashfree') Labelled('Mode', Pick(value: mode, options: const {'sandbox': 'Test (sandbox)', 'production': 'Live'}, onChanged: (v) => refresh(() => mode = v)), hint: 'Stay on Test while trying it out. Choose Live with your live keys.'),
          Labelled(provider == 'cashfree' ? 'App ID' : 'Key ID', Input(keyId), hint: provider == 'razorpay' ? 'A test key (rzp_test_…) takes no real money.' : null),
          Labelled(provider == 'cashfree' ? 'Secret key' : 'Key secret', TextField(controller: secret, obscureText: true, style: inter(16, color: Tk.of(context).text)), hint: saved ? 'Saved. Leave empty to keep it.' : null),
          if (provider == 'razorpay')
            Labelled('Webhook secret', TextField(controller: hook, obscureText: true, style: inter(16, color: Tk.of(context).text)),
                hint: saved && a['hasWebhookSecret'] == true ? 'Saved. Leave empty to keep it.' : 'Choose any long secret and enter the same one in Razorpay.'),
          Note('Add a webhook for ${provider == 'razorpay' ? 'the event payment.captured' : 'successful payments'} with this address:\n$url', title: 'Webhook address'),
          TextButton(onPressed: () => Clipboard.setData(ClipboardData(text: url)), child: const Text('Copy webhook address')),
        ];
      },
      save: () async {
        if (keyId.text.trim().isEmpty) throw ApiException(0, 'Please fill in the key.');
        await api.put('/school/payment-account', {'provider': provider, 'mode': mode, 'keyId': keyId.text.trim(), 'keySecret': secret.text, 'webhookSecret': hook.text});
        await api.loadMe();
        return true;
      },
    );
    if (!ok || !mounted) return;
    say(context, 'Payment account saved');
    await reload();
  }

  List<Widget> _payments(Json a, Reload reload) => [
        CardBox(
          title: 'Online fee payments',
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Align(alignment: Alignment.centerLeft, child: a['configured'] == true ? const Pill('Connected', tone: PillTone.ok) : const Pill('Not connected')),
            _gap,
            Text('Use your school\'s own gateway account: fees paid by parents are settled to your bank, not to Ethersoftex. No account yet? Create one with the school\'s PAN and bank details. To take fees only at the counter, switch off “Online payments” under Preferences.',
                style: inter(12.5, color: Tk.of(context).text2, height: 1.45)),
            _gap,
            FilledButton(onPressed: () => _gateway(a, reload), child: Text(a['configured'] == true ? 'Change keys' : 'Connect an account')),
            if (a['configured'] == true)
              OutlinedButton(
                onPressed: () async {
                  if (await confirmSheet(context, title: 'Remove the payment account?', body: 'Parents can no longer pay online until keys are added again.', action: 'Remove', run: () => api.delete('/school/payment-account'))) await reload();
                },
                child: const Text('Remove'),
              ),
          ]),
        ),
      ];
}

// ── Plan & billing ───────────────────────────────────────────────────────

class SubscriptionScreen extends StatefulWidget {
  const SubscriptionScreen({super.key, required this.api});
  final Api api;
  @override
  State<SubscriptionScreen> createState() => _SubscriptionScreenState();
}

class _SubscriptionScreenState extends State<SubscriptionScreen> {
  String _cycle = 'yearly';
  Api get api => widget.api;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Plan & billing',
        sub: 'Your school\'s VidyaOS plan',
        load: () async => await api.get('/subscription') as Json,
        children: (context, d, reload) {
          final t = Tk.of(context);
          final plan = d['plan'] as Json;
          final choices = rows(d['choices']), payments = rows(d['payments']), invoices = rows(d['invoices']);
          final state = switch (d['state']) { 'active' => 'Active', 'expiring' => 'Ending soon', 'past_due' => 'Payment due', _ => 'Read-only' };
          return [
            if (d['state'] == 'read_only') const Note('The plan has ended and VidyaOS is read-only: you can see and export everything, but not change it. Pay below to continue.', tone: Tone.bad),
            if (d['state'] == 'past_due') Note('The paid period has ended. VidyaOS becomes read-only on ${date(d['readOnlyFrom'])}.', warn: true),
            Stats([('Plan · ${plan['studentLimit'] != null ? 'up to ${plan['studentLimit']} students' : 'no limit'}', '${plan['name']}'), ('Active students', '${d['students']}'), ('Paid until · $state', d['paidUntil'] != null ? date(d['paidUntil']) : 'No end date')]),
            _gap,
            CardBox(
              title: 'Renew or change plan',
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Chips(options: const {'yearly': 'Yearly', 'monthly': 'Monthly'}, value: _cycle, onPick: (v) => setState(() => _cycle = v)),
                _gap,
                if (choices.isEmpty) Text('No plan can be bought online yet. Please contact us.', style: inter(12.5, color: t.text2)),
                for (final c in choices)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(children: [
                      Expanded(
                        child: RowText('${c['name']}${c['key'] == plan['key'] ? ' · current' : ''}', lines: [
                          '${rupees((c[_cycle] as Json)['basePaise'])} + GST ${rupees((c[_cycle] as Json)['gstPaise'])}${c['fits'] == true ? '' : ' · only up to ${c['studentLimit']} students'}',
                        ]),
                      ),
                      Text(rupees((c[_cycle] as Json)['amountPaise']), style: inter(14.5, weight: 700, color: t.text)),
                    ]),
                  ),
                if (choices.isNotEmpty) ...[
                  _gap,
                  Text('Prices are for ${d['students']} active students. Time already paid for is kept: the new period starts after it. Plans do not renew by themselves.', style: inter(11.5, color: t.text3, height: 1.4)),
                  _gap,
                  // The payment gateway's checkout is a web page, so paying opens the website.
                  FilledButton.icon(icon: const Icon(Icons.open_in_new, size: 18), label: const Text('Pay on the website'), onPressed: () => launchUrl(Uri.parse('$webUrl/subscription'), mode: LaunchMode.externalApplication)),
                ],
              ]),
            ),
            _gap,
            CardBox(
              title: 'Payments',
              pad: false,
              child: payments.isEmpty
                  ? const Empty('No payments yet')
                  : RowList([
                      for (final p in payments)
                        ListRow(
                          trailing: Text(rupees(p['amountPaise']), style: inter(14, weight: 700, color: t.text)),
                          child: RowText('${p['planKey']} · ${p['cycle']} · ${p['students']} students',
                              lines: ['${date(p['periodFrom'])} to ${date(p['periodTo'])} · paid ${date(p['paidAt'])}', '${p['gatewayPaymentId']}${p['gateway'] == 'mock' ? ' · test payment' : ''}']),
                        ),
                    ]),
            ),
            _gap,
            if (invoices.isNotEmpty)
              CardBox(
                title: 'Tax invoices',
                pad: false,
                child: RowList([
                  for (final i in invoices)
                    ListRow(
                      trailing: OutlinedButton(onPressed: () => openPdf(context, api, '/subscription/invoices/${i['id']}.pdf', '${i['number']}.pdf'), child: const Text('Open')),
                      child: RowText('${i['number']}', lines: ['${date(i['issuedOn'])} · ${rupees(i['totalPaise'])}']),
                    ),
                ]),
              )
            else
              Text('The payment list is not a tax invoice. Ask Ethersoftex for one.', style: inter(11.5, color: t.text3)),
          ];
        },
      );
}
