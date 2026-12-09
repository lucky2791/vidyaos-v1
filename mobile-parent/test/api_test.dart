import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:vidyaos_parent/api.dart';
import 'package:vidyaos_parent/ui.dart';

import 'fake_server.dart';

void main() {
  test('an expired token is renewed once for calls made together', () async {
    var renewals = 0;
    final store = MemoryStore()
      ..values.addAll({'vos.server': 'http://demo.test', 'vos.token': 'old', 'vos.refresh': 'r1'});
    final api = Api(store, server: 'http://demo.test', client: MockClient((req) async {
      if (req.url.path == '/api/auth/refresh') {
        renewals++;
        expect(req.headers['cookie'], 'vos_rt=r1');
        return reply({'accessToken': 'new', 'tokenType': 'Bearer'}, 200,
            {'set-cookie': 'vos_rt=r2; Max-Age=100; Path=/api/auth; HttpOnly'});
      }
      return req.headers['authorization'] == 'Bearer new' ? reply({'ok': true}) : reply({'error': {'message': 'Expired'}}, 401);
    }));
    await api.restore();

    await Future.wait([api.get('/a'), api.get('/b'), api.get('/c')]);

    expect(renewals, 1);
    expect(store.values['vos.token'], 'new');
    expect(store.values['vos.refresh'], 'r2');
  });

  test('a refused renewal signs the person out', () async {
    var signedOut = false;
    final store = MemoryStore()
      ..values.addAll({'vos.server': 'http://demo.test', 'vos.token': 'old', 'vos.refresh': 'r1'});
    final api = Api(store, server: 'http://demo.test', client: MockClient((req) async => reply({'error': {'message': 'Sign in again'}}, 401)))
      ..onSignedOut = () => signedOut = true;
    await api.restore();

    await expectLater(api.get('/a'), throwsA(isA<ApiException>()));

    expect(signedOut, isTrue);
    expect(api.signedIn, isFalse);
    expect(store.values.containsKey('vos.refresh'), isFalse);
  });

  test('the server\'s own message is shown', () async {
    final api = Api(MemoryStore(),
        client: MockClient((req) async => reply({'error': {'code': 'UNAUTHORIZED', 'message': 'Wrong password.'}}, 401)));

    await expectLater(
      api.login('a@b.c', 'x'),
      throwsA(isA<ApiException>().having((e) => e.message, 'message', 'Wrong password.')),
    );
  });

  test('a staff account is refused and not kept', () async {
    final store = MemoryStore();
    final api = Api(store, server: 'http://demo.test', client: MockClient((req) async {
      if (req.url.path == '/api/auth/login') return reply({'accessToken': 't', 'tokenType': 'Bearer'});
      if (req.url.path == '/api/auth/me') return reply({'role': {'key': 'teacher'}});
      return reply({'ok': true});
    }));

    await expectLater(api.login('a@b.c', 'x'), throwsA(isA<ApiException>()));

    expect(api.signedIn, isFalse);
    expect(store.values.containsKey('vos.token'), isFalse);
  });

  test('a phone number in two schools asks which one', () async {
    final api = Api(MemoryStore(), client: MockClient((req) async {
      expect((jsonDecode(req.body) as Json).containsKey('schoolId'), isFalse);
      return reply({'needsProfile': true, 'profiles': [{'schoolId': 's1', 'schoolName': 'One'}]});
    }));

    expect(await api.login('9999999999', 'x'), isA<ChooseSchool>());
  });

  test('a sign-in for another server is dropped', () async {
    final store = MemoryStore()..values.addAll({'vos.server': 'https://old.test', 'vos.token': 't', 'vos.refresh': 'r'});
    final api = Api(store, server: 'https://new.test');
    await api.restore();

    expect(api.signedIn, isFalse);
    expect(store.values.containsKey('vos.refresh'), isFalse);
  });

  test('money is written the Indian way', () {
    expect(rupees(0), '₹0');
    expect(rupees(260000), '₹2,600');
    expect(rupees(1234567850), '₹1,23,45,678.50');
  });
}
