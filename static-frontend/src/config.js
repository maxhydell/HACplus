// Public browser configuration only. These are placeholders, not working credentials.
// Private test mode is opt-in and must be built for its exact HTTPS path/origin.
// Supabase anon/publishable key is not a secret; RLS is the security boundary.
export const config = Object.freeze({
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL || '',
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
  stripePublishableKey: 'pk_live_51Q8h7wLJ3VgJZd9kgAnBWVwRGm3B4fQKfZS2cfizsJ59Y9BfKh4WHi7YRft9msVdqYpySd9W2gbKQqR4cdU3XNr200q66fQWLB',
  entraProviderConfigured: import.meta.env.VITE_ENTRA_PROVIDER_CONFIGURED === 'true',
  callbackUrl: import.meta.env.VITE_OAUTH_CALLBACK_URL || '',
  appOrigin: import.meta.env.VITE_APP_ORIGIN || '',
  basePath: import.meta.env.BASE_URL,
  privateLoginConfigured: import.meta.env.VITE_PRIVATE_LOGIN_CONFIGURED === 'true',
  privateAppOrigin: import.meta.env.VITE_PRIVATE_APP_ORIGIN || '',
  privateTestPath: import.meta.env.VITE_PRIVATE_TEST_PATH || '',
});
export function configReady(c = config) {
  return Boolean(c.supabaseUrl.startsWith('https://') && c.supabaseAnonKey &&
    c.entraProviderConfigured === true &&
    c.callbackUrl === new URL(c.basePath, locationBase(c)).toString() &&
    c.appOrigin === new URL(c.basePath, locationBase(c)).origin && location.origin === c.appOrigin);
}
function locationBase(c) { return c.appOrigin || 'https://invalid.example'; }
