// Every technician and reporter screen, rendered with awkward sample data at
// common phone sizes (small to large, portrait and landscape, and a tablet)
// and with the phone's text size turned up. Any overflow ("BOTTOM OVERFLOWED
// BY 4 PIXELS" stripes) or other layout error fails the test, naming the
// screen, the size and the text scale.
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker_platform_interface/image_picker_platform_interface.dart';
import 'package:plugin_platform_interface/plugin_platform_interface.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:facilitrack_mobile/core/theme.dart';
import 'package:facilitrack_mobile/features/auth/auth_provider.dart';
import 'package:facilitrack_mobile/features/auth/login_screen.dart';
import 'package:facilitrack_mobile/features/notifications/notifications.dart';
import 'package:facilitrack_mobile/features/forms/signature_pad.dart';
import 'package:facilitrack_mobile/features/reporter/rep_archived.dart';
import 'package:facilitrack_mobile/features/tech/tech_history.dart';
import 'package:facilitrack_mobile/features/reporter/rep_form.dart';
import 'package:facilitrack_mobile/features/reporter/rep_home.dart';
import 'package:facilitrack_mobile/features/reporter/rep_new_report.dart';
import 'package:facilitrack_mobile/features/reporter/rep_report_detail.dart';
import 'package:facilitrack_mobile/features/survey/skills_survey_screen.dart';
import 'package:facilitrack_mobile/features/tech/tech_home.dart';
import 'package:facilitrack_mobile/features/tech/tech_job_screen.dart';
import 'package:facilitrack_mobile/features/tech/tech_notifications.dart';
import 'package:facilitrack_mobile/features/tech/v2.dart';
import 'support/fake_api.dart';

/// Phone and tablet sizes in logical pixels.
const devices = <String, Size>{
  'small phone 320x568': Size(320, 568),
  'Android 360x640': Size(360, 640),
  'iPhone 390x844': Size(390, 844),
  'large phone 430x932': Size(430, 932),
  'landscape 640x360': Size(640, 360),
  'tablet 768x1024': Size(768, 1024),
};

/// Normal text, and the phone's "large text" settings.
const textScales = [1.0, 1.3, 1.6];

// a 1 x 1 PNG for the camera
final _png = Uint8List.fromList([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
  0x89, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0xF8, 0xCF, 0xC0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0xC9, 0xFE, 0x92, 0xEF, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E,
  0x44, 0xAE, 0x42, 0x60, 0x82,
]);

class _FakePicker extends ImagePickerPlatform with MockPlatformInterfaceMixin {
  @override
  Future<XFile?> getImageFromSource({required ImageSource source, ImagePickerOptions options = const ImagePickerOptions()}) async =>
      XFile.fromData(_png, name: 'photo.png', mimeType: 'image/png');
}

AuthUser _user(String role) => AuthUser(
      id: 'me',
      fullName: role == 'TECHNICIAN' ? 'Ramon Cruz Villanueva' : 'Maria Clara Santos-Dela Cruz',
      role: role,
      email: role == 'TECHNICIAN' ? 'ramon.cruz.villanueva@cvsu.edu.ph' : 'maria.clara.santos@cvsu.edu.ph',
      userType: 'student',
      surveyKnown: true,
      surveyCompletedAt: '2026-11-03T00:00:00Z',
    );

Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 12; i++) {
    await tester.pump(const Duration(milliseconds: 60));
  }
}

/// Scrolls every vertical list on screen to the end, so content below the
/// fold is built and laid out too.
Future<void> _scrollAll(WidgetTester tester) async {
  for (final s in tester.stateList<ScrollableState>(find.byType(Scrollable))) {
    final p = s.position;
    if (p.axis == Axis.vertical && p.maxScrollExtent > 0) p.jumpTo(p.maxScrollExtent);
  }
  await _settle(tester);
}

/// Long lists build only what is near the screen: scrolls until [f] is built.
// "find.text(x).first" throws instead of finding nothing when x isn't built
bool _has(Finder f) {
  try {
    return f.evaluate().isNotEmpty;
  } catch (_) {
    return false;
  }
}

