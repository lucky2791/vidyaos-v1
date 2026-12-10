import 'package:flutter/material.dart';

import '../api.dart';
import '../kit.dart';
import '../theme.dart';
import '../ui.dart';
import 'classes.dart';
import 'fees.dart' show FeeStructureScreen;
import 'settings.dart';
import 'students.dart';
import 'timetable.dart';

/// Staff and roles, and the school's one-time setup (master entry), as the web
/// app shows them on a phone.

const _gap = SizedBox(height: 10);

/// The temporary password is shown once, so it stays until the person closes it.
Future<void> _password(BuildContext context, String name, String password) => showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (c) => AlertDialog(
        title: const Text('Temporary password'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          Text('Share this with $name. It is shown only once. They can change it from “My account”.'),
          const SizedBox(height: 16),
          SelectableText(password, style: inter(22, weight: 700, color: Tk.of(c).text)),
        ]),
        actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('I have shared it'))],
      ),
    );

class StaffScreen extends StatefulWidget {
  const StaffScreen({super.key, required this.api});
  final Api api;
  @override
  State<StaffScreen> createState() => _StaffScreenState();
}

class _StaffScreenState extends State<StaffScreen> {
  String _tab = 'staff', _q = '', _roleId = '';
  int _page = 1;
  Api get api => widget.api;

  Future<Json> _load() async {
    final roles = rows(await api.get('/roles'));
    if (_tab == 'roles') return {'roles': roles, 'catalogue': await api.get('/roles/permissions')};
    return {'roles': roles, 'users': await api.get('/users', {'q': _q, 'roleId': _roleId, 'page': '$_page', 'pageSize': '25'})};
  }

  Future<void> _reset(Json u) async {
    var password = '';
    final ok = await confirmSheet(
      context,
      title: 'Reset password for ${u['name']}?',
      body: 'They will be signed out on all devices and must use the new temporary password.',
      action: 'Reset password',
      danger: false,
      run: () async => password = '${(await api.post('/users/${u['id']}/reset-password') as Json)['tempPassword']}',
    );
    if (ok && mounted) await _password(context, '${u['name']}', password);
  }

  Future<void> _staffForm(List<Json> roles, Json? user, Reload reload) async {
    final staffRoles = roles.where((r) => r['key'] != 'parent').toList();
    var password = '', name = '';
    final ok = await formSheet(
      context,
      title: user == null ? 'Add staff member' : 'Edit ${user['name']}',
      note: user == null ? 'A temporary password is generated and shown once after saving.' : null,
      fields: [
        F('name', 'Full name', initial: user?['name']),
        F('designation', 'Designation', optional: true, initial: user?['designation'], hint: 'PGT Physics'),
        F('email', 'Email (sign-in)', initial: user?['email']),
        F('phone', 'Mobile', kind: Kind.phone, optional: true, initial: user?['phone']),
        F('roleId', 'Role', kind: Kind.select, initial: user?['roleId'] ?? staffRoles.where((r) => r['key'] == 'teacher').firstOrNull?['id'], options: {for (final r in staffRoles) '${r['id']}': '${r['name']}'}),
        if (user != null) F('status', 'Status', kind: Kind.select, initial: user['status'], options: const {'active': 'Active', 'disabled': 'Disabled (cannot sign in)'}),
      ],
      send: (v) async {
        name = '${v['name']}';
        final r = (user == null ? await api.post('/users', v) : await api.put('/users/${user['id']}', v)) as Json;
        password = '${r['tempPassword'] ?? ''}';
      },
    );
    if (!ok || !mounted) return;
    say(context, user == null ? '$name added' : 'Saved');
    if (password.isNotEmpty) await _password(context, name, password);
    await reload();
  }

