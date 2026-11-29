/** Everything that differs between computers and servers. See .env.example. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:4173').replace(/\/$/, '');
/** Empty when the app shares the website's address (the usual setup): links are then /login and /register. */
export const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, '');
/** Where the website reads plans from (server side). */
export const API_URL = (process.env.VIDYAOS_API_URL || 'http://127.0.0.1:4000').replace(/\/$/, '');
export const FORM_URL = process.env.NEXT_PUBLIC_FORM_URL || '/api/demo-request';
