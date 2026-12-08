import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../ui.dart';

class FlashcardsScreen extends StatelessWidget {
  const FlashcardsScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'Practice cards',
        load: () async => rows(await api.get('/parent/children/${child['id']}/flashcards')),
        children: (context, subjects, reload) => [
          if (subjects.isEmpty) const Empty('The teachers have not added cards yet.'),
          if (subjects.isNotEmpty) const Heading('Pick a subject (lowest marks first)'),
          for (final s in subjects)
            Item(
              title: '${s['subject']}',
              subtitle: [
                '${s['cards']} cards',
                '${s['due']} to practise',
                if (s['averagePercent'] != null) 'average ${s['averagePercent']}%',
              ].join(' · '),
              trailing: const Icon(Icons.chevron_right),
              onTap: () async {
                await Navigator.push(context,
                    MaterialPageRoute<void>(builder: (_) => _PracticeScreen(api: api, child: child, subject: '${s['subject']}')));
                await reload();
              },
            ),
        ],
      );
}

class _PracticeScreen extends StatefulWidget {
  const _PracticeScreen({required this.api, required this.child, required this.subject});
  final Api api;
  final Json child;
  final String subject;

  @override
  State<_PracticeScreen> createState() => _PracticeScreenState();
}

class _PracticeScreenState extends State<_PracticeScreen> {
  bool _shown = false;
  bool _busy = false;

  Future<void> _mark(Json card, bool known, Reload reload) async {
    if (_busy) return;
    _busy = true;
    await attempt(context, () => widget.api.post('/parent/children/${widget.child['id']}/flashcards/${card['id']}/review', {'known': known}));
    await reload();
    _busy = false;
    if (mounted) setState(() => _shown = false);
  }

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: widget.subject,
        load: () async => rows((await widget.api.get('/parent/children/${widget.child['id']}/flashcards/today', {'subject': widget.subject}) as Json)['cards']),
        children: (context, cards, reload) {
          if (cards.isEmpty) return const [Empty('All done for today. Cards you found hard will return sooner.')];
          final card = cards.first;
          return [
            Text('${cards.length} left today'),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(children: [
                  Text('${card['front']}', style: Theme.of(context).textTheme.headlineSmall, textAlign: TextAlign.center),
                  const SizedBox(height: 20),
                  if (!_shown)
                    FilledButton(onPressed: () => setState(() => _shown = true), child: const Text('Show answer'))
                  else ...[
                    Text('${card['back']}', style: Theme.of(context).textTheme.titleLarge, textAlign: TextAlign.center),
                    const SizedBox(height: 20),
                    Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
                      OutlinedButton(onPressed: () => _mark(card, false, reload), child: const Text('Not yet')),
                      FilledButton(onPressed: () => _mark(card, true, reload), child: const Text('I knew it')),
                    ]),
                  ],
                ]),
              ),
            ),
          ];
        },
      );
}

class EbooksScreen extends StatelessWidget {
  const EbooksScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'E-books',
        load: () async => rows(await api.get('/parent/children/${child['id']}/ebooks')),
        children: (context, books, reload) => [
          if (books.isEmpty) const Empty('No e-books yet.'),
          for (final b in books)
            Item(
              title: '${b['title']}',
              subtitle: '${b['subject'] ?? ''}',
              trailing: const Icon(Icons.open_in_new),
              onTap: () async {
                final url = Uri.tryParse('${b['url']}');
                // Only web links: the address was typed by a person at the school.
                if (url == null || !(url.isScheme('https') || url.isScheme('http'))) {
                  say(context, 'This link cannot be opened.');
                  return;
                }
                await launchUrl(url, mode: LaunchMode.externalApplication);
              },
            ),
        ],
      );
}

class ActivitiesScreen extends StatelessWidget {
  const ActivitiesScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'House & clubs',
        load: () async => await api.get('/parent/children/${child['id']}/activities') as Json,
        children: (context, d, reload) {
          final house = d['house'] as Json?;
          return [
            if (house == null)
              const Note('No house yet. The sports teacher will place your child in a house.')
            else
              Stats([('House', '${house['name']}'), ('House points', '${house['housePoints']}'), ('By ${child['firstName']}', '${house['mine']}')]),
            const Heading('Clubs'),
            if (rows(d['clubs']).isEmpty) const Empty('Not in a club yet.'),
            for (final c in rows(d['clubs']))
              Item(title: '${c['name']}', subtitle: [c['schedule'], c['venue']].where((x) => '${x ?? ''}'.isNotEmpty).join(' · ')),
            if (rows(d['achievements']).isNotEmpty) const Heading('Prizes and positions'),
            for (final a in rows(d['achievements']))
              Item(
                leading: const Icon(Icons.emoji_events),
                title: '${a['title']}',
                subtitle: '${date(a['onDate'])} · ${a['level']}',
                trailing: Tag('${a['position'] ?? ''}', tone: Tone.ok),
              ),
            const Heading('House points earned'),
            if (rows(d['awards']).isEmpty) const Empty('No awards yet.'),
            for (final a in rows(d['awards']))
              Item(title: '${a['reason']}', subtitle: date(a['createdAt']), trailing: Tag('+${a['points']}', tone: Tone.ok)),
          ];
        },
      );
}