  Future<void> _roleForm(Json? role, List<Json> catalogue, Reload reload) async {
    final name = TextEditingController(text: '${role?['name'] ?? ''}');
    final description = TextEditingController(text: '${role?['description'] ?? ''}');
    final perms = <String>{for (final p in role?['permissions'] as List? ?? const []) '$p'};
    final groups = <String, List<Json>>{};
    for (final p in catalogue) {
      (groups['${p['group']}'] ??= []).add(p);
    }
    final ok = await showSheet(
      context,
      title: role == null ? 'New role' : 'Edit role: ${role['name']}',
      action: 'Save role',
      body: (context, refresh) {
        final t = Tk.of(context);
        return [
          Labelled('Role name', Input(name)),
          Labelled('Description', Input(description, lines: 2)),
          for (final g in groups.entries) ...[
            Padding(padding: const EdgeInsets.only(top: 6), child: Text('${g.key[0].toUpperCase()}${g.key.substring(1)}', style: inter(13, weight: 700, color: t.text2))),
            for (final p in g.value)
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                controlAffinity: ListTileControlAffinity.leading,
                value: perms.contains(p['key']),
                onChanged: (v) => refresh(() => v == true ? perms.add('${p['key']}') : perms.remove('${p['key']}')),
                title: Text('${p['label']}', style: inter(13.5, weight: 600, color: t.text)),
                subtitle: Text('${p['key']}', style: inter(11.5, color: t.text3)),
              ),
          ],
        ];
      },
      save: () async {
        if (name.text.trim().isEmpty) throw ApiException(0, 'Please fill in: Role name');
        final body = {'name': name.text.trim(), if (description.text.trim().isNotEmpty) 'description': description.text.trim(), 'permissions': perms.toList()};
        role == null ? await api.post('/roles', body) : await api.put('/roles/${role['id']}', body);
        return true;
      },
    );
    if (!ok || !mounted) return;
    say(context, 'Role saved — members get the new access within a minute');
    await reload();
  }

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey('$_tab $_q $_roleId $_page'),
        title: 'Staff & roles',
        sub: 'Who can sign in, and what each role may do',
        load: _load,
        children: (context, d, reload) => [
          Tabs(items: const {'staff': 'Staff', 'roles': 'Roles & permissions'}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ...(_tab == 'roles' ? _roles(d, reload) : _staff(d, reload)),
        ],
      );

  List<Widget> _staff(Json d, Reload reload) {
    final roles = rows(d['roles']);
    final page = d['users'] as Json;
    final items = rows(page['items']);
    final write = api.can('users.write');
    final me = (api.me?['user'] as Map?)?['id'];
    return [
      SearchBox(
        hint: 'Search name, email, phone',
        initial: _q,
        onSearch: (v) => setState(() {
          _q = v;
          _page = 1;
        }),
      ),
      _gap,
      Pick(
        value: _roleId,
        options: {'': 'All roles', for (final r in roles) if (r['key'] != 'parent') '${r['id']}': '${r['name']}'},
        onChanged: (v) => setState(() {
          _roleId = v;
          _page = 1;
        }),
      ),
      _gap,
      if (write) FilledButton.icon(icon: const Icon(Icons.person_add_alt, size: 18), label: const Text('Add staff'), onPressed: () => _staffForm(roles, null, reload)),
      _gap,
      if (items.isEmpty)
        const Empty('No staff found')
      else
        CardBox(
          pad: false,
          child: RowList([
            for (final u in items)
              ListRow(
                leading: Avatar('${u['name']}'),
                onTap: write ? () => _staffForm(roles, u, reload) : null,
                trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                  if (u['status'] != 'active') const Pill('disabled'),
                  if (write && u['id'] != me) IconButton(tooltip: 'Reset password', icon: const Icon(Icons.key_outlined, size: 19), onPressed: () => _reset(u)),
                ]),
                child: RowText('${u['name']}', lines: ['${u['roleName']}${(u['sections'] as List? ?? const []).isNotEmpty ? ' · ${(u['sections'] as List).join(', ')}' : ''}']),
              ),
          ]),
        ),
      Pager(page: _page, pageSize: 25, total: numberOf(page['total']).toInt(), onPage: (p) => setState(() => _page = p)),
    ];
  }

  List<Widget> _roles(Json d, Reload reload) {
    final t = Tk.of(context);
    final write = api.can('roles.write');
    final catalogue = rows(d['catalogue']);
    return [
      Padding(padding: const EdgeInsets.only(bottom: 10), child: Text('System roles can be edited but not deleted. Parent access is fixed to own children.', style: inter(12.5, color: t.text2))),
      if (write) FilledButton.icon(icon: const Icon(Icons.add, size: 18), label: const Text('New role'), onPressed: () => _roleForm(null, catalogue, reload)),
      _gap,
      for (final r in rows(d['roles']))
        CardBox(
          title: '${r['name']}',
          margin: const EdgeInsets.only(bottom: 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Pill(r['isSystem'] == true ? 'System' : 'Custom', tone: r['isSystem'] == true ? PillTone.plain : PillTone.brand),
            const SizedBox(height: 6),
            if ('${r['description'] ?? ''}'.isNotEmpty) Text('${r['description']}', style: inter(12.5, color: t.text2, height: 1.4)),
            Text('${r['members']} ${numberOf(r['members']) == 1 ? 'member' : 'members'} · ${(r['permissions'] as List? ?? const []).length} permissions', style: inter(13, color: t.text)),
            if (write && r['key'] != 'parent')
              Wrap(spacing: 8, children: [
                OutlinedButton(onPressed: () => _roleForm(r, catalogue, reload), child: const Text('Edit permissions')),
                if (r['isSystem'] != true)
                  TextButton(
                    onPressed: () async {
                      if (await confirmSheet(context, title: 'Delete role “${r['name']}”?', body: 'Only roles with no members can be deleted.', action: 'Delete', run: () => api.delete('/roles/${r['id']}'))) await reload();
                    },
                    child: Text('Delete', style: TextStyle(color: t.bad)),
                  ),
              ]),
          ]),
        ),
    ];
  }
}

