import 'package:flutter/material.dart';

import 'api.dart';

/// The same design tokens as the web app (frontend/app/src/styles/tokens.css).
/// The school's own brand colour replaces [brand] after sign-in.
class Tk extends ThemeExtension<Tk> {
  const Tk({
    required this.dark,
    required this.brand,
    required this.bg,
    required this.surface,
    required this.surface2,
    required this.surface3,
    required this.border,
    required this.borderStrong,
    required this.text,
    required this.text2,
    required this.text3,
    required this.ok,
    required this.okBg,
    required this.warn,
    required this.warnBg,
    required this.bad,
    required this.badBg,
    required this.info,
    required this.infoBg,
  });

  final bool dark;
  final Color brand;
  final Color bg, surface, surface2, surface3, border, borderStrong, text, text2, text3;
  final Color ok, okBg, warn, warnBg, bad, badBg, info, infoBg;

  static const defaultBrand = Color(0xFF2D5BFF);
  static const accent = Color(0xFFF59E0B);

  // Radius and spacing.
  static const rSm = 9.0, r = 12.0, rLg = 16.0, rXl = 22.0;

  Color _mix(Color a, Color b, double t) => Color.lerp(a, b, t)!;
  Color get brand600 => _mix(brand, Colors.black, 0.14);
  Color get brand50 => dark ? _mix(const Color(0xFF0E1218), brand, 0.15) : _mix(Colors.white, brand, 0.07);
  Color get brand100 => dark ? _mix(const Color(0xFF0E1218), brand, 0.28) : _mix(Colors.white, brand, 0.15);

  /// Card on the home screen: the school colour sweeping towards violet and dark.
  Gradient get hero => RadialGradient(
        center: const Alignment(1, -1),
        radius: 1.6,
        colors: [_mix(brand, const Color(0xFF7C3AED), 0.45), brand, _mix(brand, const Color(0xFF0B1220), 0.30)],
        stops: const [0, 0.45, 1],
      );

  Gradient get menuButton => LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [_mix(brand, Colors.white, 0.18), brand, _mix(brand, const Color(0xFF4C1D95), 0.45)],
        stops: const [0, 0.45, 1],
      );

  Gradient get meter => LinearGradient(colors: [_mix(brand, Colors.white, 0.12), brand, _mix(brand, const Color(0xFF6D28D9), 0.38)]);

  List<BoxShadow> get shadowSm => [BoxShadow(color: Color(dark ? 0x80000000 : 0x0D101828), blurRadius: 2, offset: const Offset(0, 1))];
  List<BoxShadow> get shadowLg => [
        BoxShadow(color: Color(dark ? 0xCC000000 : 0x47101828), blurRadius: 60, spreadRadius: -16, offset: const Offset(0, 28)),
        BoxShadow(color: Color(dark ? 0x66000000 : 0x0F101828), blurRadius: 8, spreadRadius: -2, offset: const Offset(0, 4)),
      ];

  static Tk light(Color brand) => Tk(
        dark: false, brand: brand,
        bg: const Color(0xFFF7F8FA), surface: Colors.white, surface2: const Color(0xFFF9FAFB), surface3: const Color(0xFFF1F3F6),
        border: const Color(0xFFE8EAEF), borderStrong: const Color(0xFFD6DAE2),
        text: const Color(0xFF0C111D), text2: const Color(0xFF4A5467), text3: const Color(0xFF646C7E),
        ok: const Color(0xFF067A55), okBg: const Color(0xFFE6F6EF), warn: const Color(0xFFA15C07), warnBg: const Color(0xFFFDF2DD),
        bad: const Color(0xFFC92A2A), badBg: const Color(0xFFFDECEC), info: const Color(0xFF1D4ED8), infoBg: const Color(0xFFE9F0FE),
      );

  static Tk night(Color brand) => Tk(
        dark: true, brand: brand,
        bg: const Color(0xFF090C11), surface: const Color(0xFF11151D), surface2: const Color(0xFF151A23), surface3: const Color(0xFF1C222D),
        border: const Color(0xFF222936), borderStrong: const Color(0xFF303949),
        text: const Color(0xFFEDF0F6), text2: const Color(0xFFABB4C4), text3: const Color(0xFF8791A5),
        ok: const Color(0xFF3ECF8E), okBg: const Color(0xFF0F2A20), warn: const Color(0xFFF0B45A), warnBg: const Color(0xFF2E2210),
        bad: const Color(0xFFF87171), badBg: const Color(0xFF331719), info: const Color(0xFF8AB4FF), infoBg: const Color(0xFF14213D),
      );

  static Tk of(BuildContext context) => Theme.of(context).extension<Tk>()!;

  @override
  Tk copyWith({Color? brand}) => dark ? Tk.night(brand ?? this.brand) : Tk.light(brand ?? this.brand);

  @override
  Tk lerp(ThemeExtension<Tk>? other, double t) => t < 0.5 ? this : (other as Tk);
}

