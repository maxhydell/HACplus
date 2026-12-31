# Patch manifest — Supabase bridge increment

Base: GradeMate public repository, pinned commit `17d86a9c10a336cf058073cc1bc84936ade8022c`, with the reviewed v2.1.0 cumulative overlay applied first.

This is an incremental patch on top of v2.1.0. Cloudflare Workers/D1 are not part of this version; it uses a Supabase migration, private owner-read RLS, a same-origin Next.js session adapter, and a machine-only Supabase Edge Function backed by a dedicated least-privilege PostgreSQL login (no service-role key). No external accounts, credentials, tokens, database instances, GitHub writes, deployments, or real grade data were accessed.

Added: `supabase/migrations/202612180001_protected_snapshot_bridge.sql`, `supabase/functions/snapshot-ingest/index.ts`, `supabase/config.toml`, `.env.example`, same-origin login/read routes, sign-in page, bridge client adapter, local synthetic HTTP end-to-end and unit tests, and setup/security documentation.

The patch contains placeholders only. The owner allowlist is intentionally empty after migration; all protected access fails until a private project operator configures exactly one owner. No production build, Supabase deployment, live database integration, or real Auth flow was performed in this environment.