// ── Master entry ─────────────────────────────────────────────────────────

class MasterScreen extends StatefulWidget {
  const MasterScreen({super.key, required this.api});
  final Api api;
  @override
  State<MasterScreen> createState() => _MasterScreenState();
}

class _MasterScreenState extends State<MasterScreen> {
  String _tab = 'setup';
  Api get api => widget.api;

  Future<Json> _load() async => _tab == 'setup'
      ? await api.get('/setup/checklist') as Json
      : {'subjects': await api.get('/subjects'), 'classes': await api.get('/classes')};

  @override
  Widget build(BuildContext context) => LoadPage<Json>(
        key: ValueKey(_tab),
        title: 'Master entry',
        sub: 'Everything the school sets up once',
        load: _load,
        children: (context, d, reload) => [
          Tabs(items: const {'setup': 'Setup checklist', 'subjects': 'Subjects'}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ...(_tab == 'setup' ? _setup(d, reload) : subjectList(context, api, d, reload)),
        ],
      );

  List<Widget> _setup(Json c, Reload reload) {
    final t = Tk.of(context);
    int n(String k) => numberOf(c[k]).toInt();
    Widget academics([String tab = 'classes']) => ClassesScreen(api: api, tab: tab);
    final list = <(String, bool, String, Widget Function()?, bool)>[
      ('Academic year', c['year'] != null, c['year'] != null ? 'Current: ${c['year']}' : 'No current year', () => academics('years'), true),
      ('Classes and sections', n('sections') > 0, '${n('classes')} classes, ${n('sections')} sections', academics, true),
      ('Class teachers', n('sections') > 0 && n('sectionsWithoutTeacher') == 0, n('sectionsWithoutTeacher') > 0 ? '${n('sectionsWithoutTeacher')} sections have none' : 'All sections have one', academics, true),
      ('Subjects', n('subjects') > 0, '${n('subjects')} subjects', null, true),
      ('Teachers and staff', n('staff') > 1, '${n('staff')} people', () => StaffScreen(api: api), api.can('users.read')),
      ('Students', n('students') > 0, '${n('students')} students', () => StudentsScreen(api: api), api.can('students.read')),
      ('Bell timings', n('periods') > 0, '${n('periods')} periods a day', () => TimetableScreen(api: api), true),
      ('Timetable', n('timetable') > 0, n('timetable') > 0 ? '${n('timetable')} periods filled' : 'Nothing filled', () => TimetableScreen(api: api), true),
      ('Fees', n('feeHeads') > 0 && n('feeAmounts') > 0, '${n('feeHeads')} fee heads, ${n('feeAmounts')} class amounts', () => FeeStructureScreen(api: api), api.can('fees.read')),
      ('Holidays', n('holidays') > 0, '${n('holidays')} holidays', () => academics('holidays'), true),
      ('School logo', c['logo'] == true, c['logo'] == true ? 'Added' : 'Not added', () => SettingsScreen(api: api), api.can('settings.read')),
    ].where((r) => r.$5).toList();
    return [
      CardBox(
        title: '${list.where((r) => r.$2).length} of ${list.length} done',
        pad: false,
        child: RowList([
          for (final (label, done, note, page, _) in list)
            ListRow(
              leading: Icon(done ? Icons.check_circle : Icons.circle_outlined, color: done ? t.ok : t.text3, semanticLabel: done ? 'Done' : 'To do'),
              trailing: Icon(Icons.chevron_right_rounded, size: 18, color: t.text3),
              onTap: () async {
                if (page == null) return setState(() => _tab = 'subjects');
                await push(context, page());
                await reload();
              },
              child: RowText(label, lines: [note]),
            ),
        ]),
      ),
    ];
  }
}
