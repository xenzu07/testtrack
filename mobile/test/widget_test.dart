import 'package:flutter_test/flutter_test.dart';

import 'package:facilitrack_mobile/core/job_rules.dart';

String day(int offset) {
  final n = DateTime.now().toUtc().add(Duration(days: offset));
  return DateTime.utc(n.year, n.month, n.day).toIso8601String();
}

void main() {
  test('a job is overdue once its target day has passed', () {
    expect(isOverdue({'status': 'IN_PROGRESS', 'targetDate': day(-1)}), isTrue);
    expect(isOverdue({'status': 'IN_PROGRESS', 'targetDate': day(0)}), isFalse);
    expect(isOverdue({'status': 'ASSIGNED', 'targetDate': day(3)}), isFalse);
  });

  test('finished jobs and jobs without a target date are never overdue', () {
    expect(isOverdue({'status': 'COMPLETED', 'targetDate': day(-5)}), isFalse);
    expect(isOverdue({'status': 'CLOSED', 'targetDate': day(-5)}), isFalse);
    expect(isOverdue({'status': 'IN_PROGRESS', 'targetDate': null}), isFalse);
  });

  test('priority order: P1 first', () {
    final list = ['P3', 'P1', 'P4', 'P2']..sort((a, b) => priorityRank[a]!.compareTo(priorityRank[b]!));
    expect(list, ['P1', 'P2', 'P3', 'P4']);
  });
}
