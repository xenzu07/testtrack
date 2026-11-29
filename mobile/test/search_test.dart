import 'package:flutter_test/flutter_test.dart';
import 'package:facilitrack_mobile/features/tech/v2.dart';

void main() {
  final report = {
    'id': 'abc123',
    'status': 'IN_PROGRESS',
    'description': 'Ceiling leak above the stage',
    'category': {'id': 'c1', 'name': 'Walls, Ceilings & Floors'},
    'location': {'building': 'Gymnasium (Back)', 'room': 'Stage'},
    'createdAt': '2026-11-28T00:00:00Z',
  };

  test('every word must appear, in any order and case', () {
    expect(matchesSearch(report, ''), isTrue);
    expect(matchesSearch(report, 'gym stage'), isTrue);
    expect(matchesSearch(report, 'CEILING leak'), isTrue);
    expect(matchesSearch(report, 'in progress'), isTrue);
    expect(matchesSearch(report, 'gym plumbing'), isFalse);
  });

  test('ids and times are not searched', () {
    expect(matchesSearch(report, 'abc123'), isFalse);
    expect(matchesSearch(report, '2026-11-28'), isFalse);
  });
}
