import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/api_client.dart';
import '../../core/nav.dart';
import '../../core/push.dart';
import '../../core/realtime.dart';
import '../auth/auth_provider.dart';
import '../reporter/rep_form.dart';
import '../tech/tech_job_screen.dart';
import '../reporter/rep_report_detail.dart';

/// The signed-in user's notifications: list, unread count, read state.
/// New ones arrive over the live connection; the list is reloaded when the
/// app comes back to the foreground.
class NotificationsController extends ChangeNotifier with WidgetsBindingObserver {
  List<Map<String, dynamic>> items = [];
  int unread = 0;
  bool hasMore = false;
  bool loading = false;
  String? error;
  String? _userId;
  StreamSubscription<Map<String, dynamic>>? _sub;

  NotificationsController() {
    WidgetsBinding.instance.addObserver(this);
    _sub = Realtime.instance.notifications.listen((n) {
      if (_userId == null || n['userId'] != _userId) return;
      if (items.any((x) => x['id'] == n['id'])) return;
      items = [n, ...items];
      unread += 1;
      notifyListeners();
    });
  }

  /// Called by the home screens; loads once per signed-in account.
  void start(String userId) {
    if (_userId == userId) return;
    _userId = userId;
    items = [];
    unread = 0;
    load();
  }

  void clear() {
    _userId = null;
    items = [];
    unread = 0;
    notifyListeners();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _userId != null) load(silent: true);
  }

  Future<void> load({bool silent = false}) async {
    if (!silent) {
      loading = true;
      error = null;
      notifyListeners();
    }
    try {
      final res = await ApiClient.instance.dio.get('/notifications', queryParameters: {'limit': 30});
      items = List<Map<String, dynamic>>.from(
          (res.data['items'] as List).map((e) => Map<String, dynamic>.from(e)));
      unread = res.data['unread'] as int;
      hasMore = res.data['hasMore'] as bool;
      error = null;
    } catch (e) {
      if (!silent) error = errorMessage(e);
    }
    loading = false;
    notifyListeners();
  }

  Future<void> loadMore() async {
    if (items.isEmpty) return;
    final res = await ApiClient.instance.dio.get('/notifications',
        queryParameters: {'limit': 30, 'before': items.last['createdAt']});
    final more = (res.data['items'] as List).map((e) => Map<String, dynamic>.from(e));
    items = [...items, ...more.where((n) => !items.any((x) => x['id'] == n['id']))];
    hasMore = res.data['hasMore'] as bool;
    notifyListeners();
  }

  Future<void> markRead(Map<String, dynamic> n) async {
    if (n['readAt'] != null) return;
    n['readAt'] = DateTime.now().toIso8601String();
    unread = unread > 0 ? unread - 1 : 0;
    notifyListeners();
    try {
      final res = await ApiClient.instance.dio.post('/notifications/${n['id']}/read');
      unread = res.data['unread'] as int;
      notifyListeners();
    } catch (_) {}
  }

  Future<void> markAllRead() async {
    await ApiClient.instance.dio.post('/notifications/read-all');
    final now = DateTime.now().toIso8601String();
    for (final n in items) {
      n['readAt'] ??= now;
    }
    unread = 0;
    notifyListeners();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _sub?.cancel();
    super.dispose();
  }
}

/// Opens the screen a notification is about (from the list or a push tap).
Future<void> openNotificationTarget(Map<String, dynamic> data) async {
  final nav = navigatorKey.currentState;
  final context = navigatorKey.currentContext;
  if (nav == null || context == null) return;
  final role = context.read<AuthProvider>().user?.role;
  final formId = data['formId'] as String?;
  final jobId = data['jobOrderId'] as String?;
  final reportId = data['reportId'] as String?;
  Widget? screen;
  if (role == 'TECHNICIAN' && jobId != null && jobId.isNotEmpty) {
    screen = TechJobScreen(jobId: jobId);
  } else if (role == 'REPORTER' && formId != null && formId.isNotEmpty) {
    screen = RepFormDetailScreen(formId: formId);
  } else if (role == 'REPORTER' && reportId != null && reportId.isNotEmpty) {
    screen = RepReportDetailScreen(reportId: reportId);
  }
  if (screen != null) await nav.push(MaterialPageRoute(builder: (_) => screen!));
}

/// Starts the notifications for the signed-in account and opens the screen
/// for pushes the user taps. Wrap each home screen with it.
class NotificationsScope extends StatefulWidget {
  final Widget child;
  const NotificationsScope({super.key, required this.child});

  @override
  State<NotificationsScope> createState() => _NotificationsScopeState();
}

class _NotificationsScopeState extends State<NotificationsScope> {
  StreamSubscription<Map<String, dynamic>>? _opened;
  StreamSubscription<Map<String, dynamic>>? _live;

  @override
  void initState() {
    super.initState();
    final me = context.read<AuthProvider>().user?.id;
    final ctrl = context.read<NotificationsController>();
    _live = Realtime.instance.notifications.listen((n) {
      if (!mounted || n['userId'] != me) return;
      final messenger = ScaffoldMessenger.of(context);
      // only the newest is shown; it closes by itself
      messenger.clearSnackBars();
      final screen = MediaQuery.sizeOf(context).width;
      messenger.showSnackBar(SnackBar(
        behavior: SnackBarBehavior.floating,
        // no wider than the page content on tablets
        width: screen > 600 ? 528 : null,
        duration: const Duration(seconds: 5),
        persist: false,
        content: Text('${n['title']}: ${n['body']}', maxLines: 2, overflow: TextOverflow.ellipsis),
        action: SnackBarAction(
          label: 'View',
          onPressed: () {
            ctrl.markRead(n);
            openNotificationTarget(n);
          },
        ),
      ));
    });
    // after the first frame: loading notifies listeners, which is not
    // allowed while the widget tree is still being built
    if (me != null) WidgetsBinding.instance.addPostFrameCallback((_) => ctrl.start(me));
    _opened = PushService.instance.opened.listen((data) {
      ctrl.load(silent: true);
      openNotificationTarget(data);
    });
  }

  @override
  void dispose() {
    _opened?.cancel();
    _live?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
