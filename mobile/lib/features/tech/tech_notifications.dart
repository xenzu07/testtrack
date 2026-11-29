import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/push.dart';
import '../notifications/notifications.dart';
import 'v2.dart';

/// "12 min", "1 h", "yesterday" or "Nov 24".
String _ago(String iso) {
  final d = DateTime.tryParse(iso)?.toLocal();
  if (d == null) return '';
  final diff = DateTime.now().difference(d);
  if (diff.inMinutes < 1) return 'now';
  if (diff.inMinutes < 60) return '${diff.inMinutes} min';
  if (diff.inHours < 24) return '${diff.inHours} h';
  if (diff.inDays == 1) return 'yesterday';
  if (diff.inDays < 7) return '${diff.inDays} days';
  return shortLocalDay(iso);
}

/// Icon and colour for a notification, as in the design.
({String icon, Color color}) _look(Map n) {
  final title = '${n['title']}'.toLowerCase();
  switch (n['kind']) {
    case 'job.offered':
      return (icon: V2Icons.inbox, color: const Color(0xFF1F9D57));
    case 'job.withdrawn':
      return (icon: V2Icons.close, color: const Color(0xFF4F6258));
    case 'job.verified':
      return title.contains('rework')
          ? (icon: V2Icons.alert, color: const Color(0xFFD6456A))
          : (icon: V2Icons.check, color: const Color(0xFF1F9D57));
    case 'form.status':
      return title.contains('return') || title.contains('change')
          ? (icon: V2Icons.alert, color: const Color(0xFFD6456A))
          : (icon: V2Icons.doc, color: const Color(0xFF1F9D57));
    default:
      if (title.contains('verified') || title.contains('received') || title.contains('confirmed')) {
        return (icon: V2Icons.check, color: const Color(0xFF1F9D57));
      }
      if (title.contains('reopened') || title.contains('rework')) {
        return (icon: V2Icons.alert, color: const Color(0xFFD6456A));
      }
      if (title.contains('delayed') || title.contains('waiting') || title.contains('due') || title.contains('target')) {
        return (icon: V2Icons.clock, color: const Color(0xFFD9711A));
      }
      if (title.contains('started') || title.contains('progress') || title.contains('resumed') || title.contains('completed')) {
        return (icon: V2Icons.bolt, color: const Color(0xFFD9711A));
      }
      if (title.contains('job order') || title.contains('linked')) {
        return (icon: V2Icons.doc, color: const Color(0xFF2F6FE0));
      }
      return (icon: V2Icons.bell, color: const Color(0xFFD9711A));
  }
}

/// How many notifications show at first, and how many more per "Load older".
const notificationsPage = 5;

class TechNotificationsScreen extends StatefulWidget {
  const TechNotificationsScreen({super.key});

  @override
  State<TechNotificationsScreen> createState() => _TechNotificationsScreenState();
}

class _TechNotificationsScreenState extends State<TechNotificationsScreen> {
  int visible = notificationsPage;
  bool loadingOlder = false;

  // five more; older ones are fetched from the server when needed
  Future<void> showOlder(NotificationsController n) async {
    setState(() => loadingOlder = true);
    try {
      if (visible + notificationsPage > n.items.length && n.hasMore) await n.loadMore();
    } finally {
      if (mounted) {
        setState(() {
          visible += notificationsPage;
          loadingOlder = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return V2Scope(
      child: Builder(builder: (context) {
        final c = context.v;
        final n = context.watch<NotificationsController>();
        return Scaffold(
          backgroundColor: c.bg,
          body: Column(children: [
            BackTop(
              'Notifications',
              // only when something is unread; at the right edge, only as wide as its text
              trailing: n.unread > 0
                  ? Align(
                      alignment: Alignment.centerRight,
                      child: IntrinsicWidth(
                        child: V2Button('Mark all read', kind: BtnKind.ghost, size: BtnSize.sm, onPressed: n.markAllRead),
                      ),
                    )
                  : null,
            ),
            Expanded(
              child: MBody(
                bottom: 32,
                onRefresh: () async {
                  setState(() => visible = notificationsPage);
                  await n.load();
                },
                children: [
                  if (PushService.instance.state == 'denied')
                    Note.text(
                        'Notifications are blocked for FACILITRACK. Allow them in your phone settings to get alerts when the app is closed.',
                        icon: V2Icons.warning,
                        warn: true),
                  if (n.error != null) Note.text(n.error!, icon: V2Icons.alert),
                  if (n.loading && n.items.isEmpty)
                    Padding(padding: const EdgeInsets.all(32), child: Center(child: CircularProgressIndicator(color: c.ac)))
                  else if (n.items.isEmpty)
                    Note.text('You have no notifications yet.', icon: V2Icons.info)
                  else
                    CardRows([for (final item in n.items.take(visible)) _Row(item)]),
                  if (n.items.length > visible || n.hasMore)
                    V2Button(loadingOlder ? 'Loading...' : 'Load older',
                        block: true, onPressed: loadingOlder ? null : () => showOlder(n)),
                ],
              ),
            ),
          ]),
        );
      }),
    );
  }
}

class _Row extends StatelessWidget {
  final Map<String, dynamic> n;
  const _Row(this.n);

  @override
  Widget build(BuildContext context) {
    final c = context.v;
    final unread = n['readAt'] == null;
    final look = _look(n);
    // a 320 px phone: a smaller icon and tighter gaps give the text room
    final narrow = MediaQuery.sizeOf(context).width < 360;
    return Material(
      color: unread ? c.s2 : Colors.transparent,
      child: InkWell(
        onTap: () {
          context.read<NotificationsController>().markRead(n);
          openNotificationTarget(n);
        },
        // long-press: mark as read without opening
        onLongPress: unread
            ? () {
                context.read<NotificationsController>().markRead(n);
                v2Snack(context, 'Marked as read.');
              }
            : null,
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: narrow ? 12 : 16, vertical: 14),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            IconSquare(look.icon, look.color, size: narrow ? 34 : 40, iconSize: narrow ? 17 : 20, radius: narrow ? 10 : 12),
            SizedBox(width: narrow ? 10 : 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Expanded(
                    child: Text('${n['title']}', style: v2Text(size: 14.5, weight: FontWeight.w700, color: c.tx, height: 1.35)),
                  ),
                  const SizedBox(width: 8),
                  // the unread dot, then the time at the right edge (capped on narrow
                  // phones with large text); tap the dot to mark just this one as read
                  if (unread)
                    Semantics(
                      button: true,
                      label: 'Mark as read',
                      child: Tooltip(
                        message: 'Mark as read',
                        child: InkResponse(
                          radius: 18,
                          onTap: () => context.read<NotificationsController>().markRead(n),
                          child: const SizedBox(width: 22, height: 20, child: Align(alignment: Alignment.centerLeft, child: UnreadDot())),
                        ),
                      ),
                    ),
                  Padding(
                    padding: const EdgeInsets.only(top: 1),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 80),
                      child: Text(_ago(n['createdAt'] as String),
                          maxLines: 1,
                          softWrap: false,
                          overflow: TextOverflow.ellipsis,
                          textAlign: TextAlign.end,
                          style: v2Text(size: 12.5, color: c.tx3)),
                    ),
                  ),
                ]),
                const SizedBox(height: 2),
                Sub('${n['body']}', size: narrow ? 13 : 13.5),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}
