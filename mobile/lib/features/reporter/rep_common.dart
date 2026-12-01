// Shared pieces of the reporter app (v2 design).
import 'package:flutter/material.dart';
import '../../core/api_client.dart';
import '../tech/v2.dart';

/// Priority label from a report's urgency (urgency and priority are one level).
String? priorityOf(Map r) =>
    const {'CRITICAL': 'P1', 'HIGH': 'P2', 'MEDIUM': 'P3', 'LOW': 'P4'}[r['urgency']];

/// "Old Building · Room 204".
String placeShort(Map? loc) =>
    [loc?['building'], loc?['room']].where((x) => x != null && '$x'.isNotEmpty).join(' · ');

/// "Old Building · 2nd Floor · Room 204".
String placeLong(Map? loc) =>
    [loc?['building'], loc?['floor'], loc?['room']].where((x) => x != null && '$x'.isNotEmpty).join(' · ');

/// The job order working on a report.
Map? activeJob(Map r) {
  final own = r['jobOrder'];
  if (own is Map && own['status'] != 'CANCELLED') return own;
  return null;
}

String? techName(Map r) => activeJob(r)?['technician']?['fullName'] as String?;

/// When the report last reached [status] (from its history), local time.
String? reachedAt(Map r, String status) {
  final logs = (r['logs'] as List? ?? const []).cast<Map>();
  for (final l in logs.reversed) {
    if (l['newStatus'] == status && l['oldStatus'] != status) return l['createdAt'] as String?;
  }
  return null;
}

bool needsRating(Map r) => r['status'] == 'CLOSED' && r['feedback'] == null;
/// The GSO declined the request (the report ended without a repair).
/// RETURNED is from older forms, before requests were declined instead.
/// A reason as part of a sentence: without its own closing full stop.
String asClause(String text) => text.trim().replaceFirst(RegExp(r'[.!\s]+$'), '');
bool formDeclined(Map r) => const {'DECLINED', 'RETURNED'}.contains(r['jobOrderForm']?['status']);
/// Finished for the reporter: closed, or declined. Only these can go to their archive.
bool reportFinished(Map r) => r['status'] == 'CLOSED' || r['status'] == 'CANCELLED';
bool formMissing(Map r) => r['jobOrderForm'] == null && !reportFinished(r);
bool needsYou(Map r) => needsRating(r) || formMissing(r);

/// The report's status as a dot and words, in the reporter's terms.
StatusDot reportStatus(Map r, {bool withTarget = false}) {
  // finished and moved out of My Reports (the reporter's own archive)
  if (r['reporterArchivedAt'] != null) return const StatusDot('Archived', StKind.neutral);
  final target = activeJob(r)?['targetDate'];
  final t = withTarget && target != null ? ' · Target ${shortDay(target)}' : '';
  switch (r['status']) {
    case 'SUBMITTED':
      return const StatusDot('Sent', StKind.neutral);
    case 'UNDER_REVIEW':
      return const StatusDot('Under Review', StKind.neutral);
    case 'ASSIGNED':
      return StatusDot('Assigned$t', StKind.tech);
    case 'IN_PROGRESS':
      return StatusDot('Being Fixed$t', StKind.work);
    case 'DELAYED':
      return StatusDot('Paused$t', StKind.wait);
    case 'COMPLETED':
      return const StatusDot('GSO Checking', StKind.check);
    case 'CLOSED':
      return const StatusDot('Closed', StKind.done);
    case 'CANCELLED':
      return const StatusDot('Declined', StKind.wait);
    default:
      return StatusDot('${r['status']}', StKind.neutral);
  }
}

/// Job Order Form status in the design's words.
StatusDot formStatus(String? s) => switch (s) {
      'APPROVED' => const StatusDot('Approved', StKind.done),
      'RECEIVED' => const StatusDot('Received', StKind.tech),
      'DECLINED' || 'RETURNED' => const StatusDot('Declined', StKind.wait),
      _ => const StatusDot('Sent', StKind.neutral),
    };

/// "10:20 AM" today, otherwise "Nov 24".
String timeOrDay(Object? iso) {
  final d = DateTime.tryParse('${iso ?? ''}')?.toLocal();
  if (d == null) return '';
  final now = DateTime.now();
  if (d.year == now.year && d.month == now.month && d.day == now.day) return clock(d);
  return shortLocalDay(iso);
}

/// "9:29 AM".
String clock(DateTime d) {
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  return '$h:${d.minute.toString().padLeft(2, '0')} ${d.hour < 12 ? 'AM' : 'PM'}';
}

/// "Nov 26, 9:29 AM".
String dayAndTime(Object? iso) {
  final d = DateTime.tryParse('${iso ?? ''}')?.toLocal();
  if (d == null) return '';
  return '${shortLocalDay(iso)}, ${clock(d)}';
}

/// Avatar colour for reporters (the design's pink).
const reporterColor = Color(0xFFD6456A);

/// "See all"-style text link.
class TextLink extends StatelessWidget {
  final String text;
  final VoidCallback onTap;
  const TextLink(this.text, {super.key, required this.onTap});

  @override
  Widget build(BuildContext context) => Semantics(
        link: true,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(6),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 4),
            child: Text(text, style: v2Text(size: 13, weight: FontWeight.w700, color: context.v.ac)),
          ),
        ),
      );
}

