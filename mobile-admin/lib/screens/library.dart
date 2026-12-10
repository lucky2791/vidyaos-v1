import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';

/// The library desk, overdue books, catalogue and stock audit, as the web app
/// shows them on a phone.

const _gap = SizedBox(height: 10);

Widget _loanRow(Json l, {String? sub, List<Widget> actions = const []}) {
  final overdue = numberOf(l['overdueDays']).toInt();
  final fine = numberOf(l['finePaise']);
  return ListRow(
    top: true,
    leading: const IconBox(Icons.menu_book_outlined),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      RowText('${l['title']}', lines: [sub ?? ('${l['author'] ?? ''}'.isNotEmpty ? '${l['author']}' : '${l['accessionNo']}')]),
      const SizedBox(height: 6),
      if (l['returnedOn'] != null)
        Pill('Returned ${date(l['returnedOn'])}')
      else if (overdue > 0)
        Pill('Overdue $overdue ${overdue == 1 ? 'day' : 'days'}${fine > 0 ? ' · fine ${rupees(fine)}' : ''}', tone: PillTone.bad)
      else
        Pill('Due ${date(l['dueOn'])}', tone: PillTone.ok),
      if (actions.isNotEmpty) Wrap(spacing: 8, children: actions),
    ]),
  );
}

class LibraryScreen extends StatefulWidget {
  const LibraryScreen({super.key, required this.api});
  final Api api;
  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  String _tab = 'desk';
  Json? _kid;
  String _q = '';
  int _page = 1;
  Json? _lastAudit;
  final _copy = TextEditingController();
  Api get api => widget.api;

  @override
  void dispose() {
    _copy.dispose();
    super.dispose();
  }

  Future<Json> _load() async {
    switch (_tab) {
      case 'overdue':
        return await api.get('/library/overdue', {'page': '$_page', 'pageSize': '25'}) as Json;
      case 'books':
        return await api.get('/library/books', {'q': _q, 'page': '$_page', 'pageSize': '25'}) as Json;
      case 'audit':
        return await api.get('/library/audits/current') as Json;
      default:
        return _kid == null ? const {} : await api.get('/library/members/${_kid!['id']}') as Json;
    }
  }

  Future<void> _run(String path, Object? body, String done, Reload reload) async {
    if (await attempt(context, () => api.post(path, body ?? const {}), done: done)) _copy.clear();
    await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab ${_kid?['id']} $_q $_page'),
        title: 'Library',
        load: _load,
        children: (context, d, reload) => [
          Tabs(
            items: const {'desk': 'Desk', 'overdue': 'Overdue', 'books': 'Catalogue', 'audit': 'Stock audit'},
            value: _tab,
            onChanged: (v) => setState(() {
              _tab = v;
              _page = 1;
              _copy.clear();
            }),
          ),
          ...switch (_tab) { 'overdue' => _overdue(d), 'books' => _books(d, reload), 'audit' => _audit(d, reload), _ => _desk(d, reload) },
        ],
      );

  // ── Desk ──

  List<Widget> _desk(Json d, Reload reload) {
    final kid = _kid;
    if (kid == null) {
      return [
        CardBox(child: StudentFind(api: api, hint: 'Find a student by name or admission no.', onPick: (k) => setState(() => _kid = k))),
        const Empty('Search a student to issue books, take them back and settle fines.'),
      ];
    }
    final out = rows(d['out']);
    final unpaid = rows(d['history']).where((l) => l['fineStatus'] == 'due').toList();
    return [
      CardBox(child: Picked(kid, onChange: () => setState(() => _kid = null))),
      _gap,
      Stats([('Out', '${out.length} of ${d['limit']}'), ('Read this year', '${d['readThisYear']}'), ('Fines', rupees(d['finesPaise']))]),
      _gap,
      CardBox(
        title: 'Issue a book to ${kid['firstName']}',
        child: Row(children: [
          Expanded(child: Input(_copy, hint: 'Copy number, e.g. LIB-00012')),
          const SizedBox(width: 8),
          FilledButton(
            onPressed: () {
              if (_copy.text.trim().isEmpty) return say(context, 'Type the copy number.');
              _run('/library/loans', {'studentId': kid['id'], 'accessionNo': _copy.text.trim()}, 'Book issued', reload);
            },
            child: const Text('Issue'),
          ),
        ]),
      ),
      _gap,
      CardBox(
        title: 'Books out',
        pad: false,
        child: out.isEmpty
            ? const Empty('Nothing borrowed')
            : RowList([
                for (final l in out) _loanRow(l, actions: [OutlinedButton(onPressed: () => _run('/library/loans/${l['id']}/return', null, 'Book returned', reload), child: const Text('Take back'))]),
              ]),
      ),
      if (unpaid.isNotEmpty) ...[
        _gap,
        CardBox(
          title: 'Fines to settle',
          pad: false,
          child: RowList([
            for (final l in unpaid)
              _loanRow(l, actions: [
                OutlinedButton(onPressed: () => _run('/library/loans/${l['id']}/fine', {'action': 'waive'}, 'Fine waived', reload), child: const Text('Waive')),
                FilledButton(onPressed: () => _run('/library/loans/${l['id']}/fine', {'action': 'collect'}, 'Fine collected', reload), child: Text('Collect ${rupees(l['finePaise'])}')),
              ]),
          ]),
        ),
      ],
    ];
  }

