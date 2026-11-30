import 'dart:io' show Platform;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../features/tech/v2.dart';
import 'nav.dart';

/// Phone permissions, asked the polite way: the app first says what it needs
/// and why, and only then shows the phone's own permission prompt. When a
/// permission was turned off for good, it offers to open the phone settings.
///
///   notifications   job and report updates, also while the app is closed
///   camera          photos of the problem and of the finished work
///   gallery         choosing an existing photo (Android 13+: photos and
///                   videos, or only selected ones; older: storage)
///   background      lets pushes arrive on phones that stop closed apps
///                   to save battery (Android only)
///   autostart       the phone maker's "Autostart" page (Xiaomi, Oppo, Vivo,
///                   realme, Huawei...): without it those phones stop the
///                   app when it is swiped away, and its pushes with it
class AppPermissions {
  AppPermissions._();

  static const _native = MethodChannel('facilitrack/open');
  static int? _sdk;
  static Future<int> _sdkInt() async {
    if (_sdk != null) return _sdk!;
    try {
      _sdk = await _native.invokeMethod<int>('sdkInt') ?? 33;
    } catch (_) {
      _sdk = 33;
    }
    return _sdk!;
  }

  /// The gallery permission for this phone.
  static Future<Permission> galleryPermission() async =>
      _android && await _sdkInt() < 33 ? Permission.storage : Permission.photos;

  // widget tests pretend to be Android but have no phone behind them
  static final bool _test = !kIsWeb && Platform.environment.containsKey('FLUTTER_TEST');
  static bool get _mobile =>
      !_test &&
      !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS);
  static bool get _android => _mobile && defaultTargetPlatform == TargetPlatform.android;

  static const notificationsWhy =
      'FACILITRACK sends you updates about your reports and jobs: when a job is offered, '
      'when work starts or is finished, and when the GSO accepts or declines a request. '
      'They also arrive when the app is closed.';
  static const cameraWhy = 'The camera is used to take a photo of the problem or of the finished work.';
  static const galleryWhy = 'Access to your photos is used to attach a picture you already took of the problem or of the finished work.';
  static const autostartWhy =
      'On this phone, FACILITRACK also needs to be allowed to start automatically. Otherwise the phone stops it '
      'when you swipe it away, and notifications only arrive after you open the app again. '
      'On the next screen, turn FACILITRACK on.';
  static const backgroundWhy =
      'Some phones stop closed apps to save battery, so their notifications arrive late or not at all. '
      'Allow FACILITRACK to run in the background so updates reach you right away.';

  /// Notifications (Android 13+ and iOS ask; older Android allows them).
  static Future<bool> notifications({BuildContext? context}) => ensure(
        Permission.notification,
        title: 'Allow notifications?',
        why: notificationsWhy,
        context: context,
      );

  static Future<bool> camera({BuildContext? context}) => ensure(
        Permission.camera,
        title: 'Allow the camera?',
        why: cameraWhy,
        context: context,
      );

  static Future<bool> gallery({BuildContext? context}) async {
    final p = await galleryPermission();
    if (context != null && !context.mounted) return false;
    return ensure(p, title: 'Allow access to your photos?', why: galleryWhy, context: context);
  }

  /// Whether this phone has a maker's Autostart page (Android only).
  static Future<bool> hasAutostart() async {
    if (!_android) return false;
    try {
      return await _native.invokeMethod<bool>('hasAutostart') ?? false;
    } catch (_) {
      return false;
    }
  }

  /// Explains, then opens the maker's Autostart page. There is no way to
  /// read that setting back, so this only opens it.
  static Future<void> autostart({BuildContext? context}) async {
    if (!await hasAutostart()) return;
    final ctx = context ?? navigatorKey.currentContext;
    if (ctx == null || !ctx.mounted) return;
    final go = await _explain(ctx, 'Allow Autostart?', autostartWhy, 'Open setting');
    if (go != true) return;
    try {
      await _native.invokeMethod<bool>('openAutostart');
    } catch (_) {}
  }

  /// Battery saving exemption, so pushes are not held back (Android only).
  static Future<bool> background({BuildContext? context}) async {
    if (!_android) return true;
    return ensure(
      Permission.ignoreBatteryOptimizations,
      title: 'Keep notifications on time?',
      why: backgroundWhy,
      context: context,
    );
  }

  static Future<bool> granted(Permission p) async {
    if (!_mobile) return true;
    if (p == Permission.ignoreBatteryOptimizations && !_android) return true;
    final st = await _status(p);
    return st.isGranted || st.isLimited;
  }

  // without the permission plugin (desktop builds, widget tests) there is
  // nothing to ask: treat it as allowed
  static Future<PermissionStatus> _status(Permission p) async {
    try {
      return await p.status;
    } on MissingPluginException {
      return PermissionStatus.granted;
    }
  }

  /// Explains [why], then asks. Returns whether the permission is allowed.
  static Future<bool> ensure(
    Permission p, {
    required String title,
    required String why,
    BuildContext? context,
  }) async {
    if (!_mobile) return true;
    var st = await _status(p);
    if (st.isGranted || st.isLimited) return true;
    final ctx = context ?? navigatorKey.currentContext;
    if (ctx == null || !ctx.mounted) {
      st = await p.request();
      return st.isGranted || st.isLimited;
    }
    if (st.isPermanentlyDenied || st.isRestricted) {
      return _offerSettings(ctx, title, why);
    }
    final go = await _explain(ctx, title, why, 'Allow');
    if (go != true) return false;
    st = await p.request();
    if (st.isGranted || st.isLimited) return true;
    // "Don't allow" a second time turns the prompt off for good on Android
    if (st.isPermanentlyDenied && ctx.mounted) return _offerSettings(ctx, title, why);
    return false;
  }

  static Future<bool> _offerSettings(BuildContext ctx, String title, String why) async {
    final open = await _explain(
      ctx,
      title,
      '$why\n\nThis is turned off for FACILITRACK. You can allow it in the phone settings.',
      'Open settings',
    );
    if (open == true) await openAppSettings();
    return false;
  }

  static Future<bool?> _explain(BuildContext context, String title, String why, String yes) => showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(title, style: v2Text(size: 18, weight: FontWeight.w700, color: ctx.v.tx)),
          content: Text(why, style: v2Text(color: ctx.v.tx2, height: 1.45)),
          actions: [
            V2Button('Not now', kind: BtnKind.ghost, onPressed: () => Navigator.pop(ctx, false)),
            V2Button(yes, kind: BtnKind.pri, onPressed: () => Navigator.pop(ctx, true)),
          ],
        ),
      );

  // ------------------------------------------------------- after sign-in

  // v2: also Autostart, so phones that answered v1 are asked once more
  static const _askedKey = 'permissions_asked_v2';

  /// Once per install, right after the first sign-in: notifications, then
  /// (Android) background running. "Not now" is respected; both can be turned
  /// on later from Profile > App permissions.
  static Future<void> askOnce() async {
    if (!_mobile) return;
    final prefs = await SharedPreferences.getInstance();
    if (prefs.getBool(_askedKey) == true) return;
    // wait for the home screen, so the explanation has somewhere to show
    for (var i = 0; i < 20 && navigatorKey.currentContext == null; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 250));
    }
    if (navigatorKey.currentContext == null) return;
    await prefs.setBool(_askedKey, true);
    final on = await notifications();
    if (on) {
      await background();
      await autostart();
    }
  }
}
