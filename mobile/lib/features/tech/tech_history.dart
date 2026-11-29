import 'package:flutter/material.dart';
import '../../core/api_client.dart';
import 'tech_job_screen.dart';
import '../reporter/rep_common.dart' show ArchiveSectionHead, TextLink, archiveAllListed;
import 'v2.dart';

String _ymd(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// Jobs that are finished, waiting for the GSO check, declined or given to
/// someone else, newest first and grouped by month.
class TechHistoryTab extends StatefulWidget {
  /// true: the archive (finished jobs moved out of History), as its own screen
  final bool archived;
  const TechHistoryTab({super.key, this.archived = false});

  @override
  State<TechHistoryTab> createState() => _TechHistoryTabState();
}

enum _Filter { all, closed, declined }

class _TechHistoryTabState extends State<TechHistoryTab> {
  List<Map<String, dynamic>> items = [];
  bool loading = true;
  String? error;
  _Filter filter = _Filter.all;
  final search = TextEditingController();

  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() {
      loading = items.isEmpty;
      error = null;
    });
    try {
      final now = DateTime.now();
      final res = await ApiClient.instance.dio.get('/analytics/me', queryParameters: {
        'from': _ymd(now.subtract(const Duration(days: 365))),
        'to': _ymd(now),
        if (widget.archived) 'archived': 'true',
      });
      final history = List<Map<String, dynamic>>.from(
          (res.data['history'] as List).map((e) => Map<String, dynamic>.from(e)));
      // still on the Home tab: new offers and jobs being worked on
      items = history.where((h) {
        if (h['status'] == 'PENDING') return false;
        if (h['status'] == 'ACCEPTED') {
          return const {'COMPLETED', 'CLOSED', 'CANCELLED'}.contains(h['jobOrder']['status']);
        }
        return true;
      }).toList();
    } catch (e) {
      error = errorMessage(e);
    }
    if (mounted) setState(() => loading = false);
  }

  bool _closed(Map h) => h['status'] == 'ACCEPTED' && h['jobOrder']['status'] == 'CLOSED';
  bool _declined(Map h) => h['status'] == 'DECLINED';
  // done by them, waiting for the GSO to verify (not finished yet)
  bool _waiting(Map h) => h['status'] == 'ACCEPTED' && h['jobOrder']['status'] == 'COMPLETED';

  DateTime _when(Map h) =>
      DateTime.tryParse('${h['completedAt'] ?? h['respondedAt'] ?? h['assignedAt']}')?.toLocal() ?? DateTime.now();

  @override
  Widget build(BuildContext context) {
    final c = context.v;
    final q = search.text.trim();
    final shown = items
        .where((h) => matchesSearch(h, q))
        .where((h) => switch (filter) {
              _Filter.all => true,
              _Filter.closed => _closed(h),
              _Filter.declined => _declined(h),
            })
        .toList()
      ..sort((a, b) => _when(b).compareTo(_when(a)));

    // History: like My Reports, work still being checked, then the finished
    // jobs under "Closed" (with Archive all). The archive: month groups.
    final waiting = shown.where(_waiting).toList();
    final finished = shown.where((h) => !_waiting(h)).toList();

    // month groups, newest first (the archive)
    final groups = <String, List<Map<String, dynamic>>>{};
    final now = DateTime.now();
    for (final h in shown) {
      final d = _when(h);
      final key = d.year == now.year ? monthName(d.month) : '${monthName(d.month)} ${d.year}';
      groups.putIfAbsent(key, () => []).add(h);
    }

    return Column(children: [
      if (widget.archived)
        const BackTop('Archived jobs')
      else
        const MTop(padding: EdgeInsets.fromLTRB(20, 24, 20, 14), children: [Expanded(child: H1('History', size: 24))]),
      // fixed: stays in view while the list scrolls (as on My Reports)
      if (!widget.archived)
        contentWidth(Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
          child: Seg<_Filter>(
            selected: filter,
            onChanged: (f) => setState(() => filter = f),
            options: [
              (_Filter.all, 'All ${items.length}'),
              (_Filter.closed, 'Closed ${items.where(_closed).length}'),
              (_Filter.declined, 'Declined ${items.where(_declined).length}'),
            ],
          ),
        )),
      // fixed: stays in view while the list scrolls
      if (items.isNotEmpty && !searchScrolls(context))
        contentWidth(Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
          child: ListSearch(controller: search, hint: 'Search jobs', onChanged: () => setState(() {})),
        )),

      Expanded(
        child: MBody(
          onRefresh: load,
          bottom: widget.archived ? 32 : 110,
          children: [
            if (widget.archived)
              Text('Finished jobs move here 7 days after they end, or when you archive them. Open one and use ⋮ to unarchive it.',
                  style: v2Text(size: 13.5, color: c.tx2)),
            if (loading)
              Padding(padding: const EdgeInsets.all(32), child: Center(child: CircularProgressIndicator(color: c.ac)))
            else if (error != null) ...[
              Note.text(error!, icon: V2Icons.alert),
              V2Button('Try again', block: true, onPressed: load),
            ] else ...[
            if (items.isNotEmpty && searchScrolls(context))
              ListSearch(controller: search, hint: 'Search jobs', onChanged: () => setState(() {})),
            if (shown.isEmpty)
              Note.text(
                q.isNotEmpty
                    ? 'Nothing matches "$q".'
                    : widget.archived
                    ? 'Nothing archived yet.'
                    : filter == _Filter.declined
                        ? 'Jobs you decline appear here.'
                        : 'Finished jobs appear here once you mark them as done.',
                icon: V2Icons.info,
              )
            else if (widget.archived)
              for (final g in groups.entries) ...[
                Padding(padding: const EdgeInsets.only(top: 4), child: H2(g.key)),
                CardRows([for (final h in g.value) _row(h)]),
              ]
            else ...[
              if (waiting.isNotEmpty) ...[
                const Padding(padding: EdgeInsets.only(top: 4), child: H2('Waiting for the GSO check')),
                CardRows([for (final h in waiting) _row(h)]),
              ],
              if (finished.isNotEmpty) ...[
                ArchiveSectionHead(
                  'Closed',
                  onArchiveAll: () => archiveAllListed(
                    context,
                    path: '/me/archive/jobs',
                    ids: {for (final h in finished) (h['jobOrder'] as Map)['id'] as String}.toList(),
                    noun: 'jobs',
                    section: 'Closed',
                    reload: load,
                  ),
                ),
                CardRows([for (final h in finished) _row(h)]),
              ],
            ],
            ],
            // with the Closed section: finished jobs move to the archive
            if (!widget.archived && !loading && error == null && (filter == _Filter.closed || finished.isNotEmpty))
              Center(
                child: TextLink('View archived jobs', onTap: () async {
                  await Navigator.push(context, MaterialPageRoute(builder: (_) => const TechArchivedScreen()));
                  load();
                }),
              ),
          ],
        ),
      ),
    ]);
  }

  Widget _row(Map<String, dynamic> h) {
    final c = context.v;
    final jo = h['jobOrder'] as Map;
    final r = jo['report'] as Map;
    final loc = r['location'] as Map? ?? const {};
    final where = [loc['building'], loc['room']].where((x) => x != null && '$x'.isNotEmpty).join(' · ');
    final hours = h['hoursToComplete'] as num?;

    String when;
    Widget status;
    if (h['status'] == 'DECLINED') {
      when = 'Offered ${shortLocalDay(h['assignedAt'])}';
      status = const V2Tag('Declined', tone: TagTone.bad);
    } else if (h['status'] == 'CANCELLED') {
      when = 'Offered ${shortLocalDay(h['assignedAt'])}';
      status = const V2Tag('Reassigned');
    } else if (jo['status'] == 'CANCELLED') {
      when = 'Merged with another job';
      status = const V2Tag('Merged');
    } else {
      final done = h['completedAt'] ?? h['respondedAt'];
      when = [shortLocalDay(done), if (hours != null) daysText(hours)].join(' · ');
      status = widget.archived
          ? const StatusDot('Archived', StKind.neutral)
          : jo['status'] == 'CLOSED'
              ? const StatusDot('Closed', StKind.done)
              : const StatusDot('Checking', StKind.check);
    }

    if (widget.archived) {
      final outcome = switch (h['status']) {
        'DECLINED' => 'Declined',
        'CANCELLED' => 'Given to another technician',
        _ => jo['status'] == 'CANCELLED' ? 'Merged' : 'Closed',
      };
      when = when.startsWith('Merged') ? when : '$outcome · $when';
      status = const StatusDot('Archived', StKind.neutral);
    }
    return InkWell(
      onTap: () async {
        await Navigator.push(context, MaterialPageRoute(builder: (_) => TechJobScreen(jobId: jo['id'])));
        load();
      },
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(children: [
          IconSquare.category(r['category']?['name'] as String?),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(r['category']['name'] as String, style: v2Text(size: 14.5, weight: FontWeight.w700, color: c.tx, height: 1.35)),
              // one line each, as the reporter's rows
              if (where.isNotEmpty)
                Text(where, maxLines: 1, overflow: TextOverflow.ellipsis, style: v2Text(size: 12.5, color: c.tx3)),
              Text(when, maxLines: 1, overflow: TextOverflow.ellipsis, style: v2Text(size: 12.5, color: c.tx3)),
            ]),
          ),
          const SizedBox(width: 8),
          rowEnd(context, status),
        ]),
      ),
    );
  }
}

/// The technician's archive as its own screen.
class TechArchivedScreen extends StatelessWidget {
  const TechArchivedScreen({super.key});

  @override
  Widget build(BuildContext context) => V2Scope(
        child: Builder(
          builder: (context) => Scaffold(
            backgroundColor: context.v.bg,
            body: const TechHistoryTab(archived: true),
          ),
        ),
      );
}
