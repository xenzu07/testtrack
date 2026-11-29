// Small rules about job orders, shared by the technician screens.

/// Open work that the technician has not finished yet.
const activeJobStatuses = {'ASSIGNED', 'IN_PROGRESS', 'DELAYED'};

/// Computed priority (set by the coordinator's system), P1 = most important.
const priorityRank = {'P1': 0, 'P2': 1, 'P3': 2, 'P4': 3};

/// Target dates are stored as UTC midnight; overdue once that day has passed.
bool isOverdue(Map job) {
  final t = job['targetDate'];
  if (t == null || !activeJobStatuses.contains(job['status'])) return false;
  final now = DateTime.now().toUtc();
  final today = DateTime.utc(now.year, now.month, now.day);
  return DateTime.parse(t as String).isBefore(today);
}
