# HAC+ website and administrator setup

## Published routes

- Student dashboard: https://maxhydell.github.io/HACplus/
- Product website: https://maxhydell.github.io/HACplus/app/
- Private administration: https://maxhydell.github.io/HACplus/admin/

The Pages workflow builds the Vite multi-page app at the repository root. The previous `/private-test/` output is no longer assembled.

## First administrator

The database migration seeds `maxhydell@gmail.com` as the protected `owner` administrator. The owner cannot be removed, disabled or demoted. Additional administrator emails can be authorized or removed in the Admin screen.

## Supabase Auth setup required for admin sign-in

The Admin page supports Google OAuth and email magic links. In Supabase Dashboard → Authentication → Providers:

1. Enable Google and supply a Google OAuth Client ID and Client Secret.
2. Enable Email sign-in / magic links.
3. In Authentication → URL Configuration, set the Site URL to `https://maxhydell.github.io/HACplus/admin/` and add `https://maxhydell.github.io/HACplus/admin/` to Additional Redirect URLs.
4. In Google Cloud OAuth settings, add the Supabase callback URL: `https://bxwjrorpvgvuhmbevnnq.supabase.co/auth/v1/callback`.

Google credentials are secrets and must be entered in the Supabase dashboard; they are intentionally not stored in this repository.

## Analytics and privacy

The `site-analytics` Edge Function records deduplicated product-site page views with IP address, user agent, page path and a bounded referrer. Admin analytics are protected by Supabase RLS and the `hacplus_admins` allowlist. Student directory identifiers are pseudonymous in the admin UI; raw school S# values are not displayed.

The admin dashboard reports total student accounts, recently active accounts, product-page visits and refresh/login failures where corresponding events exist. Do not interpret missing event categories as zero underlying activity until the related event instrumentation is deployed.

## Database

Migrations added:
- `20261220020000_hacplus_admin_analytics.sql`
- `20261220021000_hacplus_protect_owner_admin.sql`
- `20261220022000_hacplus_admin_directory_access.sql`

They are applied to the HACplus Supabase project.
