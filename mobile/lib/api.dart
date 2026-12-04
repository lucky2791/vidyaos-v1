import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Result of a sign-in attempt.
sealed class LoginResult {}

class LoggedIn extends LoginResult {}

/// The phone number belongs to more than one school: the person must pick one.
class ChooseSchool extends LoginResult {
  ChooseSchool(this.profiles);
  final List<Map<String, dynamic>> profiles;
}

/// Sign-in needs a second step this app does not do yet.
class NeedsCode extends LoginResult {}

class ApiException implements Exception {
  ApiException(this.status, this.message);
  final int status;
  final String message;
  @override
  String toString() => message;
}

/// Talks to the VidyaOS API. The base address is the school's own site, for example
/// https://school.example.com, and every call goes under /api.
class Api {
  Api._(this._prefs, this.baseUrl, this._token);

  static const _kBase = 'vos.base';
  static const _kToken = 'vos.token';

  final SharedPreferences _prefs;
  String baseUrl;
  String? _token;

  static Future<Api> load() async {
    final p = await SharedPreferences.getInstance();
    return Api._(p, p.getString(_kBase) ?? '', p.getString(_kToken));
  }

  bool get signedIn => _token != null;

  Future<void> signOut() async {
    _token = null;
    await _prefs.remove(_kToken);
  }

  Uri _uri(String path) => Uri.parse('${baseUrl.replaceAll(RegExp(r'/+$'), '')}/api$path');

  Map<String, String> get _headers => {
        'content-type': 'application/json',
        if (_token != null) 'authorization': 'Bearer $_token',
      };

  Future<dynamic> _decode(http.Response r) async {
    final body = r.body.isEmpty ? null : jsonDecode(r.body);
    if (r.statusCode == 401) await signOut();
    if (r.statusCode >= 400) {
      final msg = body is Map && body['message'] is String ? body['message'] as String : 'Something went wrong (${r.statusCode}).';
      throw ApiException(r.statusCode, msg);
    }
    return body;
  }

  Future<dynamic> get(String path) async => _decode(await http.get(_uri(path), headers: _headers));

  Future<dynamic> post(String path, [Object? body]) async =>
      _decode(await http.post(_uri(path), headers: _headers, body: jsonEncode(body ?? {})));

  Future<LoginResult> login(String base, String identifier, String password, {String? schoolId}) async {
    baseUrl = base.trim();
    await _prefs.setString(_kBase, baseUrl);
    final r = await post('/auth/login', {'identifier': identifier, 'password': password, if (schoolId != null) 'schoolId': schoolId});
    if (r is Map && r['accessToken'] is String) {
      _token = r['accessToken'] as String;
      await _prefs.setString(_kToken, _token!);
      return LoggedIn();
    }
    if (r is Map && r['needsProfile'] == true) return ChooseSchool((r['profiles'] as List).cast<Map<String, dynamic>>());
    return NeedsCode();
  }
}
