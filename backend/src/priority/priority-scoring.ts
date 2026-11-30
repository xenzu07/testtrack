// Priority scoring: turns what a report says into a 0-100 score and a level.
// The reporter does not choose an urgency; the system decides it from facts
// it can check. Urgency and priority are one value: Report.urgency is kept
// in step with the priority (P1 = Critical ... P4 = Low).
// Pure functions with no database access, so the rules can be tested and
// explained.
//
// HOW TO ADJUST THE ALGORITHM
//   All points and level thresholds live in PRIORITY_WEIGHTS and THRESHOLDS
//   below; nothing else needs to change. Rules:
//     - the factor maximums must add up to 100 (a test checks this);
//     - each list of points must rise with the answer (more severe, more
//       people = more points);
//     - thresholds must go P1 > P2 > P3.
//   After changing them, run the tests (npm test), then recalculate existing
//   reports with `npm run priority:backfill -- --dry-run` (to preview) and
//   `npm run priority:backfill`. Reports whose priority a coordinator set by
//   hand keep it.
//
// Current points:
//   category severity (1-4)      6, 14, 22, 30                            max 30
//   safety hazard                yes: 30                                  max 30
//   room/facility unusable       yes: 20                                  max 20
//   people affected              just me 0, 2-10: 5, 11-50: 10, 50+: 20   max 20
//                                                                  total  max 100
//
// Levels:  P1 Critical >= 70   P2 High >= 50   P3 Medium >= 30   P4 Low < 30
// A reported safety hazard is never below P2.
//
// Other reports of the same problem are not a factor: the system accepts only
// one report per problem while it is being handled, so there is nothing to
// count. (The 10 points that factor used to carry went to "room unusable"
// (+5) and "more than 50 people" (+5).)
//
// Who reported (student, faculty, staff) is deliberately NOT a factor: the
// impact on people is captured by "people affected", so no group's reports
// are ranked lower because of who sent them.
//
// Examples:
//   Faulty wiring (sev 4), hazard, usable, 11-50 people        30+30+0+10   = 70  -> P1
//   Water leak (sev 3), no hazard, unusable, 2-10 people       22+0+20+5    = 47  -> P3
//   Clogged toilet (sev 3), no hazard, unusable, 50+ people    22+0+20+20   = 62  -> P2
//   Damaged chair (sev 1), no hazard, usable, just me          6            = 6   -> P4

import { Urgency } from '@prisma/client';

export type PriorityLevel = 'P1' | 'P2' | 'P3' | 'P4';

export const PRIORITY_LABEL: Record<PriorityLevel, string> = {
  P1: 'Critical',
  P2: 'High',
  P3: 'Medium',
  P4: 'Low',
};

// ---------------------------------------------------------------- settings
// The adjustable part of the algorithm (see "HOW TO ADJUST" above).
export const PRIORITY_WEIGHTS = {
  // index = category severity 1..4 (index 0 unused)
  severity: [0, 6, 14, 22, 30],
  // points when the reporter answers "yes"
  safetyHazard: 30,
  blocksUse: 20,
  // index = people affected: just me, 2-10, 11-50, more than 50
  affectedPeople: [0, 5, 10, 20],
} as const;

export const THRESHOLDS = { P1: 70, P2: 50, P3: 30 } as const;
// -------------------------------------------------------------------------

// highest possible score: the sum of the factor maximums (100). The dashboard
// shows scores out of this number (web/src/format.ts keeps the same value).
export const MAX_PRIORITY_SCORE =
  Math.max(...PRIORITY_WEIGHTS.severity) +
  PRIORITY_WEIGHTS.safetyHazard +
  PRIORITY_WEIGHTS.blocksUse +
  Math.max(...PRIORITY_WEIGHTS.affectedPeople);

// the single level, written as an urgency word (stored in Report.urgency and
// copied onto signed Job Order Forms)
export const URGENCY_FOR_LEVEL: Record<PriorityLevel, Urgency> = {
  P1: 'CRITICAL',
  P2: 'HIGH',
  P3: 'MEDIUM',
  P4: 'LOW',
};

export const PEOPLE_LABEL = [
  'Just the reporter',
  '2 to 10 people',
  '11 to 50 people',
  'More than 50 people',
];

// Reasons the algorithm asks a coordinator to look before trusting it.
export const REVIEW_FLAG_LABEL = {
  impact_missing: 'Impact questions were not answered (older app version)',
  // older reports only (from the removed duplicate links); never set now
  possible_duplicate: 'May be the same problem as another report',
} as const;
export type ReviewFlag = keyof typeof REVIEW_FLAG_LABEL;

export interface PriorityInput {
  categorySeverity: number; // 1-4
  affectedPeople: number | null; // 0-3
  safetyHazard: boolean | null;
  blocksUse: boolean | null;
}

export interface PriorityFactor {
  key: string;
  label: string;
  value: string;
  points: number;
  max: number;
}

export interface PriorityResult {
  score: number;
  level: PriorityLevel;
  factors: PriorityFactor[];
  flags: ReviewFlag[];
}

const clamp = (n: number, min: number, max: number) =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : min;

export function levelFor(score: number): PriorityLevel {
  if (score >= THRESHOLDS.P1) return 'P1';
  if (score >= THRESHOLDS.P2) return 'P2';
  if (score >= THRESHOLDS.P3) return 'P3';
  return 'P4';
}

export function scorePriority(input: PriorityInput): PriorityResult {
  const w = PRIORITY_WEIGHTS;
  const severity = clamp(input.categorySeverity, 1, 4);
  const people =
    input.affectedPeople === null ? null : clamp(input.affectedPeople, 0, 3);
  const yesNo = (v: boolean | null) =>
    v === null ? 'Not answered' : v ? 'Yes' : 'No';

  const factors: PriorityFactor[] = [
    {
      key: 'severity',
      label: 'Category severity',
      value: `${severity} of 4`,
      points: w.severity[severity],
      max: Math.max(...w.severity),
    },
    {
      key: 'safetyHazard',
      label: 'Safety hazard',
      value: yesNo(input.safetyHazard),
      points: input.safetyHazard ? w.safetyHazard : 0,
      max: w.safetyHazard,
    },
    {
      key: 'blocksUse',
      label: 'Room or facility unusable',
      value: yesNo(input.blocksUse),
      points: input.blocksUse ? w.blocksUse : 0,
      max: w.blocksUse,
    },
    {
      key: 'affectedPeople',
      label: 'People affected',
      value: people === null ? 'Not answered' : PEOPLE_LABEL[people],
      points: people === null ? 0 : w.affectedPeople[people],
      max: Math.max(...w.affectedPeople),
    },
  ];

  const score = factors.reduce((sum, f) => sum + f.points, 0);
  let level = levelFor(score);
  // a hazard to people is never treated as routine
  if (input.safetyHazard && (level === 'P3' || level === 'P4')) level = 'P2';

  const flags: ReviewFlag[] = [];
  if (
    input.affectedPeople === null ||
    input.safetyHazard === null ||
    input.blocksUse === null
  ) {
    flags.push('impact_missing');
  }

  return { score, level, factors, flags };
}
