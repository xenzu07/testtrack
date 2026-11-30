import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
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
///   background      lets pushes arrive on phones that stop closed apps
///                   to save battery (Android only)
///
/// Gallery photos need no permission: Android and iOS let the user pick them
/// in the system photo picker.
class AppPermissions {
  AppPermissions._();

  static bool get _mobile =>
      !kIsWeb && (defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS);
  static bool get _android => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  static const notificationsWhy =
      'FACILITRACK sends you updates about your reports and jobs: when a job is offered, '
      'when work starts or is finished, and when the GSO accepts or declines a request. '
      'They also arrive when the app is closed.';
  static const cameraWhy = 'The camera is used to take a photo of the problem or of the finished work.';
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
    final st = await p.status;
    return st.isGranted || st.isLimited;
  }

  /// Explains [why], then asks. Returns whether the permission is allowed.
  static Future<bool> ensure(
    Permission p, {
    required String title,
    required String why,
    BuildContext? context,
  }) async {
    if (!_mobile) return true;
    var st = await p.status;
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

  static const _askedKey = 'permissions_asked_v1';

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
    if (on) await background();
  }
}
