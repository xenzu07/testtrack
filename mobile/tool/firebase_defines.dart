// Makes dart_defines.json (the Firebase settings the app is built with) from
// the google-services.json downloaded from the Firebase console
// (Project settings > Your apps > Android app > google-services.json).
//
//   dart run tool/firebase_defines.dart path/to/google-services.json
//   flutter build apk --release --dart-define-from-file=dart_defines.json \
//     --dart-define=API_URL=https://facilitrack-api.onrender.com
//
// dart_defines.json is not committed (see .gitignore). Without it the app
// still builds, with phone push turned off.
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
  stdout.writeln('Wrote dart_defines.json for Firebase project ${project['project_id']}.');
}