/// Grid of equal option buttons (`.opt`), two per row.
class OptGrid<T> extends StatelessWidget {
  final List<(T, String)> options;
  final T? value;
  final ValueChanged<T> onChanged;
  const OptGrid({super.key, required this.options, required this.value, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    final c = context.v;
    final rows = <Widget>[];
    for (var i = 0; i < options.length; i += 2) {
      rows.add(Row(children: [
        for (var k = i; k < i + 2; k++) ...[
          if (k > i) const SizedBox(width: 8),
          Expanded(
            child: k >= options.length
                ? const SizedBox.shrink()
                : Semantics(
                    selected: options[k].$1 == value,
                    button: true,
                    child: Material(
                      color: options[k].$1 == value ? c.acs : Colors.transparent,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(color: options[k].$1 == value ? c.acl : c.line2),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: InkWell(
                        onTap: () => onChanged(options[k].$1),
                        child: SizedBox(
                          height: 44,
                          child: Center(
                            child: Text(options[k].$2,
                                style: v2Text(
                                    size: 14,
                                    weight: options[k].$1 == value ? FontWeight.w700 : FontWeight.w600,
                                    color: options[k].$1 == value ? c.ac : c.tx2,
                                    height: 1)),
                          ),
                        ),
                      ),
                    ),
                  ),
          ),
        ],
      ]));
    }
    return Column(children: [
      for (var i = 0; i < rows.length; i++) ...[if (i > 0) const SizedBox(height: 8), rows[i]],
    ]);
  }
}

/// The certify tick box with its sentence.
class CertifyRow extends StatelessWidget {
  final bool on;
  final ValueChanged<bool> onChanged;
  final bool error;
  const CertifyRow({super.key, required this.on, required this.onChanged, this.error = false});

  @override
  Widget build(BuildContext context) {
    final c = context.v;
    return Semantics(
      checked: on,
      child: InkWell(
        onTap: () => onChanged(!on),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            width: 22,
            height: 22,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: on ? c.acf : null,
              borderRadius: BorderRadius.circular(7),
              border: on ? null : Border.all(color: error ? c.red : c.line2, width: 1.6),
            ),
            child: on ? const V2Icon(V2Icons.check, size: 14, color: Colors.white) : null,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Text('I certify this request is true and correct.',
                style: v2Text(size: 13.5, color: error ? c.red : c.tx2)),
          ),
        ]),
      ),
    );
  }
}

/* ------------------------------------------------- personal archive (phones) */
// The same for reporters (My Reports, "Done") and technicians (History,
// "Closed"): a section heading with "Archive all" at its right end, and a
// "View archived ..." link at the end of that section.

/// Section heading with an "Archive all" link at its right end.
class ArchiveSectionHead extends StatelessWidget {
  final String title;
  final VoidCallback? onArchiveAll;
  const ArchiveSectionHead(this.title, {super.key, this.onArchiveAll});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 4),
        child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
          Expanded(child: H2(title)),
          if (onArchiveAll != null) TextLink('Archive all', onTap: onArchiveAll!),
        ]),
      );
}

/// Asks first, archives every listed item (finished ones of this person),
/// then says how many and reloads. [noun] is plural, e.g. "reports".
Future<void> archiveAllListed(
  BuildContext context, {
  required String path,
  required List<String> ids,
  required String noun,
  required String section,
  required Future<void> Function() reload,
}) async {
  if (ids.isEmpty) return;
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text('Archive all $noun?',
          style: v2Text(size: 18, weight: FontWeight.w700, color: ctx.v.tx)),
      content: Text('Everything under $section moves to your archive. You can open one there and unarchive it any time.',
          style: v2Text(color: ctx.v.tx2)),
      // side by side: Cancel on the left, the action on the right
      actions: [
        Row(children: [
          Expanded(child: V2Button('Cancel', block: true, onPressed: () => Navigator.pop(ctx, false))),
          const SizedBox(width: 10),
          Expanded(child: V2Button('Archive all', kind: BtnKind.pri, block: true, onPressed: () => Navigator.pop(ctx, true))),
        ]),
      ],
    ),
  );
  if (ok != true || !context.mounted) return;
  try {
    await ApiClient.instance.dio.post(path, data: {'ids': ids});
    await reload();
  } catch (e) {
    if (context.mounted) v2Error(context, errorMessage(e));
  }
}

/// The CvSU letterhead of the campus's paper forms (the seal beside the
/// university lines), shown at the top of every Job Order Form.
class CvsuLetterhead extends StatelessWidget {
  const CvsuLetterhead({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.v;
    final line = v2Text(size: 11.5, color: c.tx, height: 1.3);
    return MCard(
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
      child: Column(children: [
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          Image.asset('assets/images/cvsu_logo.png', width: 50, semanticLabel: 'Cavite State University seal'),
          const SizedBox(width: 10),
          Flexible(
            child: Column(children: [
              Text('Republic of the Philippines', textAlign: TextAlign.center, style: line),
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Text('CAVITE STATE UNIVERSITY',
                    style: TextStyle(fontFamily: 'serif', fontSize: 15, fontWeight: FontWeight.w700, color: c.tx, height: 1.3)),
              ),
              Text('Imus Campus', textAlign: TextAlign.center, style: line.copyWith(fontWeight: FontWeight.w700)),
              Text('Imus City, Cavite', textAlign: TextAlign.center, style: line),
            ]),
          ),
        ]),
        const SizedBox(height: 6),
        Text('General Services Office', textAlign: TextAlign.center, style: v2Text(size: 11.5, color: c.tx2)),
      ]),
    );
  }
}
