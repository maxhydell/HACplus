# HAC+ AI Browser Companion

A permission-first Chrome extension for HAC+ AI. It can inspect only the browser tab you explicitly authorize. It does not read cookies, browsing history, or background tabs. If you use the separate sign-in dialog, credentials are sent only to that authorized tab for one sign-in attempt and are not saved in chat history.

## Easy install (development preview)

1. Download the [latest HAC+ AI preview ZIP](https://github.com/maxhydell/HACplus/archive/refs/heads/ai-workspace-redesign.zip).
2. Unzip the file.
3. In Chrome or Microsoft Edge, open `chrome://extensions` (Edge: `edge://extensions`).
4. Turn on **Developer mode**.
5. Select **Load unpacked**.
6. Open the unzipped project and select its **extension** folder.
7. Open the webpage you want HAC+ AI to inspect.
8. Click the HAC+ AI puzzle-piece extension icon and select **Authorize this tab**.
9. Return to HAC+ AI and click **Attach authorized tab**.

## Permissions

- `activeTab`: temporary access to the tab the user explicitly authorizes.
- `scripting`: read visible page text and links from that authorized tab.
- `storage`: keep the selected tab authorization for the current browser session.
- No host-wide browsing access, cookies, history, or webRequest permission.

## Privacy

Page text is passed to the HAC+ AI page only after a user authorizes a tab. The current local-model mode processes prompts on the user's device. The extension does not send page content to a server. Model files are downloaded from the WebLLM model host.

Privacy policy: https://hacplus.app/ai-extension-privacy

## Chrome Web Store

This source build is for testing. Public release requires a developer account, a privacy policy, store listing assets, permission review, and Chrome Web Store approval. Do not claim store approval until Google approves the listing.
