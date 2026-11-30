// Makes the Firebase settings the app is built with, from the
// google-services.json downloaded from the Firebase console
// (Project settings > Your apps > Android app > google-services.json):
//
//   dart_defines.json   for the Dart side (--dart-define-from-file)
//   android/app/src/main/res/values/firebase_config.xml
//                       for Android itself: with it Firebase starts when a
//                       push arrives while the app is completely closed, so
//                       Android can show it. Without it pushes only arrive
//                       while the app is open or in the background.
//
//   dart run tool/firebase_defines.dart path/to/google-services.json
//   flutter build apk --release --dart-define-from-file=dart_defines.json \
//     --dart-define=API_URL=https://facilitrack-api.onrender.com
//
// Neither file is committed (see .gitignore). Without them the app still
// builds, with phone push turned off.
import 'dart:convert';
import 'dart:io';

const package = 'ph.edu.cvsu.facilitrack_mobile';

void main(List<String> args) {
  if (args.isEmpty) {
    stderr.writeln('Usage: dart run tool/firebase_defines.dart path/to/google-services.json');
    exit(64);
  }
  final j = jsonDecode(File(args.first).readAsStringSync()) as Map<String, dynamic>;
  final project = j['project_info'] as Map<String, dynamic>;
  final client = (j['client'] as List).cast<Map<String, dynamic>>().firstWhere(
        (c) => c['client_info']['android_client_info']['package_name'] == package,
        orElse: () => throw StateError('google-services.json has no Android app "$package"'),
      );
  final defines = {
    'FIREBASE_API_KEY': (client['api_key'] as List).first['current_key'],
    'FIREBASE_APP_ID': client['client_info']['mobilesdk_app_id'],
    'FIREBASE_MESSAGING_SENDER_ID': project['project_number'],
    'FIREBASE_PROJECT_ID': project['project_id'],
  };
  File('dart_defines.json').writeAsStringSync(const JsonEncoder.withIndent('  ').convert(defines));

  // the resource names Firebase reads at start-up (FirebaseOptions.fromResource)
  String esc(Object? v) => '$v'.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  final values = {
    'google_app_id': defines['FIREBASE_APP_ID'],
    'google_api_key': defines['FIREBASE_API_KEY'],
    'gcm_defaultSenderId': defines['FIREBASE_MESSAGING_SENDER_ID'],
    'project_id': defines['FIREBASE_PROJECT_ID'],
    if (project['storage_bucket'] != null) 'google_storage_bucket': project['storage_bucket'],
  };
  File('android/app/src/main/res/values/firebase_config.xml').writeAsStringSync([
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- Made by tool/firebase_defines.dart; not committed. -->',
    '<resources>',
    for (final e in values.entries) '    <string name="${e.key}" translatable="false">${esc(e.value)}</string>',
    '</resources>',
    '',
  ].join('\n'));
  stdout.writeln('Wrote dart_defines.json and firebase_config.xml for Firebase project ${project['project_id']}.');
}