/// Colour the school chose, and light/dark choice. The app listens to both.
final brandColor = ValueNotifier<Color>(Tk.defaultBrand);
final themeMode = ValueNotifier<ThemeMode>(ThemeMode.system);

/// Text styles. Body is Inter, headings are Plus Jakarta Sans, like the web app.
TextStyle inter(double size, {double weight = 400, Color? color, double? height, double? spacing}) => TextStyle(
      fontFamily: 'Inter',
      fontSize: size,
      fontWeight: _w(weight),
      fontVariations: [FontVariation('wght', weight)],
      color: color,
      height: height ?? 1.55,
      letterSpacing: spacing,
    );

TextStyle display(double size, {double weight = 700, Color? color, double? spacing, double? height}) => TextStyle(
      fontFamily: 'PlusJakartaSans',
      fontSize: size,
      fontWeight: _w(weight),
      fontVariations: [FontVariation('wght', weight)],
      color: color,
      height: height ?? 1.25,
      letterSpacing: spacing ?? -size * 0.018,
    );

FontWeight _w(double w) => FontWeight.values[((w / 100).round().clamp(1, 9)) - 1];

/// The school's brand colour from its settings, or VidyaOS blue.
Color brandFrom(Object? hex) {
  final s = '${hex ?? ''}'.trim().replaceFirst('#', '');
  final v = s.length == 6 ? int.tryParse(s, radix: 16) : null;
  return v == null ? Tk.defaultBrand : Color(0xFF000000 | v);
}

