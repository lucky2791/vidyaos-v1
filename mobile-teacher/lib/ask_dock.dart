import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'api.dart';
import 'screens/ask.dart';
import 'theme.dart';

/// Ask Vidya from any screen, as the web app has it: a round button that opens a floating chat.
/// The chat stays as it is when closed, so an earlier answer can be read again.
class AskDock extends StatefulWidget {
  const AskDock({super.key, required this.api, required this.open, required this.hidden, required this.bar, required this.onChanged});
  final Api api;
  final bool open;
  /// No button: the menu is open, or the full Ask Vidya page is showing.
  final bool hidden;
  /// Height of the app's bottom bar.
  final double bar;
  final void Function(bool open) onChanged;

  @override
  State<AskDock> createState() => _AskDockState();
}

class _AskDockState extends State<AskDock> {
  bool _used = false;

  @override
  Widget build(BuildContext context) {
    final api = widget.api;
    if (!api.hasModule('ai') || !api.can('reports.read')) return const SizedBox.shrink();
    final t = Tk.of(context);
    final keyboard = MediaQuery.viewInsetsOf(context).bottom;
    _used = _used || widget.open;
    return Stack(children: [
      if (_used)
        Positioned(
          left: 8,
          right: 8,
          top: MediaQuery.paddingOf(context).top + 8,
          // Above the raised menu button, or above the keyboard while typing.
          bottom: math.max(widget.bar + 32, keyboard + 8),
          child: Offstage(
            offstage: !widget.open,
            child: Container(
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(color: t.bg, borderRadius: BorderRadius.circular(22), border: Border.all(color: t.border), boxShadow: t.shadowLg),
              child: AskScreen(api: api, onClose: () => widget.onChanged(false)),
            ),
          ),
        ),
      if (!widget.open && !widget.hidden && keyboard == 0)
        Positioned(
          left: 18,
          bottom: widget.bar + 36,
          child: FloatingActionButton(
            heroTag: 'ask-vidya',
            tooltip: 'Ask Vidya',
            backgroundColor: t.brand,
            foregroundColor: Colors.white,
            shape: const CircleBorder(),
            onPressed: () => widget.onChanged(true),
            child: const Icon(Icons.auto_awesome),
          ),
        ),
    ]);
  }
}
