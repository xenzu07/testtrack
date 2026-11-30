// The reporter's archived reports: finished reports the GSO moved out of
// My Reports (automatically some days after closing, or by hand). Read only.
import 'package:flutter/material.dart';
import '../../core/api_client.dart';
import '../tech/v2.dart';
import 'rep_common.dart';
import 'rep_report_detail.dart';

class RepArchivedScreen extends StatefulWidget {
  const RepArchivedScreen({super.key});

  @override
  State<RepArchivedScreen> createState() => _RepArchivedScreenState();
}

class _RepArchivedScreenState extends State<RepArchivedScreen> {
  List<Map<String, dynamic>> reports = [];
  bool loading = true;
  String? error;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() {
      loading = reports.isEmpty;
      error = null;
    });
    try {
      final res = await ApiClient.instance.dio.get('/reports/mine', queryParameters: {'archived': 'true'});
      final list = List<Map<String, dynamic>>.from((res.data as List).map((e) => Map<String, dynamic>.from(e)));
      // most recently closed first
      String closed(Map r) => reachedAt(r, 'CLOSED') ?? reachedAt(r, 'CANCELLED') ?? r['createdAt'] as String;
      list.sort((a, b) => closed(b).compareTo(closed(a)));
      reports = list;
    } catch (e) {
      error = errorMessage(e);
    }
    if (mounted) setState(() => loading = false);
  }

  @override
  Widget build(BuildContext context) {
    return V2Scope(
      child: Builder(builder: (context) {
        final c = context.v;
        return Scaffold(
          backgroundColor: c.bg,
          body: Column(children: [
            const BackTop('Archived reports'),
            Expanded(
              child: MBody(bottom: 32, onRefresh: load, children: [
                Text('Finished reports move here 7 days after closing, or when you archive them. Open one and use ⋮ to unarchive it.',
                    style: v2Text(size: 13.5, color: c.tx2)),
                if (loading)
                  Padding(padding: const EdgeInsets.all(32), child: Center(child: CircularProgressIndicator(color: c.ac)))
                else if (error != null) ...[
                  Note.text(error!, icon: V2Icons.alert),
                  V2Button('Try again', block: true, onPressed: load),
                ] else if (reports.isEmpty)
                  Note.text('Nothing archived yet.', icon: V2Icons.info)
                else
                  for (final g in _byMonth().entries) ...[
                    Padding(padding: const EdgeInsets.only(top: 4), child: H2(g.key)),
                    CardRows([for (final r in g.value) _row(context, r)]),
                  ],
              ]),
            ),
          ]),
        );
      }),
    );
  }

  // month groups, newest first (as the technician's History)
  Map<String, List<Map<String, dynamic>>> _byMonth() {
    final groups = <String, List<Map<String, dynamic>>>{};
    final now = DateTime.now();
    for (final r in reports) {
      final d = DateTime.tryParse('${reachedAt(r, 'CLOSED') ?? reachedAt(r, 'CANCELLED') ?? r['createdAt']}')?.toLocal() ?? now;
      final key = d.year == now.year ? monthName(d.month) : '${monthName(d.month)} ${d.year}';
      groups.putIfAbsent(key, () => []).add(r);
    }
    return groups;
  }

  Widget _row(BuildContext context, Map<String, dynamic> r) {
    final c = context.v;
    final when = [
      r['status'] == 'CANCELLED'
          ? 'Declined ${shortLocalDay(reachedAt(r, 'CANCELLED') ?? r['createdAt'])}'
          : 'Closed ${shortLocalDay(reachedAt(r, 'CLOSED') ?? r['createdAt'])}',
      if (r['feedback'] != null) 'you rated ${r['feedback']['rating']}',
    ].join(' · ');
    return InkWell(
      onTap: () async {
        await Navigator.push(
          context,
          MaterialPageRoute(builder: (_) => RepReportDetailScreen(reportId: r['id'] as String)),
        );
        load();
      },
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(children: [
          IconSquare.category(r['category']?['name'] as String?),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${r['category']?['name']}', style: v2Text(size: 14.5, weight: FontWeight.w700, color: c.tx, height: 1.35)),
              Text(placeShort(r['location'] as Map?),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: v2Text(size: 12.5, color: c.tx3)),
              Text(when, maxLines: 1, overflow: TextOverflow.ellipsis, style: v2Text(size: 12.5, color: c.tx3)),
            ]),
          ),
          const SizedBox(width: 8),
          rowEnd(context, reportStatus(r)),
        ]),
      ),
    );
  }
}
