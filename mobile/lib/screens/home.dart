import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';
import 'contact.dart';
import 'extras.dart';
import 'fees.dart';
import 'library.dart';
import 'school.dart';

/// One tile on the home screen. [module] hides it when the school's plan leaves it out.
class Feature {
  const Feature(this.label, this.icon, this.page, {this.module});
  final String label;
  final IconData icon;
  final Widget Function(Api api, Json child) page;
  final String? module;
}

final features = <Feature>[
  Feature('Attendance', Icons.how_to_reg, (a, c) => AttendanceScreen(api: a, child: c)),
  Feature('Fees', Icons.currency_rupee, (a, c) => FeesScreen(api: a, child: c)),
  Feature('Homework', Icons.edit_note, (a, c) => HomeworkScreen(api: a, child: c), module: 'homework'),
  Feature('Timetable', Icons.schedule, (a, c) => TimetableScreen(api: a, child: c), module: 'timetable'),
  Feature('Leave', Icons.event_busy, (a, c) => LeaveScreen(api: a, child: c)),
  Feature('Results', Icons.emoji_events, (a, c) => ResultsScreen(api: a, child: c), module: 'exams'),
  Feature('Messages', Icons.chat, (a, c) => MessagesScreen(api: a, child: c), module: 'messages'),
  Feature('Pickup pass', Icons.badge, (a, c) => PickupScreen(api: a, child: c), module: 'pickup'),
  Feature('School bus', Icons.directions_bus, (a, c) => BusScreen(api: a, child: c), module: 'transport'),
  Feature('Library', Icons.menu_book, (a, c) => LibraryScreen(api: a, child: c), module: 'library'),
  Feature('Ask a teacher', Icons.help_outline, (a, c) => QuestionsScreen(api: a, child: c)),
  Feature('Counsellor', Icons.volunteer_activism, (a, c) => CounsellorScreen(api: a, child: c), module: 'counsellor'),
  Feature('Practice cards', Icons.style, (a, c) => FlashcardsScreen(api: a, child: c)),
  Feature('E-books', Icons.auto_stories, (a, c) => EbooksScreen(api: a, child: c)),
  Feature('House & clubs', Icons.groups, (a, c) => ActivitiesScreen(api: a, child: c), module: 'sports'),
  Feature('Career quiz', Icons.explore, (a, c) => CareerScreen(api: a, child: c)),
  Feature('Surveys', Icons.poll, (a, c) => SurveysScreen(api: a)),
  Feature('Scholarship', Icons.school, (a, c) => ScholarshipScreen(api: a, child: c)),
  Feature('School store', Icons.storefront, (a, c) => StoreScreen(api: a, child: c), module: 'store'),
  Feature('Circulars', Icons.campaign, (a, c) => CircularsScreen(api: a)),
  Feature('Feedback', Icons.star_outline, (a, c) => FeedbackScreen(api: a, child: c)),
];

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.api, required this.onSignedOut});
  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  String? _childId;

  Future<Json> _load() async {
    final api = widget.api;
    try {
      await api.loadMe();
    } on ApiException catch (e) {
      if (e.status == 401 || e.status == 403) widget.onSignedOut();
      rethrow;
    }
    return await api.get('/parent/home') as Json;
  }

  Future<void> _open(Widget page, Reload reload) async {
    await Navigator.push(context, MaterialPageRoute<void>(builder: (_) => page));
    if (mounted) await reload();
  }

  @override
  Widget build(BuildContext context) {
    final api = widget.api;
    return LoadPage<Json>(
      title: 'VidyaOS',
      load: _load,
      actions: [
        Builder(
          builder: (context) => IconButton(
            tooltip: 'Notifications',
            icon: const Icon(Icons.notifications_none),
            onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => NotificationsScreen(api: api))),
          ),
        ),
        IconButton(
          tooltip: 'Change password',
          icon: const Icon(Icons.key),
          onPressed: () => _changePassword(),
        ),
        IconButton(
          tooltip: 'Sign out',
          icon: const Icon(Icons.logout),
          onPressed: () async {
            await api.signOut();
            widget.onSignedOut();
          },
        ),
      ],
      children: (context, data, reload) {
        final kids = rows(data['children']);
        if (kids.isEmpty) return const [Empty('No children are linked to this account. Please contact the school office.')];
        final kid = kids.firstWhere((k) => k['id'] == _childId, orElse: () => kids.first);
        final today = switch (kid['todayStatus']) {
          'P' => 'Present',
          'A' => 'Absent',
          'L' => 'Late',
          'H' => 'Half day',
          _ => 'Not marked yet',
        };
        final invoice = kid['nextInvoice'] as Json?;
        final unread = numberOf(data['unreadNotifications']);
        return [
          Text('${(api.me?['school'] as Map?)?['name'] ?? ''}', style: Theme.of(context).textTheme.titleMedium),
          if (kids.length > 1)
            Wrap(spacing: 8, children: [
              for (final k in kids)
                ChoiceChip(
                  label: Text('${k['firstName']}'),
                  selected: k['id'] == kid['id'],
                  onSelected: (_) => setState(() => _childId = k['id'] as String),
                ),
            ]),
          Card(
            child: ListTile(
              leading: CircleAvatar(child: Text('${kid['firstName']}'.characters.take(1).toString())),
              title: Text('${kid['firstName']} ${kid['lastName']}'),
              subtitle: Text([
                '${kid['className']}-${kid['sectionName']}',
                if (kid['rollNo'] != null) 'Roll ${kid['rollNo']}',
                if (kid['classTeacherName'] != null) '${kid['classTeacherName']}',
              ].join(' · ')),
            ),
          ),
          if (data['holiday'] != null) Note('School is closed today for ${data['holiday']}.'),
          Stats([
            ('Today', data['holiday'] != null ? 'Holiday' : today),
            ('Attendance (year)', kid['yearPercent'] == null ? '—' : '${kid['yearPercent']}%'),
            ('Fees due', rupees(kid['duePaise'])),
          ]),
          if (invoice != null)
            Item(
              title: '${invoice['periodLabel']} · ${rupees(invoice['balancePaise'])}',
              subtitle: invoice['status'] == 'overdue' ? 'Overdue' : 'Due ${date(invoice['dueDate'])}',
              leading: const Icon(Icons.currency_rupee),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => _open(FeesScreen(api: api, child: kid), reload),
            ),
          if (unread > 0)
            Item(
              title: '$unread new notification${unread == 1 ? '' : 's'}',
              leading: const Icon(Icons.notifications_active),
              onTap: () => _open(NotificationsScreen(api: api), reload),
            ),
          const SizedBox(height: 8),
          GridView.extent(
            maxCrossAxisExtent: 130,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            childAspectRatio: 1.05,
            children: [
              for (final f in features.where((f) => api.hasModule(f.module)))
                Card(
                  child: InkWell(
                    onTap: () => _open(f.page(api, kid), reload),
                    child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                      Icon(f.icon, color: Theme.of(context).colorScheme.primary),
                      const SizedBox(height: 6),
                      Text(f.label, textAlign: TextAlign.center, style: Theme.of(context).textTheme.labelMedium),
                    ]),
                  ),
                ),
            ],
          ),
          const Heading('Latest from school'),
          if (rows(data['circulars']).isEmpty) const Empty('No circulars yet.'),
          for (final c in rows(data['circulars']))
            Item(
              title: '${c['title']}',
              subtitle: '${date(c['publishedAt'])} · ${c['preview']}',
              leading: Icon(c['readAt'] == null ? Icons.mark_email_unread : Icons.campaign),
              onTap: () => _open(CircularScreen(api: api, id: c['id'] as String), reload),
            ),
        ];
      },
    );
  }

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
}
