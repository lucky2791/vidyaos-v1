/// Which server the app talks to. The defaults are the development server; a build for
/// another one passes its own addresses, for example:
/// flutter build apk --dart-define=API_URL=https://api.example.com --dart-define=WEB_URL=https://example.com
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'https://dev.api.vidyantaos.com');

/// The web app, for the things the app hands over to the browser (online fee payment).
const webUrl = String.fromEnvironment('WEB_URL', defaultValue: 'https://dev.vidyantaos.com');
