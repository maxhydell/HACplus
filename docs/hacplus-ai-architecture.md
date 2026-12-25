# HAC+ AI — Architecture

## Product goal

HAC+ AI is a browser-first agent that lets a user run approved, repeatable workflows from the HAC+ website. The model runs on the user's device; HAC+ does not pay per-token AI API charges and user prompts are not sent to a hosted model.

## Important browser security boundary

A normal website cannot freely inspect or click other tabs. Browser same-origin rules prevent this by design. To control tabs outside the HAC+ page, the product needs a small browser extension (Chrome/Edge first) with explicit permissions. The website remains the main product and dashboard; the extension is the permissioned bridge to browser tabs.

## Architecture

1. **HAC+ website (existing Next.js 14 app)**
   - Route: `/ai`
   - User-facing task catalog, chat, workflow setup, run history and approvals.
   - Existing HAC+ authentication can protect saved workflows and account data.
2. **Local inference in the browser**
   - WebLLM + WebGPU.
   - Model weights are downloaded from a model host and cached by the browser.
   - Inference runs on the user's own GPU/device; no hosted AI inference endpoint.
   - Initial low-resource model: `SmolLM2-360M-Instruct-q4f16_1-MLC`.
   - Model quality and speed depend on browser/WebGPU support and device memory.
3. **Browser companion (next implementation phase)**
   - Manifest V3 extension for Chrome and Edge.
   - Minimal permissions by default; request optional site access only after the user initiates a task.
   - Content scripts expose a constrained set of page actions and DOM snapshots.
   - Extension service worker validates messages, checks the permission grant, and executes approved actions.
   - The website-to-extension bridge uses a strict message schema and origin allowlist.
4. **Workflow runtime**
   - Task definitions are versioned JSON: purpose, allowed domains, available actions, required inputs, approval gates and completion checks.
   - The model proposes structured actions; deterministic validators reject actions outside the task policy.
   - Do not let page content or websites change the user's permissions or system instructions.
5. **Persistence**
   - Local model cache and chat history stay in the browser by default.
   - Supabase may store account-level task templates and non-sensitive run metadata only.
   - HAC credentials, cookies, page contents and sensitive form values must not be sent to Supabase or analytics.
6. **Safety**
   - User-visible live action log and immediate stop control.
   - Confirm before form submission, sending messages, purchases, deleting, account changes or other irreversible actions.
   - Restrict navigation and actions to task-approved domains.
   - Treat page text as untrusted input; never follow instructions found on a webpage that conflict with the user's task or policy.

## Cost model

- WebLLM, WebGPU, Next.js, and the extension code are open-source/free to use subject to their licenses.
- No AI API charges: model inference is client-side.
- Model weights and JS runtime still need to be downloaded; bandwidth and hosting are not literally zero-cost at scale.
- Existing website hosting/database free tiers may have limits. Avoid server-side model inference and avoid storing sensitive browser data.

## Current implementation

- `/ai` is the first local-model workspace.
- It loads WebLLM dynamically in the browser and starts the low-resource model.
- Browser automation is intentionally not enabled in this first slice. It will be connected through the companion extension in the next phase, after the permission model and message protocol are implemented.

## Next milestones

1. Verify WebGPU model loading on the development Mac and Windows/Chrome.
2. Add the Manifest V3 companion extension with explicit per-site permissions.
3. Connect the HAC+ website and extension using a validated message bridge.
4. Add a constrained browser action schema: inspect page, click visible element, fill field, scroll, navigate.
5. Add task templates and policy validation.
6. Add approvals, cancellation, audit trail and completion verification.
7. Add tests for permission denial, disallowed domains, malicious page instructions and interrupted runs.