Future<void> _reveal(WidgetTester tester, Finder f) async {
  if (!_has(f)) {
    // the page's list, not the small scroll area inside a multi-line text box
    final lists = find.byWidgetPredicate((w) =>
        w is Scrollable && w.axisDirection == AxisDirection.down && w.restorationId != 'textfield');
    // scrolls by moving the list itself: a drag at the top would pull to
    // refresh and briefly replace the screen with a spinner
    ScrollPosition? page() {
      final all = tester.stateList<ScrollableState>(lists).toList()
        ..sort((a, b) => b.position.maxScrollExtent.compareTo(a.position.maxScrollExtent));
      return all.isEmpty ? null : all.first.position;
    }
    for (final dir in [-1.0, 1.0]) {
      for (var i = 0; i < 30 && !_has(f); i++) {
        final p = page();
        if (p == null) break;
        p.jumpTo((p.pixels + 200 * dir).clamp(p.minScrollExtent, p.maxScrollExtent));
        await tester.pump(const Duration(milliseconds: 50));
      }
    }
  }
  if (!_has(f)) throw StateError('nothing found: $f');
  await tester.ensureVisible(f.first);
  await tester.pump();
}

Future<void> _tap(WidgetTester tester, Finder f) async {
  await _reveal(tester, f);
  await tester.pump();
  await tester.tap(f.first, warnIfMissed: false);
  await _settle(tester);
}

