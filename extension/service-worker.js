const MAX_TEXT = 12000;
const ALLOWED_ORIGINS = new Set([
  "https://hacplus.app",
  "https://www.hacplus.app",
  "http://localhost:3000"
]);

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) return;
  await chrome.storage.session.set({
    authorizedTabId: tab.id,
    authorizedAt: Date.now(),
    authorizedOrigin: new URL(tab.url).origin
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "HACPLUS_GET_STATUS") return;
  chrome.storage.session.get(["authorizedTabId", "authorizedAt", "authorizedOrigin"])
    .then((state) => sendResponse({
      ok: true,
      connected: Number.isInteger(state.authorizedTabId),
      authorizedAt: state.authorizedAt || null,
      origin: state.authorizedOrigin || null
    }));
  return true;
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "HACPLUS_RUN_ACTION") return;
  (async () => {
    const senderOrigin = sender.url ? new URL(sender.url).origin : "";
    if (!ALLOWED_ORIGINS.has(senderOrigin)) {
      throw new Error("Request origin is not authorized.");
    }
    const state = await chrome.storage.session.get(["authorizedTabId"]);
    const tabId = state.authorizedTabId;
    if (!Number.isInteger(tabId)) throw new Error("Authorize a browser tab using the extension icon first.");
    const tab = await chrome.tabs.get(tabId);
    if (!tab?.url || !/^https?:/.test(tab.url)) throw new Error("Authorized tab is unavailable.");
    const action = message.action;
    if (!action || !["inspect", "clickText", "fillLabel"].includes(action.type)) {
      throw new Error("Unsupported action.");
    }
    const [result] = await chrome.scripting.executeScript({
      target: { tabId },
      func: async (task) => {
        const clean = (value) => String(value || "").slice(0, 12000);
        if (task.type === "inspect") {
          return {
            title: document.title,
            url: location.href,
            text: clean(document.body?.innerText),
            links: Array.from(document.querySelectorAll("a"))
              .slice(0, 60)
              .map((a) => ({ text: clean(a.innerText).slice(0, 160), href: a.href }))
          };
        }
        if (task.type === "clickText") {
          const wanted = String(task.text || "").trim().toLowerCase();
          if (!wanted) throw new Error("Button or link text is required.");
          const candidates = Array.from(document.querySelectorAll("button, a, [role=button]"));
          const target = candidates.find((el) => clean(el.innerText || el.getAttribute("aria-label")).trim().toLowerCase() === wanted);
          if (!target) throw new Error("Could not find an exact matching button or link.");
          target.click();
          return { clicked: clean(target.innerText || target.getAttribute("aria-label")) };
        }
        if (task.type === "fillLabel") {
          const wanted = String(task.label || "").trim().toLowerCase();
          const labels = Array.from(document.querySelectorAll("label"));
          const label = labels.find((el) => clean(el.innerText).trim().toLowerCase() === wanted);
          const input = label?.htmlFor ? document.getElementById(label.htmlFor) : label?.querySelector("input,textarea");
          if (!input || !("value" in input)) throw new Error("Could not find an input associated with that exact label.");
          input.focus();
          const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
          if (setter) setter.call(input, String(task.value ?? ""));
          else input.value = String(task.value ?? "");
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          return { filledLabel: wanted };
        }
        throw new Error("Unknown action.");
      },
      args: [action]
    });
    sendResponse({ ok: true, result: result?.result ?? null });
  })().catch((error) => sendResponse({ ok: false, error: error.message || "Action failed." }));
  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await chrome.storage.session.get(["authorizedTabId"]);
  if (state.authorizedTabId === tabId) {
    await chrome.storage.session.remove(["authorizedTabId", "authorizedAt", "authorizedOrigin"]);
  }
});
