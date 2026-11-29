// A reporter's own details: department or office, and contact number. Asked
// once when a reporter first signs in (they fill in every Job Order Form), and
// editable later from Profile.
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/api_client.dart';
import '../auth/auth_provider.dart';
import '../tech/v2.dart';

/// 09 followed by 9 digits (11 in all), as the server checks.
final contactPattern = RegExp(r'^09\d{9}$');

/// What is wrong with a contact number as typed, or null when it is fine.
String? contactProblem(String raw) {
  final v = raw.replaceAll(RegExp(r'[\s-]'), '');
  if (v.isEmpty) return null;
  if (RegExp(r'[^\d]').hasMatch(v)) return 'Use digits only.';
  if (!v.startsWith('09')) return 'It must start with 09.';
  if (v.length != 11) return 'It must have 11 digits (you typed ${v.length}).';
  return null;
}

class RepDetailsScreen extends StatefulWidget {
  /// true on first sign-in: no back button, and the app opens after saving
  final bool first;
  const RepDetailsScreen({super.key, this.first = false});

  @override
  State<RepDetailsScreen> createState() => _RepDetailsScreenState();
}

class _RepDetailsScreenState extends State<RepDetailsScreen> {
  final contact = TextEditingController();
  List<String> departments = [];
  String? department;
  bool loading = true;
  bool saving = false;
  bool tried = false;
  String? error;

  @override
  void initState() {
    super.initState();
    final u = context.read<AuthProvider>().user;
    department = u?.department;
    contact.text = u?.contactNumber ?? '';
    load();
  }

  @override
  void dispose() {
    contact.dispose();
    super.dispose();
  }

  Future<void> load() async {
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final res = await ApiClient.instance.dio.get('/auth/departments');
      departments = List<String>.from(res.data as List);
    } catch (e) {
      error = errorMessage(e);
    }
    if (mounted) setState(() => loading = false);
  }

  String get number => contact.text.replaceAll(RegExp(r'[\s-]'), '');
  bool get ok => department != null && contactPattern.hasMatch(number);

  Future<void> save() async {
    setState(() => tried = true);
    if (!ok) return;
    setState(() => saving = true);
    try {
      await ApiClient.instance.dio.patch('/auth/me/details', data: {'department': department, 'contactNumber': number});
      if (!mounted) return;
      await context.read<AuthProvider>().refreshProfile();
      if (!mounted) return;
      if (!widget.first) {
        v2Snack(context, 'Your details are saved.');
        Navigator.pop(context);
      }
    } catch (e) {
      if (mounted) v2Snack(context, errorMessage(e));
    }
    if (mounted) setState(() => saving = false);
  }

  Future<void> chooseDepartment() async {
    final q = TextEditingController();
    final v = await showV2Sheet<String>(context, (ctx, setSheet) {
      final c = ctx.v;
      final shown = departments.where((o) => o.toLowerCase().contains(q.text.trim().toLowerCase())).toList();
      return [
        const H2('Department or office', size: 20),
        V2Input(controller: q, hint: 'Search', onChanged: (_) => setSheet(() {})),
        ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.of(ctx).size.height * 0.5),
          child: SingleChildScrollView(
            child: CardRows([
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
            ]),
          ),
        ),
      ];
    }, onDispose: q.dispose);
    if (v != null) setState(() => department = v);
  }

  @override
  Widget build(BuildContext context) {
    final problem = contactProblem(contact.text);
    return V2Scope(
      child: Builder(builder: (context) {
        final c = context.v;
        return Scaffold(
          backgroundColor: c.bg,
          body: Column(children: [
            if (widget.first)
              const MTop(padding: EdgeInsets.fromLTRB(20, 24, 20, 6), children: [Expanded(child: H1('Your details', size: 24))])
            else
              const BackTop('Change personal details'),
            Expanded(
              child: loading
                  ? Center(child: CircularProgressIndicator(color: c.ac))
                  : MBody(bottom: 24, children: [
                      Sub(
                        widget.first
                            ? 'One more step. The GSO uses these on every Job Order Form you sign, so you only enter them once.'
                            : 'Used on every Job Order Form you sign.',
                        size: 13.5,
                      ),
                      if (error != null) ...[
                        Note.text(error!, icon: V2Icons.alert),
                        V2Button('Try again', block: true, onPressed: load),
                      ] else ...[
                        V2Field('Department or office',
                            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                              MCard(
                                padding: EdgeInsets.zero,
                                child: InkWell(
                                  onTap: saving ? null : chooseDepartment,
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                                    child: Row(children: [
                                      V2Icon(V2Icons.building, size: 20, color: c.tx3),
                                      const SizedBox(width: 12),
                                      Expanded(
                                        child: Text(department ?? 'Choose your department',
                                            style: v2Text(
                                                size: 14,
                                                weight: FontWeight.w600,
                                                color: department == null ? c.tx3 : c.tx,
                                                height: 1.4)),
                                      ),
                                      V2Icon(V2Icons.chevronDown, size: 20, color: c.tx3),
                                    ]),
                                  ),
                                ),
                              ),
                              if (tried && department == null)
                                Padding(
                                  padding: const EdgeInsets.only(top: 6),
                                  child: Text('Choose your department or office.', style: v2Text(size: 12, color: c.red)),
                                ),
                            ])),
                        V2Field('Contact number',
                            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                              V2Input(
                                controller: contact,
                                enabled: !saving,
                                hint: '09XXXXXXXXX',
                                keyboard: TextInputType.phone,
                                maxLength: 13,
                                onChanged: (_) => setState(() {}),
                              ),
                              // checked as it is typed
                              if (problem != null || (tried && !contactPattern.hasMatch(number)))
                                Padding(
                                  padding: const EdgeInsets.only(top: 6),
                                  child: Text(problem ?? 'Enter your mobile number: 09 and 11 digits in all.',
                                      style: v2Text(size: 12, color: c.red)),
                                )
                              else
                                const Padding(
                                  padding: EdgeInsets.only(top: 6),
                                  child: Meta('Starts with 09, 11 digits. Example: 09171234567'),
                                ),
                            ])),
                      ],
                    ]),
            ),
          ]),
          bottomNavigationBar: loading || error != null
              ? null
              : StickyBar(children: [
                  Expanded(
                    child: V2Button(widget.first ? 'Continue' : 'Save',
                        kind: BtnKind.pri, size: BtnSize.lg, block: true, busy: saving, onPressed: save),
                  ),
                ]),
        );
      }),
    );
  }
}
