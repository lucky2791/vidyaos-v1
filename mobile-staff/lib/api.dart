import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

import 'config.dart';

typedef Json = Map<String, dynamic>;

/// Where the sign-in is kept between app starts. Tests use [MemoryStore].
abstract class Store {
  Future<String?> read(String key);
  Future<void> write(String key, String? value);
}

class SecureStore implements Store {
  static const _s = FlutterSecureStorage();
  @override
  Future<String?> read(String key) => _s.read(key: key);
  @override
  Future<void> write(String key, String? value) => _s.write(key: key, value: value);
}

class MemoryStore implements Store {
  final Map<String, String> values = {};
  @override
  Future<String?> read(String key) async => values[key];
  @override
  Future<void> write(String key, String? value) async =>
      value == null ? values.remove(key) : values[key] = value;
}

/// Result of a sign-in attempt.
sealed class LoginResult {}

class LoggedIn extends LoginResult {}

/// The phone number belongs to more than one school: the person must pick one.
class ChooseSchool extends LoginResult {
  ChooseSchool(this.profiles);
  final List<Json> profiles;
}

class ApiException implements Exception {
  ApiException(this.status, this.message);
  final int status;
  final String message;
  @override
  String toString() => message;
}

/// Talks to the VidyaOS API at [server]; every call goes under /api.
///
/// The server gives a short-lived access token and a refresh cookie. A browser keeps
/// the cookie by itself; here it is read from the reply and sent back by hand.
class Api {
  Api(this.store, {http.Client? client, this.server = apiUrl}) : _http = client ?? http.Client();

  static const _kServer = 'vos.server', _kToken = 'vos.token', _kRefresh = 'vos.refresh';

  final Store store;
  final http.Client _http;
  final String server;
  String? _token;
  String? _refresh;
  Future<bool>? _renewing;

  /// Profile from /auth/me; set once the person is signed in as school staff.
  Json? me;

  /// The child shown on the home screen and used by the tabs.
  String? activeChildId;

  Json? get activeChild {
    final kids = children;
    if (kids.isEmpty) return null;
    return kids.firstWhere((k) => k['id'] == activeChildId, orElse: () => kids.first);
  }

  /// Called when the sign-in ends by itself (expired or revoked).
  void Function()? onSignedOut;

  Future<void> restore() async {
    _token = await store.read(_kToken);
    _refresh = await store.read(_kRefresh);
    // A sign-in belongs to one server; a build pointing elsewhere starts signed out.
    if (await store.read(_kServer) != server) await forget();
  }

  bool get signedIn => _token != null;

  /// Whether this person's role holds [permission] (the web app's can()).
  bool can(String permission) => (me?['permissions'] as List? ?? const []).contains(permission);

  List<Json> get children => (me?['children'] as List? ?? const []).cast<Json>();

  bool hasModule(String? module) =>
      module == null || !((me?['excludedModules'] as List? ?? const []).contains(module));

  Uri _uri(String path, [Map<String, String>? query]) {
    final u = Uri.parse('$server/api$path');
    return query == null ? u : u.replace(queryParameters: query);
  }

  Future<http.Response> _send(String method, String path, {Object? body, Map<String, String>? query}) async {
    final req = http.Request(method, _uri(path, query));
    if (_token != null) req.headers['authorization'] = 'Bearer $_token';
    if (_refresh != null && (path == '/auth/refresh' || path == '/auth/logout')) {
      req.headers['cookie'] = 'vos_rt=$_refresh';
    }
    if (method != 'GET') {
      req.headers['content-type'] = 'application/json';
      req.body = jsonEncode(body ?? {});
    }
    try {
      final res = await http.Response.fromStream(await _http.send(req).timeout(const Duration(seconds: 20)));
      await _keepCookie(res);
      return res;
    } on ApiException {
      rethrow;
    } catch (_) {
      throw ApiException(0, 'Could not reach the school. Check your internet.');
    }
  }

  Future<void> _keepCookie(http.Response res) async {
    final m = RegExp(r'vos_rt=([^;,\s]*)').firstMatch(res.headers['set-cookie'] ?? '');
    if (m == null) return;
    final v = m.group(1)!;
    _refresh = v.isEmpty ? null : v;
    await store.write(_kRefresh, _refresh);
  }