  // ── Overdue ──

  List<Widget> _overdue(Json d) {
    final items = rows(d['items']);
    final total = numberOf(d['total']).toInt();
    return [
      CardBox(
        title: '$total overdue · ${rupees(d['finesPaise'])} in fines',
        pad: false,
        child: items.isEmpty ? const Empty('No overdue books') : RowList([for (final l in items) _loanRow(l, sub: '${fullName(l)} · ${l['sectionLabel']}')]),
      ),
      Pager(page: _page, pageSize: 25, total: total, onPage: (p) => setState(() => _page = p)),
    ];
  }

  // ── Catalogue ──

  Future<void> _addBook(Reload reload) async {
    final isbn = TextEditingController(), title = TextEditingController(), author = TextEditingController(), shelf = TextEditingController(), price = TextEditingController();
    final copies = TextEditingController(text: '1');
    Json? existing;
    String added = '';
    final ok = await showSheet(
      context,
      title: 'Add book',
      action: 'Save',
      body: (context, refresh) => [
        Labelled('ISBN (scan or type)', Input(isbn)),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            icon: const Icon(Icons.search, size: 18),
            label: const Text('Look up this ISBN'),
            onPressed: () async {
              final no = isbn.text.replaceAll(RegExp(r'[\s-]'), '');
              if (no.length < 5) return say(context, 'Type the ISBN first.');
              try {
                final r = await api.get('/library/books/isbn/${Uri.encodeComponent(no)}') as Json;
                refresh(() => existing = r['book'] as Json?);
                if (existing == null && context.mounted) say(context, 'Not in the catalogue yet.');
              } on ApiException catch (e) {
                if (context.mounted) say(context, e.message);
              }
            },
          ),
        ),
        if (existing != null)
          Note('${existing!['title']} has ${existing!['copies']} ${numberOf(existing!['copies']) == 1 ? 'copy' : 'copies'}. Choose how many to add and press Save.', title: 'Already in the catalogue')
        else ...[
          Labelled('Title', Input(title)),
          Labelled('Author', Input(author)),
          Labelled('Shelf', Input(shelf)),
          Labelled('Price ₹ (optional)', Input(price, number: true)),
        ],
        Labelled('Copies', Input(copies, number: true)),
      ],
      save: () async {
        final n = int.tryParse(copies.text.trim()) ?? 1;
        final Json r;
        if (existing != null) {
          r = await api.post('/library/books/${existing!['id']}/copies', {'copies': n}) as Json;
        } else {
          if (title.text.trim().isEmpty) throw ApiException(0, 'Please fill in: Title');
          final no = isbn.text.trim();
          r = await api.post('/library/books', {
            'title': title.text.trim(),
            'author': author.text.trim(),
            'shelf': shelf.text.trim(),
            if (no.isNotEmpty) 'isbn': no,
            'pricePaise': paiseOf(price.text) ?? 0,
            'copies': n,
          }) as Json;
        }
        added = (r['accessionNos'] as List? ?? const []).join(', ');
        return true;
      },
    );
    if (!ok || !mounted) return;
    say(context, 'Added. Copy numbers: $added');
    await reload();
  }

  List<Widget> _books(Json d, Reload reload) {
    final items = rows(d['items']);
    return [
      SearchBox(
        hint: 'Title, author or ISBN',
        initial: _q,
        onSearch: (v) => setState(() {
          _q = v;
          _page = 1;
        }),
      ),
      _gap,
      FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('Add book'), onPressed: () => _addBook(reload)),
      _gap,
      if (items.isEmpty)
        const Empty('No books yet')
      else
        CardBox(
          pad: false,
          child: RowList([
            for (final b in items)
              ListRow(
                leading: const IconBox(Icons.menu_book_outlined),
                trailing: Pill('${b['available']} of ${b['copies']} in', tone: numberOf(b['available']) > 0 ? PillTone.ok : PillTone.warn),
                child: RowText('${b['title']}', lines: [
                  [b['author'], if ('${b['shelf'] ?? ''}'.isNotEmpty) 'Shelf ${b['shelf']}'].where((x) => x != null && '$x'.isNotEmpty).join(' · '),
                ]),
              ),
          ]),
        ),
      Pager(page: _page, pageSize: 25, total: numberOf(d['total']).toInt(), onPage: (p) => setState(() => _page = p)),
    ];
  }

  // ── Stock audit ──

  Future<void> _finish(Object? id, bool markLost, Reload reload) async {
    try {
      final r = await api.post('/library/audits/$id/close', {'markLost': markLost}) as Json;
      _lastAudit = r;
      if (mounted) say(context, 'Audit finished');
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    }
    await reload();
  }

  Future<void> _scan(Object? id, Reload reload) async {
    final no = _copy.text.trim();
    if (no.isEmpty) return say(context, 'Type the copy number.');
    try {
      final r = await api.post('/library/audits/$id/scan', {'accessionNo': no}) as Json;
      _copy.clear();
      if (mounted) say(context, r['warning'] != null ? '${r['title']}: ${r['warning']}' : '${r['title']} seen');
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    }
    await reload();
  }

  List<Widget> _audit(Json d, Reload reload) {
    final t = Tk.of(context);
    final a = d['audit'] as Json?;
    if (a == null) {
      return [
        CardBox(
          title: 'Stock audit',
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (_lastAudit != null)
              Note('Last audit: ${_lastAudit!['missing']} missing${numberOf(_lastAudit!['markedLost']) > 0 ? ', ${_lastAudit!['markedLost']} marked lost' : ''}.', warn: numberOf(_lastAudit!['missing']) > 0),
            Text('Scan every book on the shelf. Copies that are not scanned (and not issued to a student) are listed as missing.', style: inter(13.5, color: t.text2, height: 1.45)),
            _gap,
            FilledButton(
              onPressed: () {
                _lastAudit = null;
                _run('/library/audits', null, 'Audit started', reload);
              },
              child: const Text('Start audit'),
            ),
          ]),
        ),
      ];
    }
    final missing = rows(a['missing']);
    final count = numberOf(a['missingCount']).toInt();
    return [
      Stats([('On shelf (expected)', '${a['onShelf']}'), ('Scanned', '${a['found']}'), ('Not found yet', '$count'), ('Issued · lost', '${a['issued']} · ${a['lost']}')]),
      _gap,
      CardBox(
        title: 'Scan a copy',
        child: Row(children: [
          Expanded(child: Input(_copy, hint: 'Copy number, e.g. LIB-00012')),
          const SizedBox(width: 8),
          FilledButton(onPressed: () => _scan(a['id'], reload), child: const Text('Mark seen')),
        ]),
      ),
      _gap,
      CardBox(
        title: 'Not found yet ($count)',
        pad: false,
        child: missing.isEmpty
            ? const Empty('Everything on the shelf has been seen')
            : RowList([
                for (final m in missing) ListRow(child: RowText('${m['title']}', lines: ['${m['accessionNo']}${'${m['shelf'] ?? ''}'.isNotEmpty ? ' · Shelf ${m['shelf']}' : ''}'])),
              ]),
      ),
      _gap,
      OutlinedButton(onPressed: () => _finish(a['id'], false, reload), child: const Text('Finish, keep as is')),
      if (count > 0)
        FilledButton(
          onPressed: () async {
            if (await confirmSheet(context, title: 'Mark $count as lost?', body: 'The copies not scanned are marked lost in the catalogue.', action: 'Finish, mark $count lost', run: () async => _lastAudit = await api.post('/library/audits/${a['id']}/close', {'markLost': true}) as Json)) {
              await reload();
            }
          },
          child: Text('Finish, mark $count lost'),
        ),
    ];
  }
}
