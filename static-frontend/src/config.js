// Public browser configuration only. These are placeholders, not working credentials.
// Supabase anon/publishable key is not a secret; RLS is the security boundary.
export const config = Object.freeze({
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL || '',
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
  entraProviderConfigured: import.meta.env.VITE_ENTRA_PROVIDER_CONFIGURED === 'true',
  callbackUrl: import.meta.env.VITE_OAUTH_CALLBACK_URL || '',
  appOrigin: import.meta.env.VITE_APP_ORIGIN || '',
  basePath: import.meta.env.BASE_URL,
});
export function configReady(c = config) {
  return Boolean(c.supabaseUrl.startsWith('https://') && c.supabaseAnonKey &&
    c.entraProviderConfigured === true &&
    c.callbackUrl === new URL(c.basePath, locationBase(c)).toString() &&
    c.appOrigin === new URL(c.basePath, locationBase(c)).origin && location.origin === c.appOrigin);
}
function locationBase(c) { return c.appOrigin || 'https://invalid.example'; }