ThemeData buildTheme(Tk t) {
  final scheme = ColorScheme(
    brightness: t.dark ? Brightness.dark : Brightness.light,
    primary: t.brand,
    onPrimary: Colors.white,
    primaryContainer: t.brand100,
    onPrimaryContainer: t.brand,
    secondary: t.brand,
    onSecondary: Colors.white,
    secondaryContainer: t.brand50,
    onSecondaryContainer: t.brand,
    error: t.bad,
    onError: Colors.white,
    errorContainer: t.badBg,
    onErrorContainer: t.bad,
    surface: t.surface,
    onSurface: t.text,
    onSurfaceVariant: t.text2,
    outline: t.borderStrong,
    outlineVariant: t.border,
    surfaceContainerHighest: t.surface3,
    surfaceContainerHigh: t.surface3,
    surfaceContainer: t.surface2,
    surfaceContainerLow: t.surface2,
    surfaceContainerLowest: t.surface,
    shadow: Colors.black,
    surfaceTint: Colors.transparent,
  );

  OutlineInputBorder field(Color c, [double w = 1]) =>
      OutlineInputBorder(borderRadius: BorderRadius.circular(Tk.rSm), borderSide: BorderSide(color: c, width: w));

  final body = TextTheme(
    displayLarge: display(29, weight: 750),
    headlineMedium: display(23, weight: 750),
    headlineSmall: display(20, weight: 800),
    titleLarge: display(18, weight: 700),
    titleMedium: display(15.5, weight: 650),
    titleSmall: inter(13, weight: 650, color: t.text2),
    bodyLarge: inter(15.5, color: t.text),
    bodyMedium: inter(13.75, color: t.text),
    bodySmall: inter(12.5, color: t.text2),
    labelLarge: inter(13.5, weight: 560),
    labelMedium: inter(12.5, weight: 600),
    labelSmall: inter(11.5, weight: 600),
  ).apply(displayColor: t.text, bodyColor: t.text);

  return ThemeData(
    useMaterial3: true,
    brightness: scheme.brightness,
    colorScheme: scheme,
    extensions: [t],
    fontFamily: 'Inter',
    textTheme: body,
    scaffoldBackgroundColor: t.bg,
    canvasColor: t.surface,
    dividerColor: t.border,
    splashFactory: InkRipple.splashFactory,
    highlightColor: Colors.transparent,
    splashColor: t.brand.withValues(alpha: 0.08),
    appBarTheme: AppBarTheme(
      backgroundColor: t.bg, surfaceTintColor: Colors.transparent, elevation: 0, scrolledUnderElevation: 0,
      foregroundColor: t.text, titleTextStyle: display(20, weight: 800, color: t.text, spacing: -0.5), centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: t.surface, elevation: 0, margin: const EdgeInsets.only(bottom: 8), surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Tk.rLg), side: BorderSide(color: t.border)),
    ),
    listTileTheme: ListTileThemeData(
      iconColor: t.brand, textColor: t.text,
      titleTextStyle: inter(14.5, weight: 600, color: t.text, height: 1.4),
      subtitleTextStyle: inter(12.5, color: t.text2, height: 1.4),
    ),
    dividerTheme: DividerThemeData(color: t.border, space: 1, thickness: 1),
    inputDecorationTheme: InputDecorationTheme(
      filled: true, fillColor: t.surface, isDense: false,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
      hintStyle: inter(16, color: t.text3),
      labelStyle: inter(14, color: t.text3),
      floatingLabelStyle: inter(12.5, weight: 600, color: t.brand),
      border: field(t.borderStrong), enabledBorder: field(t.borderStrong), focusedBorder: field(t.brand, 1.6),
      errorBorder: field(t.bad), focusedErrorBorder: field(t.bad, 1.6), disabledBorder: field(t.border),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: t.brand, foregroundColor: Colors.white, minimumSize: const Size(0, 46),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Tk.r)), textStyle: inter(15.5, weight: 560, height: 1.2),
        disabledBackgroundColor: t.brand.withValues(alpha: 0.5), disabledForegroundColor: Colors.white,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: t.text, backgroundColor: t.surface, minimumSize: const Size(0, 46), side: BorderSide(color: t.borderStrong),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Tk.r)), textStyle: inter(15, weight: 560, height: 1.2),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: t.brand, textStyle: inter(13.5, weight: 600, height: 1.2)),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: t.surface, selectedColor: t.brand, side: BorderSide(color: t.borderStrong), showCheckmark: false,
      shape: const StadiumBorder(), labelStyle: inter(13, weight: 550, color: t.text), secondaryLabelStyle: inter(13, weight: 550, color: Colors.white),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: const WidgetStatePropertyAll(Colors.white),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? t.brand : t.borderStrong),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: t.surface, surfaceTintColor: Colors.transparent, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Tk.rLg)),
      titleTextStyle: display(16.5, weight: 700, color: t.text),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: t.surface, surfaceTintColor: Colors.transparent, showDragHandle: true, dragHandleColor: t.borderStrong,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(Tk.rXl))),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: const Color(0xFF111827), contentTextStyle: inter(13.5, color: Colors.white), behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Tk.r)), insetPadding: const EdgeInsets.fromLTRB(12, 0, 12, 16),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: t.brand),
  );
}

const _kTheme = 'vos.theme';

/// Reads the saved light/dark choice (System, Light or Dark).
Future<void> restoreTheme(Store store) async {
  themeMode.value = switch (await store.read(_kTheme)) { 'dark' => ThemeMode.dark, 'light' => ThemeMode.light, _ => ThemeMode.system };
}

/// System → Light → Dark → System, remembered on the phone.
void cycleTheme(Api api) {
  final next = switch (themeMode.value) { ThemeMode.system => ThemeMode.light, ThemeMode.light => ThemeMode.dark, _ => ThemeMode.system };
  themeMode.value = next;
  api.store.write(_kTheme, next == ThemeMode.system ? null : next.name);
}
