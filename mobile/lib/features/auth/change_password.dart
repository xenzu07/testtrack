import 'package:flutter/material.dart';
import '../../core/theme.dart';
import 'package:provider/provider.dart';
import '../../core/api_client.dart';
import 'auth_provider.dart';
import '../tech/v2.dart' show v2Snack;

class ChangePasswordDialog extends StatefulWidget {
  const ChangePasswordDialog({super.key});

  @override
  State<ChangePasswordDialog> createState() => _ChangePasswordDialogState();
}

class _ChangePasswordDialogState extends State<ChangePasswordDialog> {
  final current = TextEditingController();
  final next = TextEditingController();
  final confirm = TextEditingController();
  bool busy = false;
  String? error;

  @override
  void dispose() {
    current.dispose();
    next.dispose();
    confirm.dispose();
    super.dispose();
  }

  // same rules the server enforces, checked early for a clear message
  String? get problem {
    final n = next.text;
    if (n.isEmpty) return null;
    if (n.length < 8) return 'At least 8 characters.';
    if (!RegExp(r'[A-Za-z]').hasMatch(n)) return 'Include at least one letter.';
    if (!RegExp(r'\d').hasMatch(n)) return 'Include at least one number.';
    if (confirm.text.isNotEmpty && confirm.text != n) {
      return 'The new passwords do not match.';
    }
    return null;
  }

  bool get canSubmit =>
      !busy &&
      current.text.isNotEmpty &&
      next.text.isNotEmpty &&
      next.text == confirm.text &&
      problem == null;

  Future<void> submit() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final res = await ApiClient.instance.dio.post('/auth/change-password',
          data: {'currentPassword': current.text, 'newPassword': next.text});
      if (!mounted) return;
      await context
          .read<AuthProvider>()
          .replaceToken(res.data['accessToken'] as String);
      if (!mounted) return;
      Navigator.pop(context);
      v2Snack(context, 'Password changed. Other devices have been signed out.');
    } catch (e) {
      if (mounted) {
        setState(() {
          busy = false;
          error = errorMessage(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    InputDecoration dec(String label) =>
        InputDecoration(labelText: label, border: const OutlineInputBorder());
    return AlertDialog(
      title: Text('Change password'),
      content: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(
            controller: current,
            obscureText: true,
            autofillHints: const [AutofillHints.password],
            decoration: dec('Current password'),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: next,
            obscureText: true,
            autofillHints: const [AutofillHints.newPassword],
            decoration: dec('New password'),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: confirm,
            obscureText: true,
            decoration: dec('Confirm new password'),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 8),
          Text(problem ?? error ?? 'At least 8 characters, with a letter and a number.',
              style: TextStyle(
                  fontSize: 12,
                  color: (problem ?? error) != null ? context.c.danger : context.c.muted)),
        ]),
      ),
      actions: [
        TextButton(
            onPressed: busy ? null : () => Navigator.pop(context),
            child: const Text('Cancel')),
        FilledButton(
          onPressed: canSubmit ? submit : null,
          child: busy
              ? const SizedBox(
                  height: 18,
                  width: 18,
                  child: CircularProgressIndicator(strokeWidth: 2))
              : const Text('Change'),
        ),
      ],
    );
  }
}
