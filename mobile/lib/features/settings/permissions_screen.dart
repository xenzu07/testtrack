import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';
import '../../core/permissions.dart';
import '../../core/push.dart';
import '../tech/v2.dart';

/// Profile > App permissions: what the app may use, and a way to allow it.
/// Re-reads the settings when the user comes back from the phone settings.
class PermissionsScreen extends StatefulWidget {
  const PermissionsScreen({super.key});

  @override
  State<PermissionsScreen> createState() => _PermissionsScreenState();
}

class _PermissionsScreenState extends State<PermissionsScreen> with WidgetsBindingObserver {
  static bool get _android => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
  final on = <Permission, bool>{};
  Permission? gallery;
  bool autostart = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (s == AppLifecycleState.resumed) load();
  }

  Future<void> load() async {
    final g = await AppPermissions.galleryPermission();
    final hasAutostart = await AppPermissions.hasAutostart();
    final next = <Permission, bool>{
      Permission.notification: await AppPermissions.granted(Permission.notification),
      Permission.camera: await AppPermissions.granted(Permission.camera),
      g: await AppPermissions.granted(g),
      if (_android) Permission.ignoreBatteryOptimizations: await AppPermissions.granted(Permission.ignoreBatteryOptimizations),
    };
    if (!mounted) return;
    setState(() {
      gallery = g;
      autostart = hasAutostart;
      on
        ..clear()
        ..addAll(next);
    });
  }

  Future<void> allow(Permission p) async {
    final Future<bool> asking = p == Permission.notification
        ? AppPermissions.notifications(context: context)
        : p == Permission.camera
            ? AppPermissions.camera(context: context)
            : p == gallery
                ? AppPermissions.gallery(context: context)
                : AppPermissions.background(context: context);
    final ok = await asking;
    // notifications now allowed: register this phone for pushes
    if (ok && p == Permission.notification) await PushService.instance.register();
    await load();
  }

  @override
  Widget build(BuildContext context) {
    return V2Scope(
      child: Builder(builder: (context) {
        final c = context.v;
        Widget item(Permission p, String icon, String title, String why) {
          final allowed = on[p];
          return MCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                V2Icon(icon, size: 20, color: c.tx3),
                const SizedBox(width: 10),
                Expanded(child: Text(title, style: v2Text(size: 15, weight: FontWeight.w700, color: c.tx))),
                if (allowed != null)
                  V2Tag(allowed ? 'Allowed' : 'Off', tone: allowed ? TagTone.good : TagTone.warn),
              ]),
              const SizedBox(height: 8),
              Text(why, style: v2Text(size: 13.5, color: c.tx2, height: 1.45)),
              if (allowed == false) ...[
                const SizedBox(height: 12),
                V2Button('Allow', kind: BtnKind.pri, block: true, onPressed: () => allow(p)),
              ],
            ]),
          );
        }

        return Scaffold(
          backgroundColor: c.bg,
          body: Column(children: [
            const BackTop('App permissions'),
            Expanded(
              child: MBody(onRefresh: load, children: [
                item(Permission.notification, V2Icons.bell, 'Notifications', AppPermissions.notificationsWhy),
                item(Permission.camera, V2Icons.camera, 'Camera', AppPermissions.cameraWhy),
                if (gallery != null) item(gallery!, V2Icons.image, 'Photos', AppPermissions.galleryWhy),
                if (_android)
                  item(Permission.ignoreBatteryOptimizations, V2Icons.bolt, 'Run in the background',
                      AppPermissions.backgroundWhy),
                if (autostart)
                  MCard(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        V2Icon(V2Icons.bolt, size: 20, color: c.tx3),
                        const SizedBox(width: 10),
                        Expanded(child: Text('Autostart', style: v2Text(size: 15, weight: FontWeight.w700, color: c.tx))),
                      ]),
                      const SizedBox(height: 8),
                      Text(AppPermissions.autostartWhy, style: v2Text(size: 13.5, color: c.tx2, height: 1.45)),
                      const SizedBox(height: 12),
                      V2Button('Open setting', kind: BtnKind.pri, block: true,
                          onPressed: () => AppPermissions.autostart(context: context)),
                    ]),
                  ),
              ]),
            ),
          ]),
        );
      }),
    );
  }
}
