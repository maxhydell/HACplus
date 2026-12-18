# Personal Grade Dashboard repair package — v2.1.0

Target upstream: `tanushchauhan/GradeMate`
Pinned base: `17d86a9c10a336cf058073cc1bc84936ade8022c`

This is the cumulative prototype patch: it retains the v2.0.0 synthetic behavior, accessibility, route-brand and precision fixes, plus the minimum verified upstream case rename and the v2.1.0 root-layout/style isolation fix.

## Upstream changes

1. **Case-sensitive import repair:** rename `components/Hero/btn.js` to `components/Hero/Btn.js`. The renamed file is byte-for-byte identical to pinned upstream blob `4b0f1666d2ec57b3934edfb37c6f0c76cfdac63f`; this fixes the existing `./Btn` import on case-sensitive filesystems.
2. **Root-layout chrome isolation:** in `app/layout.js`, define the exact prototype-route predicate `pathname === "/prototype" || pathname.startsWith("/prototype/")`. Gate Header, Footer and ScrollToTop with that predicate. The existing `/dashboard` Header/Footer gate remains intact, and all non-prototype route behavior is preserved.
3. **Google Fonts request removal:** remove only the external Google Fonts CSS `@import` line from `styles/index.css`. Keep the existing `next/font/google` Inter setup in the root layout and the `font-family: "Inter", sans-serif` declaration, so Next.js can serve the compiled font locally and system fallback remains available. No browser network code or new dependency is added.

Pinned preimage blob checks used to generate the patch:
- `app/layout.js`: `8e75a0d39392a2d6beb9e583cd0614c378a00e2f`
- `styles/index.css`: `940c933507b1fa29c65bb7df7d3005f7545c2fa3`
- `components/Hero/btn.js`: `4b0f1666d2ec57b3934edfb37c6f0c76cfdac63f`

## Retained v2.0.0 prototype behavior

- Repeat New grade events create unique assignment IDs and real rows.
- Repeat corrections apply distinct scores; same-score refreshes are no-ops.
- What-if supports adding or replacing an assignment by ID without mutating source data.
- Exact values retain native precision; rounded values indicate approximation; hypothetical output is explicitly an estimate.
- Prototype brand link remains within `/prototype`; mobile icon-only tabs have accessible labels.
- Synthetic-only data and the UI-source/license notice are retained.

## Patch scope

The only modified pre-existing upstream files are `app/layout.js` and `styles/index.css`; the only upstream path rename is the case-only `components/Hero/btn.js` → `components/Hero/Btn.js`. All other changes are additions under the isolated prototype, tests, and documentation. Preserve the upstream MIT `LICENSE`, copyright notices, and git provenance.

No live grade data, school login, credentials, private data, external writes, GitHub writes, deployment, or new network code are used.
