import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../ui.dart';

const _ideas = ['What needs my attention this week?', 'Which class has the lowest attendance?', 'Which class has the most pending fees?'];

/// "Ask Vidya": a chat about attendance, fees and results. Each question is answered on its own.
class AskScreen extends StatefulWidget {
  const AskScreen({super.key, required this.api, this.onClose});
  final Api api;
  /// Set when the chat floats over another screen; it then has its own close button.
  final VoidCallback? onClose;

  @override
  State<AskScreen> createState() => _AskScreenState();
}

class _AskScreenState extends State<AskScreen> {
  final _text = TextEditingController();
  final _messages = <({String q, String? a})>[];
  bool? _enabled;
  int _remaining = 0;
  String? _error;

  bool get _busy => _messages.isNotEmpty && _messages.last.a == null;

  @override
  void initState() {
    super.initState();
    _status();
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _status() async {
    try {
      final s = await widget.api.get('/ai/status') as Json;
      if (!mounted) return;
      setState(() {
        _enabled = s['enabled'] == true;
        _remaining = (s['remaining'] as num?)?.toInt() ?? 0;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _ask(String question) async {
    if (_busy) return;
    if (question.length < 5) return say(context, 'Type a little more.');
    setState(() {
      _error = null;
      _messages.add((q: question, a: null));
    });
    _text.clear();
    try {
      final r = await widget.api.post('/ai/ask', {'question': question}) as Json;
      if (mounted) setState(() => _messages.last = (q: question, a: '${r['answer']}'));
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _messages.removeLast();
        _error = e.message;
      });
      _text.text = question;
    }
    await _status();
  }

  Widget _bubble(Tk t, String text, {required bool mine}) => Align(
        alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
        child: Container(
          margin: const EdgeInsets.only(bottom: 10),
          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
          constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.82),
          decoration: BoxDecoration(color: mine ? t.brand : t.surface3, borderRadius: BorderRadius.circular(14)),
          child: SelectableText(text, style: inter(14, color: mine ? Colors.white : t.text)),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final canAsk = _enabled == true && _remaining > 0 && !_busy;
    // The page stops above the app's bottom bar, so the keyboard covers that much less of it.
    // The floating chat is already placed above the keyboard.
    final keyboard = widget.onClose != null ? 0.0 : MediaQuery.viewInsetsOf(context).bottom - 64 - MediaQuery.viewPaddingOf(context).bottom;
    return Scaffold(
      backgroundColor: t.bg,
      resizeToAvoidBottomInset: false,
      body: Column(children: [
        if (widget.onClose == null)
          const PageHeader(title: 'Ask Vidya')
        else
          Container(
            padding: const EdgeInsets.fromLTRB(16, 6, 6, 6),
            decoration: BoxDecoration(color: t.surface, border: Border(bottom: BorderSide(color: t.border))),
            child: Row(children: [
              Icon(Icons.auto_awesome, size: 18, color: t.brand),
              const SizedBox(width: 8),
              Expanded(child: Text('Ask Vidya', style: inter(15, weight: 700, color: t.text))),
              IconButton(tooltip: 'Close', icon: const Icon(Icons.close_rounded), onPressed: widget.onClose),
            ]),
          ),
        Expanded(
          // Newest at the bottom, and the list stays there as answers arrive.
          child: ListView(reverse: true, padding: const EdgeInsets.fromLTRB(16, 8, 16, 8), children: [
            if (_error != null) Note(_error!, tone: Tone.bad),
            for (final m in _messages.reversed) ...[
              _bubble(t, m.a ?? 'Thinking…', mine: false),
              _bubble(t, m.q, mine: true),
            ],
            if (_enabled == false) const Empty('AI is not set up. The platform administrator can add the AI key.'),
            if (_enabled == true && _messages.isEmpty) ...[
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Text('Ask about attendance, fees and results. English, Hindi or Hinglish.', style: inter(13.5, color: t.text2)),
              ),
              for (final i in _ideas)
                Align(alignment: Alignment.centerLeft, child: ActionChip(label: Text(i, style: inter(12.5, color: t.text)), onPressed: canAsk ? () => _ask(i) : null)),
            ],
          ]),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 4, 12, 6),
          child: Column(children: [
            Row(children: [
              Expanded(
                child: TextField(
                  controller: _text,
                  minLines: 1,
                  maxLines: 4,
                  maxLength: 500,
                  style: inter(16, color: t.text),
                  decoration: const InputDecoration(hintText: 'Type your question', counterText: ''),
                ),
              ),
              const SizedBox(width: 8),
              IconButton.filled(tooltip: 'Send', onPressed: canAsk ? () => _ask(_text.text.trim()) : null, icon: const Icon(Icons.send_rounded)),
            ]),
            const SizedBox(height: 4),
            Text(
              '${_enabled == true ? '$_remaining left this month · ' : ''}Do not type names or phone numbers. AI can be wrong.',
              textAlign: TextAlign.center,
              style: inter(11, color: t.text3),
            ),
          ]),
        ),
        SizedBox(height: keyboard > 0 ? keyboard : 0),
      ]),
    );
  }
}
