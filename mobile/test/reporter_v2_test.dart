import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:facilitrack_mobile/core/theme.dart';
import 'package:facilitrack_mobile/features/reporter/rep_common.dart';
import 'package:facilitrack_mobile/features/reporter/rep_details.dart';
import 'package:facilitrack_mobile/features/tech/v2.dart';

Future<void> pump(WidgetTester tester, Widget child) async {
  await tester.pumpWidget(ChangeNotifierProvider.value(
    value: ThemeController(),
    child: MaterialApp(home: V2Scope(child: Scaffold(body: Padding(padding: const EdgeInsets.all(20), child: child)))),
  ));
}

void main() {
  group('what needs the reporter', () {
    test('a closed report without a rating asks to be rated', () {
      expect(needsRating({'status': 'CLOSED', 'feedback': null}), isTrue);
      expect(needsRating({'status': 'CLOSED', 'feedback': {'rating': 5}}), isFalse);
    });

    test('a missing Job Order Form needs the reporter; a declined request does not', () {
      expect(needsYou({'status': 'SUBMITTED', 'jobOrderForm': null}), isTrue);
      expect(needsYou({'status': 'CANCELLED', 'jobOrderForm': {'status': 'DECLINED'}}), isFalse);
      expect(reportStatus({'status': 'CANCELLED', 'jobOrderForm': {'status': 'DECLINED'}}).text, 'Declined');
      expect(needsYou({'status': 'ASSIGNED', 'jobOrderForm': {'status': 'APPROVED'}}), isFalse);
    });

    test('only finished reports can go to the reporter archive', () {
      expect(reportFinished({'status': 'CLOSED'}), isTrue);
      expect(reportFinished({'status': 'CANCELLED'}), isTrue); // declined
      expect(reportFinished({'status': 'IN_PROGRESS'}), isFalse);
    });

    test('an archived report just says Archived', () {
      expect(reportStatus({'status': 'CLOSED', 'reporterArchivedAt': '2026-12-01T00:00:00Z'}).text, 'Archived');
      // the GSO's archive does not change the reporter's view
      expect(reportStatus({'status': 'CLOSED', 'archivedAt': '2026-12-01T00:00:00Z'}).text, 'Closed');
    });

    test('contact number: 09 and 11 digits, explained as it is typed', () {
      expect(contactProblem(''), isNull);
      expect(contactProblem('09171234567'), isNull);
      expect(contactProblem('0917 123 4567'), isNull);
      expect(contactProblem('9171234567'), contains('start with 09'));
      expect(contactProblem('0917123'), contains('11 digits'));
      expect(contactProblem('091712345678'), contains('11 digits'));
      expect(contactProblem('0917abc4567'), contains('digits only'));
    });

    test('priority label follows the urgency', () {
      expect(priorityOf({'urgency': 'CRITICAL'}), 'P1');
      expect(priorityOf({'urgency': 'LOW'}), 'P4');
      expect(priorityOf({}), isNull);
    });

    test('a cancelled job order names no technician', () {
      expect(techName({'jobOrder': {'status': 'CANCELLED', 'technician': {'fullName': 'Old'}}}), isNull);
      expect(techName({'jobOrder': {'status': 'ASSIGNED', 'technician': {'fullName': 'Ramon Cruz'}}}), 'Ramon Cruz');
    });
  });

  group('category tiles', () {
    test('short labels as on the tiles', () {
      expect(shortCategory('Electrical (Lights, Outlets, Wiring)'), 'Electrical');
      expect(shortCategory('Plumbing (Leaks, Toilets, Drains)'), 'Plumbing');
      expect(shortCategory('Doors, Windows & Furniture'), 'Doors & Furniture');
      expect(shortCategory('Walls, Ceilings & Floors'), 'Walls & Ceilings');
      expect(shortCategory('Gates, Railings & Metal Works'), 'Gates & Metal');
      expect(shortCategory('Pests (Termites, Rodents, Insects)'), 'Pests');
      expect(shortCategory('Safety Equipment (Fire Extinguishers, Exit Signs, Emergency Lights)'), 'Safety Equipment');
      expect(shortCategory('Other (Not Listed)'), 'Other');
      expect(shortCategory('Appliances (Aircons, Fans)'), 'Appliances');
      expect(shortCategory('Aircon & Fans'), 'Aircon & Fans');
      // older names still read well
      expect(shortCategory('Faulty Wiring / Outlet'), 'Wiring / Outlet');
      expect(shortCategory('Cleaning / Grounds'), 'Cleaning');
    });

    test('icons and colours per category', () {
      expect(categoryLook('Electrical (Lights, Outlets, Wiring)').icon, V2Icons.bolt);
      expect(categoryLook('Plumbing (Leaks, Toilets, Drains)').icon, V2Icons.drop);
      expect(categoryLook('No Water Supply').icon, V2Icons.drop);
      expect(categoryLook('Doors, Windows & Furniture').icon, V2Icons.door);
      expect(categoryLook('Pests (Termites, Rodents, Insects)').icon, V2Icons.bug);
      // older category (merged into Electrical); old reports still show its icon
      expect(categoryLook('Safety Equipment (Fire Extinguishers, Exit Signs, Emergency Lights)').icon, V2Icons.shield);
      expect(categoryLook('Appliances (Aircons, Fans)').icon, V2Icons.fan);
      expect(categoryLook('Other (Not Listed)').icon, V2Icons.wrench);
    });
  });

  testWidgets('status words for the reporter', (tester) async {
    await pump(tester, Column(children: [
      reportStatus({'status': 'IN_PROGRESS', 'jobOrder': {'status': 'IN_PROGRESS', 'targetDate': '2026-11-27T00:00:00.000Z'}}, withTarget: true),
      reportStatus({'status': 'COMPLETED'}),
    ]));
    expect(find.text('Being Fixed · Target Nov 27'), findsOneWidget);
    expect(find.text('GSO Checking'), findsOneWidget);
  });

  testWidgets('a tag under a name hugs its text instead of filling the row', (tester) async {
    await pump(tester, const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      V2Tag('Student', tone: TagTone.good),
      Wrap(children: [V2Tag('Plumbing 69', tone: TagTone.good)]),
      PriorityLabel('P1'),
      CountBadge(3, hot: true),
    ]));
    // the room available: the screen minus the 20 px padding on each side
    final card = tester.getSize(find.byType(Scaffold)).width - 40;
    for (final t in ['Student', 'Plumbing 69', 'P1', '3']) {
      final w = tester.getSize(find.ancestor(of: find.text(t), matching: find.byType(Container)).first).width;
      expect(w, lessThan(card / 2), reason: '"$t" is $w wide in a $card wide column');
    }
  });

  testWidgets('Yes / No options pick one answer', (tester) async {
    bool? value;
    await pump(tester, StatefulBuilder(
      builder: (ctx, set) => OptGrid<bool>(
        options: const [(true, 'Yes'), (false, 'No')],
        value: value,
        onChanged: (v) => set(() => value = v),
      ),
    ));
    await tester.tap(find.text('No'));
    await tester.pump();
    expect(value, isFalse);
  });
}