class CareerScreen extends StatefulWidget {
  const CareerScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  State<CareerScreen> createState() => _CareerScreenState();
}

class _CareerScreenState extends State<CareerScreen> {
  final Map<int, int> _answers = {};
  bool _retake = false;

  String get _path => '/parent/children/${widget.child['id']}/career';

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        title: 'Career interest quiz',
        load: () async => await widget.api.get(_path) as Json,
        children: (context, d, reload) {
          final last = d['last'] as Json?;
          final questions = (d['questions'] as List).cast<String>();
          final scale = (d['scale'] as List).cast<String>();
          final taking = last == null || _retake;
          return [
            if (!taking) ...[
              const Heading('Interests that came up'),
              for (final t in rows(last['top']))
                Item(title: '${t['label']}', subtitle: 'Streams to look at: ${(t['streams'] as List).join(' · ')}'),
              Note('${last['note']}'),
              FilledButton.tonal(onPressed: () => setState(() => _retake = true), child: const Text('Take it again')),
            ] else ...[
              for (var i = 0; i < questions.length; i++)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${i + 1}. ${questions[i]}'),
                      Wrap(spacing: 6, children: [
                        for (var n = 0; n < scale.length; n++)
                          ChoiceChip(label: Text(scale[n]), selected: _answers[i] == n + 1, onSelected: (_) => setState(() => _answers[i] = n + 1)),
                      ]),
                    ]),
                  ),
                ),
              FilledButton(
                onPressed: _answers.length != questions.length
                    ? null
                    : () async {
                        final sent = await attempt(context,
                            () => widget.api.post(_path, {'answers': [for (var i = 0; i < questions.length; i++) _answers[i]]}));
                        if (!sent) return;
                        _answers.clear();
                        _retake = false;
                        await reload();
                      },
                child: Text('See my result (${_answers.length}/${questions.length})'),
              ),
            ],
          ];
        },
      );
}

class SurveysScreen extends StatelessWidget {
  const SurveysScreen({super.key, required this.api});
  final Api api;

  Future<bool> _answer(BuildContext context, Json survey) {
    final questions = rows(survey['questions']);
    return askForm(
      context,
      title: '${survey['title']}',
      action: 'Send answers',
      fields: [
        for (final q in questions)
          switch (q['type']) {
            'rating' => Field('${q['id']}', '${q['text']} (1 to 5)', options: const ['5', '4', '3', '2', '1']),
            'choice' => Field('${q['id']}', '${q['text']}', options: (q['options'] as List).cast<String>()),
            _ => Field('${q['id']}', '${q['text']}', lines: 3),
          },
      ],
      send: (v) => api.post('/parent/surveys/${survey['id']}/respond', {
        'answers': {for (final q in questions) '${q['id']}': q['type'] == 'rating' ? int.parse(v['${q['id']}']!) : v['${q['id']}']},
      }),
    );
  }

  @override
  Widget build(BuildContext context) => LoadPage<List<Json>>(
        title: 'School surveys',
        load: () async => rows(await api.get('/parent/surveys')),
        children: (context, list, reload) => [
          if (list.isEmpty) const Empty('No open surveys.'),
          for (final s in list)
            Item(
              title: '${s['title']}',
              subtitle: 'Closes ${date(s['closesOn'])}',
              trailing: s['answered'] == true
                  ? const Tag('Answered', tone: Tone.ok)
                  : FilledButton.tonal(
                      onPressed: () async {
                        if (await _answer(context, s)) await reload();
                      },
                      child: const Text('Answer'),
                    ),
            ),
        ],
      );
}

