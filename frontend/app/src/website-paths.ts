/**
 * Addresses that belong to the public website when it shares the app's address.
 * Used by the preview server (to pass them on) and by the service worker (to leave
 * them alone). Everything else is the app. Keep in step with frontend/website/app.
 */
export const WEBSITE_PATHS = /^\/($|\?|(features|apps|pricing|security|about|demo|privacy|terms|resources|boards|solutions|school-management-software|sitemaps|_next|screens|api\/demo-request)($|\/|\?)|(sitemap\.xml|robots\.txt|llms\.txt|llms-full\.txt|og\.png|site-icon\.png|site-icon-apple\.png|logo-vidyaos\.png|logo-ethersoftex\.png)($|\?))/;
