# Cumulative patch manifest v2.4.0

Base: the tested v2.1.0 additive patch against the pinned upstream checkout. This cumulative patch is composed as the v2.1.0 patch followed by this release's additions. It does not modify root `README.md` or add/overwrite root `.env.example`.

Adds a standalone Vite Pages app, Microsoft Entra-only PKCE sign-in, safe async auth transitions, focus-preserving refresh, a static authorized dashboard with a local what-if estimate, a gated normalized provenance contract, and a per-owner serialized writer migration. Existing v2.1 synthetic prototype remains separate and unchanged.

No real tenant/provider configuration, owner UUID, credentials, grade records, deployment, or external writes are included. A package lockfile is not included because registry access timed out; this is an explicitly open release gate, not a claimed completed requirement.