/// Renders [home] at every size and text scale, runs [act] (taps, sheets),
/// and returns a description of every layout error.
Future<void> checkScreen(
  WidgetTester tester,
  String name,
  Widget Function() home, {
  String role = 'TECHNICIAN',
  Future<void> Function(WidgetTester t)? act,
}) async {
  final problems = <String>[];
  for (final d in devices.entries) {
    for (final scale in textScales) {
      tester.view.physicalSize = d.value;
      tester.view.devicePixelRatio = 1;
      final where = '$name on ${d.key}, text x$scale';
      final old = FlutterError.onError;
      FlutterError.onError = (e) {
        final first = e.exceptionAsString().split('\n').first;
        // where in our code: the widget Flutter names as the cause
        final at = RegExp(r'lib/[\w/]+\.dart:\d+').firstMatch(e.toString())?.group(0) ?? '';
        problems.add('$where: $first $at');
      };
      try {
        final auth = AuthProvider();
        await tester.pump();
        auth.user = _user(role);
        final notes = NotificationsController()..start('me');
        await tester.pumpWidget(MultiProvider(
          key: UniqueKey(),
          providers: [
            ChangeNotifierProvider.value(value: auth),
            ChangeNotifierProvider(create: (_) => ThemeController()),
            ChangeNotifierProvider.value(value: notes),
          ],
          child: MaterialApp(
            theme: AppTheme.dark(),
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(scale)),
              child: child!,
            ),
            home: home(),
          ),
        ));
        await _settle(tester);
        await _scrollAll(tester);
        if (act != null) await act(tester);
      } catch (e, st) {
        final line = RegExp(r'(lib/[\w/]+|screen_sizes_test)\.dart:\d+').allMatches('$st').map((m) => m.group(0)).take(2).join(' < ');
        problems.add('$where: ${'$e'.split('\n').first} $line');
      } finally {
        FlutterError.onError = old;
      }
    }
  }
  tester.view.reset();
  expect(problems.toSet().toList(), isEmpty);
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    useFakeServer();
    fakeServer.respond = null;
    ImagePickerPlatform.instance = _FakePicker();
  });

  group('technician', () {
    testWidgets('Home and every tab', (t) async {
      await checkScreen(t, 'Tech home', () => const TechShell(), act: (t) async {
        for (final tab in ['History', 'My Stats', 'Profile']) {
          await _tap(t, find.text(tab).last);
          await _scrollAll(t);
        }
      });
    });

    for (final s in [
      ('new offer', 'ASSIGNED', 'PENDING'),
      ('ready to start', 'ASSIGNED', 'ACCEPTED'),
      ('in progress', 'IN_PROGRESS', 'ACCEPTED'),
      ('paused', 'DELAYED', 'ACCEPTED'),
      ('waiting for the check', 'COMPLETED', 'ACCEPTED'),
    ]) {
      testWidgets('Job detail, ${s.$1}', (t) async {
        fakeServer.respond = (o) => o.path.startsWith('/job-orders/j') ? job(s.$2, answer: s.$3) : null;
        await checkScreen(t, 'Job ${s.$1}', () => const TechJobScreen(jobId: 'j1'));
      });
    }

    testWidgets('Job sheets: decline, update, finish, delay', (t) async {
      fakeServer.respond = (o) => o.path.startsWith('/job-orders/j') ? job('IN_PROGRESS') : null;
      await checkScreen(t, 'Job sheets', () => const TechJobScreen(jobId: 'j1'), act: (t) async {
        await _tap(t, find.widgetWithText(V2Button, 'Update'));
        await _tap(t, find.text('Gallery'));
        await _scrollAll(t);
        await _tap(t, find.text('Cancel'));
        await _tap(t, find.widgetWithText(V2Button, 'Finish job'));
        await _tap(t, find.text('Camera'));
        await _scrollAll(t);
        await _tap(t, find.text('Cancel'));
        await _tap(t, find.byTooltip('More: report a delay'));
        await _tap(t, find.text('Report a delay'));
        await _scrollAll(t);
        await _tap(t, find.text('Needs another trade'));
        await _tap(t, find.text('Cancel'));
      });
      fakeServer.respond = (o) => o.path.startsWith('/job-orders/j') ? job('ASSIGNED', answer: 'PENDING') : null;
      await checkScreen(t, 'Decline sheet', () => const TechJobScreen(jobId: 'j1'), act: (t) async {
        await _tap(t, find.text('Decline'));
        await _tap(t, find.text('Too many jobs'));
        await _scrollAll(t);
      });
    });

    testWidgets('Notifications', (t) async {
      await checkScreen(t, 'Notifications', () => const TechNotificationsScreen());
    });

    testWidgets('Notifications: tap the dot to mark one as read', (t) async {
      final posted = <String>[];
      fakeServer.respond = (o) {
        if (o.method == 'POST' && o.path.startsWith('/notifications/')) {
          posted.add(o.path);
          return {'unread': 3};
        }
        return null;
      };
      await checkScreen(t, 'Mark one read', () => const TechNotificationsScreen(), act: (t) async {
        await _tap(t, find.byTooltip('Mark as read').first);
      });
      expect(posted, isNotEmpty);
      expect(posted.every((p) => p.endsWith('/read')), isTrue);
    });

    testWidgets('Notifications: five at a time, Load older shows five more', (t) async {
      fakeServer.respond = (o) => o.path == '/notifications'
          ? {
              'items': [
                for (var i = 0; i < 12; i++)
                  {'id': 'n$i', 'kind': 'report.status', 'title': 'Update $i', 'body': 'Body $i', 'createdAt': '2026-11-2${i % 9}T08:00:00Z', 'readAt': null},
              ],
              'unread': 12,
              'hasMore': false,
            }
          : null;
      final counts = <int>[];
      await checkScreen(t, 'Notifications paging', () => const TechNotificationsScreen(), act: (t) async {
        int rows() => find.textContaining(RegExp(r'^Update \d+$')).evaluate().length;
        await _scrollAll(t);
        counts.add(rows());
        await _tap(t, find.text('Load older'));
        await _scrollAll(t);
        counts.add(rows());
        await _tap(t, find.text('Load older'));
        await _scrollAll(t);
        counts.add(rows());
        // all twelve shown: no more button
        expect(find.text('Load older'), findsNothing);
      });
      expect(counts.take(3).toList(), [5, 10, 12]);
    });

    testWidgets('History: Archive all in the Closed section sends those jobs', (t) async {
      final sent = <String>[];
      fakeServer.respond = (o) {
        if (o.method == 'POST' && o.path == '/me/archive/jobs') {
          sent.add('${(o.data as Map)['ids']}');
          return {'archived': 1};
        }
        return null;
      };
      await checkScreen(t, 'History Archive all', () => const TechShell(), act: (t) async {
        await _tap(t, find.text('History').last);
        await _scrollAll(t);
        await _tap(t, find.text('Archive all').first);
        await _tap(t, find.text('Archive all').last); // the dialog's button
      });
      expect(sent.toSet(), {'[j9]'});
    });

    testWidgets('a finished job can be archived from the ⋮ menu', (t) async {
      final posted = <String>[];
      fakeServer.respond = (o) {
        if (o.path == '/job-orders/j1') return {...job('CLOSED'), 'myArchivedAt': null};
        if (o.path.startsWith('/me/archive/')) {
          posted.add('${o.method} ${o.path}');
          return {'ok': true};
        }
        return null;
      };
      await checkScreen(t, 'Closed job menu', () => const TechJobScreen(jobId: 'j1'), act: (t) async {
        await _tap(t, find.byTooltip('More'));
        expect(find.text('Archive'), findsOneWidget);
        await _tap(t, find.text('Archive'));
      });
      expect(posted, isNotEmpty);
      expect(posted.toSet(), {'POST /me/archive/jobs/j1'});
    });

    testWidgets('a declined job opens read only and can be archived like any other', (t) async {
      final posted = <String>[];
      fakeServer.respond = (o) {
        if (o.path == '/job-orders/j1') {
          return {...job('IN_PROGRESS'), 'notMine': true, 'myAnswer': 'DECLINED', 'myArchivedAt': null};
        }
        if (o.path.startsWith('/me/archive/')) {
          posted.add('${o.method} ${o.path}');
          return {'ok': true};
        }
        return null;
      };
      await checkScreen(t, 'Declined job', () => const TechJobScreen(jobId: 'j1'), act: (t) async {
        // no work buttons on someone else's job
        expect(find.text('Finish job'), findsNothing);
        expect(find.text('Accept job'), findsNothing);
        await _tap(t, find.byTooltip('More'));
        await _tap(t, find.text('Archive'));
      });
      expect(posted.toSet(), {'POST /me/archive/jobs/j1'});
    });

    testWidgets('Archived jobs (asks the server for the archive)', (t) async {
      final asked = <String>[];
      fakeServer.respond = (o) {
        if (o.path == '/analytics/me') asked.add('${o.queryParameters['archived']}');
        return null;
      };
      await checkScreen(t, 'Archived jobs', () => const TechArchivedScreen());
      expect(asked, isNotEmpty);
      expect(asked.toSet(), {'true'});
    });

    testWidgets('Skills setup and its results', (t) async {
      fakeServer.respond = (o) => o.method == 'POST' && o.path == '/technicians/survey'
          ? {
              'results': [
                {'name': 'Electrical', 'score': 88, 'qualified': true},
                {'name': 'Mechanical', 'score': 54, 'qualified': true},
                {'name': 'Plumbing', 'score': 12, 'qualified': false},
              ]
            }
          : null;
      await checkScreen(t, 'Skills setup', () => const SkillsSurveyScreen(), act: (t) async {
        await _tap(t, find.textContaining('Next:'));
        await _tap(t, find.text('Basic'));
        await _scrollAll(t);
        await _tap(t, find.textContaining('Next:'));
        await _tap(t, find.text('See my results'));
        await _scrollAll(t);
      });
    });
  });

  group('reporter', () {
    testWidgets('Home and every tab', (t) async {
      await checkScreen(t, 'Reporter home', () => const RepShell(), role: 'REPORTER', act: (t) async {
        for (final tab in ['My Reports', 'Profile']) {
          await _tap(t, find.text(tab).last);
          await _scrollAll(t);
        }
      });
    });

    testWidgets('New report: all four steps and the sent screen', (t) async {
      fakeServer.respond = (o) {
        if (o.method != 'POST') return null;
        if (o.path == '/reports') return report(status: 'SUBMITTED');
        if (o.path == '/job-order-forms') return {'formNo': 'JOF-2026-0099'};
        return null;
      };
      await checkScreen(t, 'New report', () => const RepNewReportScreen(), role: 'REPORTER',
          act: (t) async {
        // guided: the building list opens by itself, and the room moves on
        await _settle(t);
        await _tap(t, find.text('New Building'));
        await t.pump(const Duration(milliseconds: 400));
        await _settle(t);
        expect(find.text("What's wrong?"), findsOneWidget);
        // Next with nothing chosen says what is missing, in red
        await _tap(t, find.text('Next'));
        expect(find.text('Tap the kind of problem below.'), findsOneWidget);
        await _tap(t, find.text('Electrical'));
        // without scrolling: the cursor is in "Describe it", in the middle of the screen
        for (var i = 0; i < 16; i++) {
          await t.pump(const Duration(milliseconds: 60));
        }
        final box = find.byType(TextField).first;
        expect(t.widget<TextField>(box).focusNode?.hasFocus, isTrue);
        final y = t.getCenter(box).dy / (t.view.physicalSize.height / t.view.devicePixelRatio);
        expect(y, inInclusiveRange(0.25, 0.75));
        await _reveal(t, find.byType(TextField));
        await t.enterText(find.byType(TextField).first, 'Sparks');
        await _settle(t);
        expect(find.textContaining('at least 10 characters (6 of 10)'), findsOneWidget);
        await t.enterText(find.byType(TextField).first, 'The outlet sparks and smells burnt since this morning.');
        await _settle(t);
        // the photo does not move on by itself: Next does
        await _tap(t, find.text('Gallery'));
        await t.pump(const Duration(milliseconds: 500));
        await _settle(t);
        expect(find.text('How serious is it?'), findsNothing);
        await _scrollAll(t);
        await _tap(t, find.text('Next'));
        expect(find.text('How serious is it?'), findsOneWidget);
        await _tap(t, find.text('Yes').first);
        await _tap(t, find.text('No').last);
        await _tap(t, find.text('11 to 50'));
        await _scrollAll(t);
        await _tap(t, find.text('Next: Job Order Form'));
        await _scrollAll(t);
        // sign and send
        final pad = find.byType(SignaturePad);
        await _reveal(t, pad);
        final g = await t.startGesture(t.getTopLeft(pad) + const Offset(20, 30));
        for (var i = 0; i < 20; i++) {
          await g.moveBy(const Offset(8, 2));
        }
        await g.up();
        await _tap(t, find.text('I certify this request is true and correct.'));
        await _tap(t, find.text('Sign and send report'));
        await _scrollAll(t);
      });
    });

    testWidgets('New report: a problem already reported in that room is stopped at once', (t) async {
      const msg = 'A similar report is already being processed. Please report a different issue or try submitting again later.';
      fakeServer.respond = (o) => o.path == '/reports/similar' ? {'exists': true, 'message': msg} : null;
      await checkScreen(t, 'New report similar', () => const RepNewReportScreen(), role: 'REPORTER', act: (t) async {
        await _settle(t);
        await _tap(t, find.text('New Building'));
        await t.pump(const Duration(milliseconds: 400));
        await _settle(t);
        await _tap(t, find.text('Electrical'));
        await _settle(t);
        expect(find.text(msg), findsWidgets);
        // Next does not move on while it stands
        await _scrollAll(t);
        await _tap(t, find.text('Next'));
        await _settle(t);
        expect(find.text('How serious is it?'), findsNothing);
      });
    });

    testWidgets('New report: with both reports this month used, the form does not open', (t) async {
      const msg = 'You have already sent 2 reports this month, the most allowed. You can send a new report from January 1. For an urgent problem, contact the GSO directly.';
      fakeServer.respond = (o) =>
          o.path == '/reports/allowance' ? {'limit': 2, 'used': 2, 'remaining': 0, 'message': msg} : null;
      await checkScreen(t, 'New report limit', () => const RepNewReportScreen(), role: 'REPORTER', act: (t) async {
        await _settle(t);
        // the heading may scroll out of view on short screens; the message and Back stay
        expect(find.text('Back'), findsOneWidget);
        expect(find.text(msg), findsOneWidget);
        // no building list, no steps
        expect(find.text('New Building'), findsNothing);
        expect(find.text('Next'), findsNothing);
      });
    });

    testWidgets('My Reports: Archive all in the Done section sends those reports', (t) async {
      final sent = <String>[];
      fakeServer.respond = (o) {
        if (o.method == 'POST' && o.path == '/me/archive/reports') {
          sent.add('${(o.data as Map)['ids']}');
          return {'archived': 1};
        }
        return null;
      };
      await checkScreen(t, 'My Reports Archive all', () => const RepShell(), role: 'REPORTER', act: (t) async {
        await _tap(t, find.text('My Reports').last);
        await _scrollAll(t);
        await _tap(t, find.text('Archive all').first);
        await _tap(t, find.text('Archive all').last); // the dialog's button
      });
      // only the Done section: the declined report and the closed one already
      // rated (the unrated one is under Needs you)
      expect(sent.toSet(), {'[f, b]'});
    });

    testWidgets('a closed report can be archived and unarchived from the ⋮ menu', (t) async {
      final posted = <String>[];
      var archived = false;
      fakeServer.respond = (o) {
        if (o.path == '/reports/r1') {
          return {...report(status: 'CLOSED', form: form()), 'reporterArchivedAt': archived ? '2026-12-01T00:00:00Z' : null};
        }
        if (o.path.startsWith('/me/archive/')) {
          posted.add('${o.method} ${o.path}');
          return {'ok': true};
        }
        return null;
      };
      await checkScreen(t, 'Closed report menu', () => const RepReportDetailScreen(reportId: 'r1'), role: 'REPORTER', act: (t) async {
        await _tap(t, find.byTooltip('More'));
        expect(find.text('Archive'), findsOneWidget);
        await _tap(t, find.text('Archive'));
      });
      expect(posted.toSet(), {'POST /me/archive/reports/r1'});
      posted.clear();
      archived = true;
      await checkScreen(t, 'Archived report menu', () => const RepReportDetailScreen(reportId: 'r1'), role: 'REPORTER', act: (t) async {
        await _tap(t, find.byTooltip('More'));
        expect(find.text('Unarchive'), findsOneWidget);
        await _tap(t, find.text('Unarchive'));
      });
      expect(posted.toSet(), {'DELETE /me/archive/reports/r1'});
    });

    testWidgets('Archived reports (asks the server for the archive)', (t) async {
      final asked = <String>[];
      fakeServer.respond = (o) {
        if (o.path == '/reports/mine') asked.add('${o.queryParameters['archived']}');
        return null;
      };
      await checkScreen(t, 'Archived reports', () => const RepArchivedScreen());
      expect(asked.toSet(), {'true'});
    });

    testWidgets('Report detail, being fixed', (t) async {
      await checkScreen(t, 'Report detail', () => const RepReportDetailScreen(reportId: 'r1'), role: 'REPORTER');
    });

    testWidgets('Report detail, rate the repair', (t) async {
      fakeServer.respond = (o) => o.path == '/reports/r1' ? report(status: 'CLOSED', form: form()) : null;
      await checkScreen(t, 'Rate sheet', () => const RepReportDetailScreen(reportId: 'r1', rate: true), role: 'REPORTER',
          act: (t) async {
        await _tap(t, find.bySemanticsLabel('4 stars'));
        await _tap(t, find.text('Neat work'));
        await _scrollAll(t);
      });
    });

    testWidgets('Job Order Form: sign it, and its detail', (t) async {
      // each form carries the CvSU letterhead, as on the paper forms
      Future<void> letterhead(WidgetTester t) async {
        // checkScreen scrolled to the bottom; the letterhead is at the top
        for (var i = 0; i < 6 && find.byType(Scrollable).evaluate().isNotEmpty; i++) {
          await t.drag(find.byType(Scrollable).first, const Offset(0, 800), warnIfMissed: false);
          await t.pump(const Duration(milliseconds: 50));
        }
        await _settle(t);
        expect(find.text('CAVITE STATE UNIVERSITY'), findsOneWidget);
        expect(find.byWidgetPredicate((w) => w is Image && w.semanticLabel == 'Cavite State University seal'), findsOneWidget);
      }
      await checkScreen(t, 'Sign form', () => const RepFormScreen(reportId: 'r1'), role: 'REPORTER', act: letterhead);
      await checkScreen(t, 'Form detail', () => const RepFormDetailScreen(formId: 'f1'), role: 'REPORTER', act: letterhead);
      fakeServer.respond = (o) => o.path == '/job-order-forms/f1' ? form(status: 'DECLINED') : null;
      await checkScreen(t, 'Declined form detail', () => const RepFormDetailScreen(formId: 'f1'), role: 'REPORTER');
    });

    testWidgets('Sign in', (t) async {
      await checkScreen(t, 'Sign in', () => const LoginScreen(), role: 'REPORTER');
    });
  });
}
