import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import '../../core/api_client.dart';
import '../auth/auth_provider.dart';
import '../tech/v2.dart';
import 'rep_common.dart';
import 'rep_form.dart';

/// What happened after sending: the new report, and the form number or the
/// reason the form could not be sent.
class SentResult {
  final Map<String, dynamic> report;
  final String? formNo;
  final String? formError;
  SentResult(this.report, this.formNo, this.formError);
}

/// New report in four short steps: where, what, how serious, sign the form.
class RepNewReportScreen extends StatefulWidget {
  const RepNewReportScreen({super.key});

  @override
  State<RepNewReportScreen> createState() => _RepNewReportScreenState();
}

class _RepNewReportScreenState extends State<RepNewReportScreen> {
  int step = 0;
  List<Map<String, dynamic>> locations = [];
  List<Map<String, dynamic>> categories = [];
  // show name, department and contact on the sign step (only when not saved)
  bool askDetails = true;
  bool loading = true;
  String? loadError;
  // monthly limit (2 reports a month): the server's message when none are left
  String? limitReached;

  String? building;
  String? floor;
  String? locationId;
  String? categoryId;
  final desc = TextEditingController();
  XFile? photo;
  Uint8List? photoBytes;
  bool? hazard;
  bool? usable;
  int? affected;
  final form = FormDraft();
  bool signing = false;
  bool sending = false;
  SentResult? sent;

  // guidance: steps where Next was pressed with something missing (their
  // problems show in red), and the parts the screen moves to
  final tried = <int>{};
  bool guiding = false;
  final descFocus = FocusNode();
  final catKey = GlobalKey();
  final descKey = GlobalKey();
  final photoKey = GlobalKey();
  final hazardKey = GlobalKey();
  final usableKey = GlobalKey();
  final affectedKey = GlobalKey();
  final summaryKey = GlobalKey();

  // one report per problem: set when this room already has an open report of
  // the chosen kind (the server's message); Next waits until it is changed
  String? similar;
  int similarAsk = 0;

  @override
  void initState() {
    super.initState();
    form.signature.addListener(() => setState(() {}));
    // done describing: on to the photo, if there is none yet
    descFocus.addListener(() {
      if (!descFocus.hasFocus && step == 1 && descOk && photo == null) reveal(photoKey);
    });
    load();
  }

  @override
  void dispose() {
    descFocus.dispose();
    desc.dispose();
    form.dispose();
    super.dispose();
  }

