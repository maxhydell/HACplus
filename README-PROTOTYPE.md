# Personal Grade Dashboard — synthetic prototype overlay

Additive overlay for GradeMate at commit `17d86a9c10a336cf058073cc1bc84936ade8022c`. Copy this folder's contents into a full checkout at that commit, preserving existing paths. It adds `/prototype` and does not overwrite the upstream dashboard, authentication, API, or license files.

## Run

From the full upstream checkout:

```sh
npm install
npm run dev
# http://localhost:3000/prototype
```

Node 18.17 or newer is required by upstream. The app will require its full upstream package/dependency files. The prototype route itself does not need `.env`, a school account, import, live source, database, network login, or production endpoints.

## Third-party design research (verified GitHub source and repository-level licenses)

This pass uses **inspiration only**; no source component code was copied. The existing React/Tailwind setup is sufficient, so no package dependency was added.

- **shadcn/ui** — repository `https://github.com/shadcn-ui/ui`; MIT, `LICENSE.md` (Copyright 2023 shadcn). Reviewed `apps/v4/registry/bases/base/ui/card.tsx`, `button.tsx`, `table.tsx`, and `chart.tsx`. Applied the compositional ideas: distinct card regions, clear button hierarchy, compact table-like assignment details, and chart-friendly responsive containment. These are independent CSS/JSX implementations, not copied components.
- **Tailwind CSS** — repository `https://github.com/tailwindlabs/tailwindcss`; MIT, `LICENSE` (Copyright Tailwind Labs, Inc.). Reviewed `README.md` and verified license text. The project already uses Tailwind upstream; this overlay keeps its styling local and scoped rather than adding Tailwind classes/config changes.
- **Recharts** — repository `https://github.com/recharts/recharts`; MIT, `LICENSE` (Copyright 2015-present recharts). Reviewed `src/cartesian/Area.tsx`, `src/cartesian/Line.tsx`, and `src/component/ResponsiveContainer.tsx`. Responsive chart containment and restrained series treatment informed the layout. No chart library is added because this prototype's grade cards and assignment list do not justify it.
- **Radix Primitives** — repository `https://github.com/radix-ui/primitives`; MIT, `LICENSE` (Copyright 2022 WorkOS). Reviewed `packages/react/tabs/src/tabs.tsx`. Keyboard-aware navigation and clear active-state patterns informed the small local nav; no Radix code or dependency was added.

Repository source URLs:

- https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/bases/base/ui/card.tsx
- https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/bases/base/ui/button.tsx
- https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/bases/base/ui/table.tsx
- https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/bases/base/ui/chart.tsx
- https://github.com/tailwindlabs/tailwindcss/blob/main/README.md
- https://github.com/recharts/recharts/blob/main/src/cartesian/Area.tsx
- https://github.com/recharts/recharts/blob/main/src/cartesian/Line.tsx
- https://github.com/recharts/recharts/blob/main/src/component/ResponsiveContainer.tsx
- https://github.com/radix-ui/primitives/blob/main/packages/react/tabs/src/tabs.tsx

## Files

- `app/prototype/page.js` — isolated Next.js route and metadata.
- `app/prototype/prototype-dashboard.js` — standalone synthetic UI and interactions.
- `app/prototype/prototype.css` — local responsive light/dark design.
- `lib/synthetic-grade-model.js` — pure snapshot transition and estimate logic.
- `public/prototype-manifest.json` — optional manifest descriptor (not automatically linked by this overlay).

## Safety and behavior

Only fictional sample classes, work, timestamps, and scores are used. The mock snapshot generator emits fresh, ordered synthetic snapshot identifiers/timestamps for repeatable new-grade and correction actions. Duplicate/stale/failure events do not replace accepted data. Corrections revise assignment detail in a later snapshot. What-if calculations aggregate on a separate object and do not mutate source assignments. Estimates are unavailable when category weights or category work are insufficient. In-app events are simulated; there is no Web Push setup or integration.

## Provenance and notices

Keep the upstream GradeMate `LICENSE` file, copyright notice and git provenance when applying the overlay. The four referenced repositories' license texts were verified through their public `LICENSE` / `LICENSE.md` files. Since no code from those repositories was copied, no third-party source notices are required in the app code; this research notice records the inspected sources and distinguishes inspiration from copied material.

## v2.0 behavior and regression checks

- Repeated **New grade** actions add a distinct synthetic assignment each time (`b3`, `b4`, …); repeated corrections change the score each time. A same-score correction is treated as a no-op and does not advance the accepted snapshot.
- What-if can either add a hypothetical assignment or replace an existing one selected by assignment ID. It computes against temporary category totals; it does not mutate the accepted course or assignment records.
- Exact grades preserve source-native decimal precision, rounded grades carry an approximation marker, and estimated what-if output is explicitly prefixed with `~` and labeled as an estimate.
- The GradeMate brand link stays on `/prototype`. Mobile icon-only nav controls expose the accessible names “Overview”, “Courses”, and “Activity”.
- The prototype footer identifies the UI inspiration sources and states that no source code was copied. Keep the upstream GradeMate MIT `LICENSE` and copyright notices unchanged.

Run the pure model regression suite with:

```sh
node tests/prototype-behavior.test.mjs
```

The tests cover two consecutive new-grade actions, two distinct correction actions, a same-score no-op, duplicate/stale/failure snapshots, native precision display, assignment replacement by ID, and source-data immutability.

## v2.1.0 root-layout isolation

- The upstream root layout suppresses its global `Header`, `Footer`, and `ScrollToTop` only when the pathname is exactly `/prototype` or is a descendant of `/prototype/`. The pre-existing `/dashboard` Header/Footer behavior and all other route behavior remain unchanged.
- Removed the global `styles/index.css` Google Fonts `@import`, which caused the browser to request Google Fonts CSS on the prototype route. The root layout's existing `next/font/google` Inter integration remains in place; Next.js compiles and serves that font as a local asset. The global `body` font-family declaration and all other stylesheet rules remain unchanged. No browser-side network code or new dependency was added.
- `tests/prototype-layout-isolation.test.mjs` checks the exact route predicate, the three chrome gates, the retained local Inter integration, and the absence of a Google Fonts CSS import.

Run both regression suites:

```sh
node tests/prototype-behavior.test.mjs
node tests/prototype-layout-isolation.test.mjs
```
