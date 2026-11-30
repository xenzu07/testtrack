import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';
import '../features/tech/v2.dart';

const _channel = MethodChannel('facilitrack/open');

/// Asks before leaving the app for a browser. Returns false when the user
/// says no, so nothing (such as a short-lived PDF link) is made for nothing.
Future<bool> confirmOpenInBrowser(BuildContext context, {required String what}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text('Open in a browser?', style: v2Text(size: 18, weight: FontWeight.w700, color: ctx.v.tx)),
      content: Text(
        '$what opens outside FACILITRACK, in a web browser. '
        'Choose the browser on the next screen.',
        style: v2Text(color: ctx.v.tx2, height: 1.45),
      ),
      actions: [
        V2Button('Cancel', kind: BtnKind.ghost, onPressed: () => Navigator.pop(ctx, false)),
        V2Button('Choose browser', kind: BtnKind.pri, onPressed: () => Navigator.pop(ctx, true)),
      ],
    ),
  );
  return ok == true;
}

/// Opens [url] in a browser the user picks. On Android this is the system
/// "Open with" chooser (every time, even when a default browser is set); on
/// other platforms the default browser opens.
Future<bool> openInChosenBrowser(Uri url, {String title = 'Open with'}) async {
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
    try {
      final shown = await _channel.invokeMethod<bool>('chooser', {'url': url.toString(), 'title': title});
      if (shown == true) return true;
    } on MissingPluginException {
      // older build without the chooser: fall back to the default browser
    } on PlatformException {
      // same
    }
  }
  return launchUrl(url, mode: LaunchMode.externalApplication);
}