class ScholarshipScreen extends StatelessWidget {
  const ScholarshipScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  Widget build(BuildContext context) {
    final path = '/parent/children/${child['id']}/scholarship';
    return LoadPage<List<Json>>(
      title: 'Scholarship',
      load: () async => rows(await api.get(path)),
      children: (context, list, reload) => [
        FilledButton(
          onPressed: list.any((a) => a['status'] == 'applied')
              ? null
              : () async {
                  final sent = await askForm(
                    context,
                    title: 'Scholarship application',
                    fields: const [Field('scheme', 'Scheme or concession'), Field('reason', 'Why are you applying?', lines: 5)],
                    send: (v) => api.post(path, v),
                  );
                  if (sent) await reload();
                },
          child: Text('Apply for ${child['firstName']}'),
        ),
        if (list.isEmpty) const Empty('No applications yet.'),
        for (final a in list)
          Item(
            title: '${a['scheme']}',
            subtitle: ['Applied ${date(a['createdAt'])}', if (a['decisionNote'] != null) '${a['decisionNote']}'].join('\n'),
            trailing: switch (a['status']) {
              'approved' => Tag('Approved ${a['discountPercent']}%', tone: Tone.ok),
              'rejected' => const Tag('Not approved', tone: Tone.bad),
              _ => const Tag('Waiting', tone: Tone.warn),
            },
          ),
      ],
    );
  }
}

class StoreScreen extends StatefulWidget {
  const StoreScreen({super.key, required this.api, required this.child});
  final Api api;
  final Json child;

  @override
  State<StoreScreen> createState() => _StoreScreenState();
}

class _StoreScreenState extends State<StoreScreen> {
  final Map<String, int> _basket = {};
  bool _busy = false;

  String get _orders => '/parent/children/${widget.child['id']}/store-orders';

  Future<(List<Json>, List<Json>)> _load() async =>
      (rows(await widget.api.get('/parent/store')), rows(await widget.api.get(_orders)));

  Future<void> _place(Reload reload) async {
    setState(() => _busy = true);
    final sent = await attempt(
      context,
      () => widget.api.post(_orders, {
        'lines': [for (final e in _basket.entries) {'itemId': e.key, 'qty': e.value}],
      }),
      done: 'Order placed. You will be told when it is ready.',
    );
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (sent) _basket.clear();
    });
    await reload();
  }

  /// Counts from what is in the basket now, so two quick taps count as two.
  void _change(String id, int by, int max) => setState(() {
        final qty = ((_basket[id] ?? 0) + by).clamp(0, max);
        qty == 0 ? _basket.remove(id) : _basket[id] = qty;
      });

  @override
  Widget build(BuildContext context) => LoadPage<(List<Json>, List<Json>)>(
        title: 'School store',
        load: _load,
        children: (context, data, reload) {
          final (items, orders) = data;
          final total = items.fold<num>(0, (t, i) => t + numberOf(i['pricePaise']) * (_basket[i['id']] ?? 0));
          return [
            const Note('Pay at the store counter when you collect.'),
            if (items.isEmpty) const Empty('Nothing to order right now.'),
            for (final i in items)
              () {
                final id = i['id'] as String;
                final qty = _basket[id] ?? 0;
                final max = numberOf(i['stock']).toInt().clamp(0, 20);
                return Item(
                  title: '${i['name']}',
                  subtitle: '${rupees(i['pricePaise'])} per ${i['unit']} · ${i['stock']} left',
                  trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                    IconButton(tooltip: 'Less', icon: const Icon(Icons.remove), onPressed: qty == 0 ? null : () => _change(id, -1, max)),
                    Text('$qty'),
                    IconButton(tooltip: 'More', icon: const Icon(Icons.add), onPressed: qty >= max ? null : () => _change(id, 1, max)),
                  ]),
                );
              }(),
            if (_basket.isNotEmpty)
              FilledButton(onPressed: _busy ? null : () => _place(reload), child: Text('Place order · ${rupees(total)}')),
            const Heading('My orders'),
            if (orders.isEmpty) const Empty('No orders yet.'),
            for (final o in orders)
              Item(
                title: rows(o['lines']).map((l) => '${l['name']} × ${l['qty']}').join(', '),
                subtitle: '${rupees(o['totalPaise'])} · ${date(o['createdAt'])}',
                trailing: o['status'] == 'placed'
                    ? TextButton(
                        onPressed: () async {
                          await attempt(context, () => widget.api.post('/parent/store-orders/${o['id']}/cancel'));
                          await reload();
                        },
                        child: const Text('Cancel'),
                      )
                    : Tag(o['status'] == 'ready' ? 'Ready to collect' : '${o['status']}',
                        tone: o['status'] == 'ready' ? Tone.ok : Tone.plain),
              ),
          ];
        },
      );
}