  Future<void> load() async {
    setState(() {
      loading = true;
      loadError = null;
    });
    try {
      final res = await ApiClient.instance.dio.get('/reports/options');
      locations = List<Map<String, dynamic>>.from(res.data['locations']);
      categories = List<Map<String, dynamic>>.from(res.data['categories']);
      // reports left this month; the server refuses a send over the limit
      // anyway, so a failed check does not stop the form
      try {
        final allow = await ApiClient.instance.dio.get('/reports/allowance');
        limitReached = allow.data['message'] as String?;
      } catch (_) {}
      // department and contact number: the reporter's saved details, else the last form
      final me = mounted ? context.read<AuthProvider>().user : null;
      if (me?.department != null && me?.contactNumber != null) {
        form.department.text = me!.department!;
        form.contact.text = me.contactNumber!;
      } else {
        try {
          final mine = await ApiClient.instance.dio.get('/job-order-forms/mine');
          final last = (mine.data as List).cast<Map>().firstOrNull;
          if (last != null) {
            form.department.text = last['department'] as String? ?? '';
            form.contact.text = last['contactNumber'] as String? ?? '';
          }
        } catch (_) {}
      }
      // asked on the form only when they could not be filled in
      askDetails = !(form.departmentOk && form.contactOk);
    } catch (e) {
      loadError = errorMessage(e);
    }
    if (mounted) setState(() => loading = false);
    // first step: open the building list straight away
    if (mounted && loadError == null && limitReached == null && step == 0 && building == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => guideWhere());
    }
  }

  /* ------------------------------------------------------------ guidance */

  bool get descOk => desc.text.trim().length >= 10;

  /// Scrolls [key]'s part into view (after the frame that builds it).
  void reveal(GlobalKey key, {double alignment = 0.1}) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final ctx = key.currentContext;
      if (ctx != null) {
        Scrollable.ensureVisible(ctx, duration: const Duration(milliseconds: 300), curve: Curves.easeOut, alignment: alignment);
      }
    });
  }

  /// The cursor in "Describe it", with the box in the middle of the screen:
  /// once now, and again when the keyboard has opened (it shrinks the screen).
  void focusDescription() {
    descFocus.requestFocus();
    reveal(descKey, alignment: 0.5);
    // the keyboard slides up over about a third of a second, and the phone
    // then nudges the box just above it: centre it again after that
    for (final ms in const [350, 700]) {
      Future<void>.delayed(Duration(milliseconds: ms), () {
        if (mounted && step == 1 && descFocus.hasFocus) reveal(descKey, alignment: 0.5);
      });
    }
  }

  void goTo(int s) {
    FocusScope.of(context).unfocus();
    setState(() => step = s);
    // back on "What's wrong?" (maybe in another room): check the pick again
    if (s == 1 && categoryId != null) checkSimilar();
  }

  /// Asks the server whether this room already has an open report of the
  /// chosen kind; if so, says so at once (before the rest is filled in).
  Future<bool> checkSimilar() async {
    final ask = ++similarAsk;
    if (locationId == null || categoryId == null) return false;
    try {
      final res = await ApiClient.instance.dio.get('/reports/similar',
          queryParameters: {'locationId': locationId, 'categoryId': categoryId});
      if (!mounted || ask != similarAsk) return false;
      final found = res.data is Map && res.data['exists'] == true;
      setState(() => similar = found ? '${res.data['message']}' : null);
      if (found) {
        FocusScope.of(context).unfocus();
        reveal(catKey);
      }
      return found;
    } catch (_) {
      // offline or an older server: the server still checks when sending
      return false;
    }
  }

  /// Opens the next list still to choose from: building, floor, room. With
  /// the room chosen, moves on to "What's wrong?".
  Future<void> guideWhere() async {
    if (guiding) return;
    guiding = true;
    try {
      if (building == null && !await chooseBuilding()) return;
      if (floor == null && !await chooseFloor()) return;
      if (locationId == null && !await chooseRoom()) return;
    } finally {
      guiding = false;
    }
    await Future<void>.delayed(const Duration(milliseconds: 250));
    if (mounted && step == 0 && locationId != null) goTo(1);
  }

  Future<bool> chooseBuilding() async {
    final v = await _choose('Building', buildings);
    if (v == null || !mounted) return false;
    setState(() {
      building = v;
      final f = floors;
      floor = f.length == 1 ? f.first : null;
      final r = floor == null ? <Map<String, dynamic>>[] : rooms;
      locationId = r.length == 1 ? r.first['id'] as String : null;
      _keepCategoryForRoom();
    });
    return true;
  }

  Future<bool> chooseFloor() async {
    if (building == null) return false;
    final v = await _choose('Floor', floors);
    if (v == null || !mounted) return false;
    setState(() {
      floor = v;
      final r = rooms;
      locationId = r.length == 1 ? r.first['id'] as String : null;
      _keepCategoryForRoom();
    });
    return true;
  }

  Future<bool> chooseRoom() async {
    if (floor == null) return false;
    final list = rooms;
    final v = await _choose('Room', [for (final r in list) r['room'] as String]);
    if (v == null || !mounted) return false;
    setState(() {
      locationId = list.firstWhere((r) => r['room'] == v)['id'] as String;
      _keepCategoryForRoom();
    });
    return true;
  }

  /// Next with something missing: the red lines say what, and the screen goes there.
  void next() {
    if (stepOk) {
      goTo(step + 1);
      return;
    }
    setState(() => tried.add(step));
    switch (step) {
      case 0:
        guideWhere();
      case 1:
        if (similar != null) {
          reveal(catKey);
        } else if (categoryId == null) {
          reveal(catKey);
        } else if (!descOk) {
          focusDescription();
        } else {
          reveal(photoKey);
        }
      case 2:
        reveal(hazard == null ? hazardKey : usable == null ? usableKey : affectedKey);
    }
  }

  /// A red line under a part that needs fixing, saying how.
  Widget problem(String text) {
    final c = context.v;
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(padding: const EdgeInsets.only(top: 1), child: V2Icon(V2Icons.alert, size: 14, color: c.red)),
        const SizedBox(width: 6),
        Expanded(child: Text(text, style: v2Text(size: 12.5, weight: FontWeight.w600, color: c.red))),
      ]),
    );
  }

  List<String> get buildings => locations.map((l) => l['building'] as String).toSet().toList();
  List<String> get floors =>
      locations.where((l) => l['building'] == building).map((l) => l['floor'] as String).toSet().toList();
  List<Map<String, dynamic>> get rooms =>
      locations.where((l) => l['building'] == building && l['floor'] == floor).toList();
  Map<String, dynamic>? get location => locations.where((l) => l['id'] == locationId).firstOrNull;
  Map<String, dynamic>? get category => categories.where((c) => c['id'] == categoryId).firstOrNull;

  /// The kinds of problem that can be reported in the chosen room (the server
  /// lists them per room; an older server sends none, so all are shown).
  List<Map<String, dynamic>> get roomCategories {
    final ids = location?['categoryIds'];
    if (ids is! List) return categories;
    final allowed = ids.map((e) => '$e').toSet();
    return categories.where((c) => allowed.contains(c['id'])).toList();
  }

  // a different room may not have the kind of problem chosen before
  void _keepCategoryForRoom() {
    if (categoryId != null && !roomCategories.any((c) => c['id'] == categoryId)) {
      categoryId = null;
      similar = null;
    }
  }

  bool get stepOk => switch (step) {
        0 => locationId != null,
        1 => categoryId != null && similar == null && desc.text.trim().length >= 10 && photo != null,
        2 => hazard != null && usable != null && affected != null,
        _ => true,
      };

  Future<void> cancel() async {
    final ok = step == 0 && categoryId == null
        ? true
        : await showDialog<bool>(
            context: context,
            builder: (ctx) => AlertDialog(
              title: Text('Discard this report?', style: v2Text(size: 18, weight: FontWeight.w700, color: ctx.v.tx)),
              content: Text('What you entered will be lost.', style: v2Text(color: ctx.v.tx2)),
              actions: [
                V2Button('Keep editing', kind: BtnKind.ghost, onPressed: () => Navigator.pop(ctx, false)),
                V2Button('Discard', kind: BtnKind.danger, onPressed: () => Navigator.pop(ctx, true)),
              ],
            ),
          );
    if (ok == true && mounted) Navigator.pop(context);
  }

  Future<void> pick(ImageSource source) async {
    // resizing and quality keep uploads small for campus bandwidth
    final x = await takePhoto(source);
    if (x == null) return;
    final bytes = await x.readAsBytes();
    if (!mounted) return;
    setState(() {
      photo = x;
      photoBytes = bytes;
    });
    // stays on this step (Next moves on); a description still too short gets the cursor
    if (step == 1 && !descOk) {
      setState(() => tried.add(1));
      focusDescription();
    }
  }

  // the report first, then its signed Job Order Form
  Future<void> send() async {
    form.work.text = desc.text.trim();
    setState(() => form.tried = true);
    if (!form.ok) {
      return;
    }
    setState(() => sending = true);
    Map<String, dynamic> report;
    try {
      final png = photo!.name.toLowerCase().endsWith('.png');
      final res = await ApiClient.instance.dio.post('/reports',
          data: FormData.fromMap({
            'locationId': locationId,
            'categoryId': categoryId,
            'affectedPeople': affected,
            'safetyHazard': hazard,
            'blocksUse': !(usable ?? true),
            'description': desc.text.trim(),
            'photo': MultipartFile.fromBytes(photoBytes!,
                filename: png ? 'photo.png' : 'photo.jpg', contentType: DioMediaType.parse(png ? 'image/png' : 'image/jpeg')),
          }));
      report = Map<String, dynamic>.from(res.data);
    } catch (e) {
      if (!mounted) return;
      setState(() => sending = false);
      v2Error(context, errorMessage(e));
      // refused as a repeat (sent by someone else meanwhile): back to the
      // problem, with the message there
      if (e is DioException && e.response?.statusCode == 409) {
        setState(() => similar = errorMessage(e));
        goTo(1);
      }
      // this month's reports are used up (sent from another phone meanwhile)
      if (e is DioException && e.response?.statusCode == 429) {
        setState(() => limitReached = errorMessage(e));
      }
      return;
    }
    String? formNo;
    String? formError;
    try {
      formNo = await form.send(report['id'] as String);
    } catch (e) {
      formError = errorMessage(e);
    }
    if (!mounted) return;
    setState(() {
      sending = false;
      sent = SentResult(report, formNo, formError);
    });
  }

  @override
  Widget build(BuildContext context) {
    return V2Scope(
      child: Builder(builder: (context) {
        final c = context.v;
        return PopScope(
          canPop: sent != null || limitReached != null,
          onPopInvokedWithResult: (popped, _) {
            if (popped || sending) return;
            if (step > 0) {
              setState(() => step -= 1);
            } else {
              cancel();
            }
          },
          child: Scaffold(
            backgroundColor: c.bg,
            body: loading
                ? Center(child: CircularProgressIndicator(color: c.ac))
                : loadError != null
                    ? SafeArea(
                        child: MBody(top: 24, children: [
                          Note.text(loadError!, icon: V2Icons.alert),
                          V2Button('Try again', block: true, onPressed: load),
                        ]),
                      )
                    : limitReached != null
                        ? _limitReached()
                        : sent != null
                        ? _sent()
                        : Column(children: [
                            MTop(padding: const EdgeInsets.fromLTRB(20, 18, 20, 6), children: [
                              V2IconButton(V2Icons.close, tooltip: 'Cancel', plain: true, onPressed: sending ? null : cancel),
                              Expanded(
                                child: Text('New report',
                                    textAlign: TextAlign.center,
                                    style: v2Text(size: 16, weight: FontWeight.w700, color: c.tx)),
                              ),
                              SizedBox(width: 40, child: Meta('${step + 1}/4', align: TextAlign.right)),
                            ]),
                            contentWidth(Padding(
                              padding: const EdgeInsets.fromLTRB(20, 0, 20, 18),
                              child: StepBars(total: 4, done: step + 1),
                            )),
                            // keyed by step: each step opens at the top, not at the previous
                            // step's scroll position
                            Expanded(child: KeyedSubtree(key: ValueKey(step), child: [_where, _what, _impact, _sign][step]())),
                          ]),
            bottomNavigationBar: loading || loadError != null || limitReached != null
                ? null
                : sent != null
                    ? _sentBar()
                    : StickyBar(children: [
                        if (step > 0)
                          SizedBox(
                            width: 110,
                            child: V2Button('Back',
                                size: BtnSize.lg, block: true, onPressed: sending ? null : () => goTo(step - 1)),
                          ),
                        Expanded(
                          child: V2Button(
                            switch (step) { 2 => 'Next: Job Order Form', 3 => 'Sign and send report', _ => 'Next' },
                            kind: BtnKind.pri,
                            size: BtnSize.lg,
                            block: true,
                            busy: sending,
                            // always pressable: with something missing it says what
                            onPressed: sending ? null : (step == 3 ? send : next),
                          ),
                        ),
                      ]),
          ),
        );
      }),
    );
  }

  /* -------------------------------------------------------------- 1 where */

  Widget _where() {
    return MBody(bottom: 24, children: [
      const H1('Where is the problem?', size: 22),
      CardRows([
        // each pick opens the next list, and the room moves on to the next step
        _pick(V2Icons.building, 'Building', building, () async {
          if (await chooseBuilding()) guideWhere();
        }),
        _pick(V2Icons.layers, 'Floor', floor, building == null ? null : () async {
          if (await chooseFloor()) guideWhere();
        }),
        _pick(V2Icons.door, 'Room', location?['room'] as String?, floor == null ? null : () async {
          if (await chooseRoom()) guideWhere();
        }),
      ]),
      if (tried.contains(0) && locationId == null)
        problem(building == null
            ? 'Choose the building where the problem is.'
            : floor == null
                ? 'Choose the floor.'
                : 'Choose the room.'),
      Note.text("Can't find the room? Pick the nearest one and mention it in the next step.", icon: V2Icons.info),
    ]);
  }

  Widget _pick(String icon, String label, String? value, VoidCallback? onTap) {
    final c = context.v;
    return Opacity(
      opacity: onTap == null ? 0.5 : 1,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          child: Row(children: [
            V2Icon(icon, size: 20, color: c.tx3),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(label, style: v2Text(size: 12, color: c.tx3, height: 1.3)),
                Text(value ?? 'Choose ${label.toLowerCase()}',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: v2Text(size: 14, weight: FontWeight.w600, color: value == null ? c.tx3 : c.tx, height: 1.4)),
              ]),
            ),
            const SizedBox(width: 12),
            V2Icon(V2Icons.chevronDown, size: 20, color: c.tx3),
          ]),
        ),
      ),
    );
  }

  /// A list to pick from, in a sheet; long lists can be searched.
  Future<String?> _choose(String title, List<String> options) {
    final q = TextEditingController();
    return showV2Sheet<String>(context, (ctx, setSheet) {
      final c = ctx.v;
      final shown = options.where((o) => o.toLowerCase().contains(q.text.trim().toLowerCase())).toList();
      return [
        H2(title, size: 20),
        // always searchable, as the department list
        V2Input(controller: q, hint: 'Search', onChanged: (_) => setSheet(() {})),
        ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.of(ctx).size.height * 0.5),
          child: SingleChildScrollView(child: CardRows([
            for (final o in shown)
              InkWell(
                onTap: () => Navigator.pop(ctx, o),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: Text(o, style: v2Text(size: 14, weight: FontWeight.w600, color: c.tx)),
                  ),
                ),
              ),
            if (shown.isEmpty) Padding(padding: const EdgeInsets.all(16), child: Meta('Nothing matches "${q.text}".')),
          ])),
        ),
      ];
    }, onDispose: q.dispose);
  }

  /* --------------------------------------------------------------- 2 what */

  Widget _what() {
    return MBody(bottom: 24, buildAll: true, children: [
      KeyedSubtree(key: catKey, child: const H1("What's wrong?", size: 22)),
      if (tried.contains(1) && categoryId == null) problem('Tap the kind of problem below.'),
      // this room already has an open report of this kind
      if (similar != null)
        Note(
          warn: true,
          icon: V2Icons.alert,
          child: Text(similar!, style: v2Text(size: 13.5, weight: FontWeight.w600, color: context.v.tx)),
        ),
      // grouped as the server sends them ("Other" last), so similar problems sit together
      for (final g in _groups().entries)
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (g.key.isNotEmpty) ...[Meta(g.key.toUpperCase(), weight: FontWeight.w700), const SizedBox(height: 8)],
          // rows of three; every tile in a row as tall as the tallest
          for (var r = 0; r < g.value.length; r += 3) ...[
            if (r > 0) const SizedBox(height: 10),
            IntrinsicHeight(
              child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                for (var k = r; k < r + 3; k++) ...[
                  if (k > r) const SizedBox(width: 10),
                  Expanded(child: k < g.value.length ? _tile(g.value[k]) : const SizedBox.shrink()),
                ],
              ]),
            ),
          ],
        ]),
      // what the picked category covers
      if (category?['hint'] is String) Note.text('${shortCategory(category!['name'] as String)}: ${category!['hint']}', icon: V2Icons.info),
      V2Field('Describe it',
          key: descKey,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            V2Input(
              controller: desc,
              focusNode: descFocus,
              multiline: true,
              maxLength: 2000,
              error: !descOk && (desc.text.trim().isNotEmpty || tried.contains(1)),
              hint: 'What is wrong, and since when? Example: Ceiling light flickers and buzzes.',
              onChanged: (_) => setState(() {}),
            ),
            // checked as it is typed
            if (desc.text.trim().isNotEmpty && !descOk)
              problem('Add a little more: at least 10 characters (${desc.text.trim().length} of 10).')
            else if (tried.contains(1) && !descOk)
              problem('Describe the problem in at least 10 characters.'),
          ])),
      V2Field('Photo (required)',
          key: photoKey,
          child: PhotoPicker(
            bytes: photoBytes,
            emptyText: "No photo yet. Show the GSO what's wrong.",
            onPick: pick,
            onRemove: () => setState(() {
              photo = null;
              photoBytes = null;
            }),
          )),
      if (tried.contains(1) && photo == null) problem('Add a photo so the GSO can see the problem.'),
    ]);
  }

  Map<String, List<Map<String, dynamic>>> _groups() {
    final groups = <String, List<Map<String, dynamic>>>{};
    for (final c in roomCategories) {
      groups.putIfAbsent('${c['group'] ?? ''}', () => []).add(c);
    }
    return groups;
  }

  Widget _tile(Map cat) {
    final c = context.v;
    final on = categoryId == cat['id'];
    final look = categoryLook(cat['name'] as String);
    return Semantics(
      selected: on,
      button: true,
      child: Material(
        color: on ? c.acs : c.s1,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: on ? c.acl : c.line)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () {
            setState(() {
              categoryId = cat['id'] as String;
              similar = null;
            });
            // next: the description, centred on screen with the cursor in it
            // (unless this room already has an open report of this kind)
            focusDescription();
            checkSimilar();
          },
          child: Container(
            constraints: const BoxConstraints(minHeight: 98),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 14),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              IconSquare(look.icon, look.color, size: 36, iconSize: 18),
              const SizedBox(height: 8),
              Text(shortCategory(cat['name'] as String),
                  textAlign: TextAlign.center,
                  style: v2Text(size: 12.5, weight: FontWeight.w600, color: on ? c.tx : c.tx2, height: 1.35)),
            ]),
          ),
        ),
      ),
    );
  }

  /* ------------------------------------------------------------- 3 impact */

  Widget _impact() {
    final c = context.v;
    return MBody(bottom: 24, buildAll: true, children: [
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const H1('How serious is it?', size: 22),
        const SizedBox(height: 4),
        const Sub('Your answers set the priority, so urgent problems are fixed first.', size: 13.5),
      ]),
      // each answer moves to the next question, and at the end to the summary
      V2Field('Could someone get hurt?',
          key: hazardKey,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            OptGrid<bool>(options: const [(true, 'Yes'), (false, 'No')], value: hazard, onChanged: (v) => answer(() => hazard = v)),
            if (tried.contains(2) && hazard == null) problem('Choose Yes or No.'),
          ])),
      V2Field('Can the room still be used?',
          key: usableKey,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            OptGrid<bool>(options: const [(true, 'Yes'), (false, 'No')], value: usable, onChanged: (v) => answer(() => usable = v)),
            if (tried.contains(2) && usable == null) problem('Choose Yes or No.'),
          ])),
      V2Field('How many people are affected?',
          key: affectedKey,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            OptGrid<int>(
              options: const [(0, 'Just me'), (1, '2 to 10'), (2, '11 to 50'), (3, 'More than 50')],
              value: affected,
              onChanged: (v) => answer(() => affected = v),
            ),
            if (tried.contains(2) && affected == null) problem('Choose how many people.'),
          ])),
      MCard(
        key: summaryKey,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Meta('YOUR REPORT', weight: FontWeight.w700),
          const SizedBox(height: 10),
          Row(children: [
            PhotoBox(width: 56, height: 56, image: photoBytes == null ? null : MemoryImage(photoBytes!)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(shortCategory(category?['name'] as String? ?? ''),
                    style: v2Text(size: 14, weight: FontWeight.w700, color: c.tx, height: 1.35)),
                Meta(placeLong(location)),
              ]),
            ),
            TextLink('Edit', onTap: () => goTo(1)),
          ]),
        ]),
      ),
    ]);
  }

  void answer(VoidCallback set) {
    setState(set);
    reveal(hazard == null
        ? hazardKey
        : usable == null
            ? usableKey
            : affected == null
                ? affectedKey
                : summaryKey);
  }

  /* --------------------------------------------------------------- 4 sign */

  Widget _sign() {
    final c = context.v;
    final u = context.read<AuthProvider>().user;
    final type = u?.userType;
    return contentColumn(ListView(
      physics: signing ? const NeverScrollableScrollPhysics() : null,
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
      children: [
        const CvsuLetterhead(),
        const SizedBox(height: 16),
        const H1('Sign the Job Order Form', size: 22),
        const SizedBox(height: 4),
        const Sub('The GSO needs your signed request before work starts. We filled in what we could from your report.',
            size: 13.5),
        const SizedBox(height: 16),
        MCard(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          child: Row(children: [
            IconSquare.category(category?['name'] as String?, size: 36),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${category?['name'] ?? ''}', style: v2Text(size: 14, weight: FontWeight.w700, color: c.tx, height: 1.35)),
                Meta('${placeShort(location)} · filled in from your report'),
              ]),
            ),
          ]),
        ),
        const SizedBox(height: 16),
        FormFields(
          showDetails: askDetails,
          d: form,
          enabled: !sending,
          name: [u?.fullName ?? '', if (type != null && type.isNotEmpty) type[0].toUpperCase() + type.substring(1)].join(' · '),
          onChanged: () => setState(() {}),
          onSigning: (v) => setState(() => signing = v),
        ),
      ],
    ));
  }

  /* --------------------------------------------------------------- sent */

  // no reports left this month: say so, and when it starts again
  Widget _limitReached() => SafeArea(
        child: MBody(top: 24, children: [
          const H1('Monthly limit reached', size: 22),
          Note.text(limitReached!, icon: V2Icons.alert),
          V2Button('Back', block: true, onPressed: () => Navigator.pop(context)),
        ]),
      );

  Widget _sent() {
    final c = context.v;
    final s = sent!;
    final r = s.report;
    final first = (context.read<AuthProvider>().user?.fullName ?? '').trim().split(' ').first;
    const people = ['Only you affected', '2–10 people affected', '11–50 people affected', 'More than 50 people affected'];
    final impact = [
      if (hazard == true) 'Safety hazard',
      if (affected != null) people[affected!],
      if (usable == false) "Room can't be used",
    ].join(' · ');
    return Column(children: [
      MTop(padding: const EdgeInsets.fromLTRB(20, 18, 20, 6), children: [
        const SizedBox(width: 40),
        Expanded(
          child: Text('New Report', textAlign: TextAlign.center, style: v2Text(size: 16, weight: FontWeight.w700, color: c.tx)),
        ),
        const SizedBox(width: 40, child: Meta('Sent', align: TextAlign.right)),
      ]),
      Expanded(
        child: MBody(top: 18, bottom: 24, children: [
          Column(children: [
            Container(
              width: 60,
              height: 60,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: c.acf, shape: BoxShape.circle),
              child: const V2Icon(V2Icons.check, size: 28, color: Colors.white),
            ),
            const SizedBox(height: 10),
            H1(first.isEmpty ? "Thanks. It's sent." : "Thanks, $first. It's sent.", size: 24),
            const SizedBox(height: 10),
            Sub(
              s.formNo != null
                  ? 'Your report and signed Job Order Form are with the GSO. They review it and send it to the right team.'
                  : 'Your report is with the GSO. They review it and send it to the right team.',
              align: TextAlign.center,
            ),
          ]),
          if (s.formError != null)
            Note(
              warn: true,
              icon: V2Icons.alert,
              child: Text("The Job Order Form didn't go through (${s.formError}). Sign it from Home under Needs you."),
            ),
          MCard(
            child: Column(children: [
              FactLine(categoryLook(r['category']?['name'] as String?).icon, '${r['category']?['name'] ?? ''}'),
              FactLine(V2Icons.pin, placeLong(r['location'] as Map?)),
              if (impact.isNotEmpty) FactLine(V2Icons.warning, impact),
              Container(
                margin: const EdgeInsets.only(top: 12),
                padding: const EdgeInsets.only(top: 12),
                decoration: BoxDecoration(border: Border(top: BorderSide(color: c.line))),
                child: Row(children: [
                  const Expanded(child: Meta('Priority set by the system', weight: FontWeight.w600)),
                  PriorityLabel(priorityOf(r)),
                ]),
              ),
            ]),
          ),
          Note.text("You'll get a notification at each step. Track it any time in My Reports.", icon: V2Icons.info),
        ]),
      ),
    ]);
  }

  Widget _sentBar() {
    final c = context.v;
    return Container(
      decoration: BoxDecoration(color: c.s1, border: Border(top: BorderSide(color: c.line))),
      padding: EdgeInsets.fromLTRB(0, 12, 0, 28 + MediaQuery.of(context).padding.bottom * 0.5),
      child: contentWidth(Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: Column(mainAxisSize: MainAxisSize.min, children: [
        V2Button('View My Report',
            kind: BtnKind.pri, size: BtnSize.lg, block: true, onPressed: () => Navigator.pop(context, sent)),
        const SizedBox(height: 10),
        V2Button('Back to Home', kind: BtnKind.ghost, block: true, onPressed: () => Navigator.pop(context, true)),
      ]))),
    );
  }
}