  /// Gets a new access token. Calls made at the same time share one attempt, because
  /// the server replaces the refresh token each time it is used.
  Future<bool> _renew() => _renewing ??= () async {
        if (_refresh == null) return false;
        _token = null;
        final res = await _send('POST', '/auth/refresh');
        if (res.statusCode != 200) return false;
        await _setToken((jsonDecode(res.body) as Json)['accessToken'] as String);
        return true;
      }()
          .whenComplete(() => _renewing = null);

  Future<void> _setToken(String? token) async {
    _token = token;
    await store.write(_kToken, token);
  }

  Future<http.Response> _authed(String method, String path, {Object? body, Map<String, String>? query}) async {
    final used = _token;
    var res = await _send(method, path, body: body, query: query);
    if (res.statusCode == 401 && used != null && !path.startsWith('/auth/login') && !path.startsWith('/auth/otp')) {
      // Another call may already have renewed the token while this one was waiting.
      final renewed = (_token != null && _token != used) || await _renew();
      if (renewed) {
        res = await _send(method, path, body: body, query: query);
      }
      if (!renewed || res.statusCode == 401) {
        await forget();
        onSignedOut?.call();
      }
    }
    return res;
  }

  dynamic _decode(http.Response res) {
    dynamic body;
    try {
      body = res.body.isEmpty ? null : jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      throw ApiException(res.statusCode, 'The server did not answer as expected. Try again later.');
    }
    if (res.statusCode >= 400) {
      final error = body is Map ? body['error'] : null;
      final message = error is Map ? error['message'] : null;
      throw ApiException(res.statusCode, message is String ? message : 'Something went wrong (${res.statusCode}).');
    }
    return body;
  }

  Future<dynamic> get(String path, [Map<String, String>? query]) async =>
      _decode(await _authed('GET', path, query: query));

  Future<dynamic> post(String path, [Object? body]) async => _decode(await _authed('POST', path, body: body));

  Future<dynamic> put(String path, [Object? body]) async => _decode(await _authed('PUT', path, body: body));

  Future<dynamic> patch(String path, [Object? body]) async => _decode(await _authed('PATCH', path, body: body));

  Future<dynamic> delete(String path) async => _decode(await _authed('DELETE', path));

  Future<Uint8List> bytes(String path) async {
    final res = await _authed('GET', path);
    if (res.statusCode >= 400) _decode(res);
    return res.bodyBytes;
  }

  /// A POST that answers with a file, for example a sample card.
  Future<Uint8List> postBytes(String path, Object body) async {
    final res = await _authed('POST', path, body: body);
    if (res.statusCode >= 400) _decode(res);
    return res.bodyBytes;
  }

  Future<LoginResult> login(String identifier, String password, {String? schoolId}) =>
      _signIn('/auth/login', {'identifier': identifier, 'password': password, 'schoolId': ?schoolId});

  /// Sends a one-time code. A development server also returns it, for testing.
  Future<String?> requestOtp(String phone) async {
    final r = await post('/auth/otp/request', {'phone': phone}) as Json;
    return r['devCode'] as String?;
  }

  Future<LoginResult> verifyOtp(String phone, String code, {String? schoolId}) =>
      _signIn('/auth/otp/verify', {'phone': phone, 'code': code, 'schoolId': ?schoolId});

  Future<LoginResult> _signIn(String path, Json body) async {
    await forget();
    final r = await post(path, body);
    if (r is Map && r['accessToken'] is String) {
      await store.write(_kServer, server);
      await _setToken(r['accessToken'] as String);
      await loadMe();
      return LoggedIn();
    }
    if (r is Map && r['needsProfile'] == true) return ChooseSchool((r['profiles'] as List).cast<Json>());
    throw ApiException(403, 'This app is for school staff (accounts, counsellor and others). Please use the right VidyaOS app for your role.');
  }

  Future<Json> loadMe() async {
    final m = await get('/auth/me') as Json;
    if (const ['parent', 'teacher', 'school_admin', 'principal', 'driver', 'platform_admin'].contains((m['role'] as Map?)?['key']) || m['school'] == null) {
      await signOut();
      throw ApiException(403, 'This app is for school staff (accounts, counsellor and others). Please use the right VidyaOS app for your role.');
    }
    return me = m;
  }

  /// Drops the sign-in held on this phone.
  Future<void> forget() async {
    me = null;
    _refresh = null;
    await store.write(_kRefresh, null);
    await _setToken(null);
  }

  /// Ends the session on the server too.
  Future<void> signOut() async {
    try {
      if (_refresh != null) await _send('POST', '/auth/logout');
    } on ApiException {
      // Signing out must work without a network.
    }
    await forget();
  }
}
