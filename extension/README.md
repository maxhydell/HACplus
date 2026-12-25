# HAC+ AI Browser Companion (development)

This is an early Chrome Manifest V3 companion for the HAC+ AI website.

## Load unpacked

1. Open Chrome and visit `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Select this `extension/` folder.
5. Open HAC+ AI in another tab.
6. On a normal website tab you want to authorize, click the HAC+ AI extension icon and choose **Authorize this tab**.

The first version supports read-only page inspection only. It does not click, fill, submit forms, send messages, purchase, delete, or access cookies. Interactive actions will be added only after an explicit per-action approval UI and safety checks are in place.

## Website bridge protocol

The HAC+ AI page can post same-window messages with:
- `channel: "HACPLUS_AI"`
- `type: "HACPLUS_GET_STATUS"` or `"HACPLUS_RUN_ACTION"`
- unique `requestId`
- for actions, `action: { type: "inspect" | "clickText" | "fillLabel", ... }`

Responses arrive as `HACPLUS_AI_RESPONSE` messages. The service worker accepts requests only from the HAC+ AI production origins or localhost development origin.

## Before Chrome Web Store submission

- Replace temporary development origins with the exact production origin(s).
- Add a privacy policy and accurate single-purpose listing.
- Test on clean Chrome profiles, macOS and Windows.
- Verify every permission is necessary and explain the optional tab authorization clearly.
- Package the extension directory as a ZIP and submit it through the Chrome Web Store developer dashboard.
- Chrome Web Store developer registration currently has a one-time $5 fee.
