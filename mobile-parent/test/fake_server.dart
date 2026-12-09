import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:vidyaos_parent/api.dart';

/// Answers like the demo server did when test/fixtures/api.json was captured.
class FakeServer {
  FakeServer() {
    final file = jsonDecode(File('test/fixtures/api.json').readAsStringSync()) as Json;
    for (final e in (file['answers'] as Json).entries) {
      answers[e.key.split('?').first] = e.value;
    }
  }

  final Map<String, dynamic> answers = {};

  /// Every change the app asked for, as (path, body).
  final List<(String, Json)> posts = [];

  Json get me => answers['/auth/me'] as Json;
  List<Json> get children => (me['children'] as List).cast<Json>();

  Future<http.Response> handle(http.Request request) async {
    final path = request.url.path.replaceFirst('/api', '');
    if (request.method == 'POST') {
      posts.add((path, jsonDecode(request.body) as Json));
      return reply({'ok': true});
    }
    final body = answers[path];
    return body == null ? reply({'error': {'message': 'No fixture for $path'}}, 404) : reply(body);
  }

  Future<Api> signedIn() async {
    final store = MemoryStore()
      ..values.addAll({'vos.server': 'http://demo.test', 'vos.token': 't', 'vos.refresh': 'r'});
    final api = Api(store, server: 'http://demo.test', client: MockClient(handle));
    await api.restore();
    await api.loadMe();
    return api;
  }
}

http.Response reply(Object body, [int status = 200, Map<String, String> headers = const {}]) => http.Response.bytes(
      utf8.encode(jsonEncode(body)),
      status,
      headers: {'content-type': 'application/json; charset=utf-8', ...headers},
    );
