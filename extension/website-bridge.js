// Runs only on the HAC+ AI website. The page can request a limited set of
// actions from the extension; the service worker validates the sender origin.
window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const request = event.data;
  if (!request || request.channel !== "HACPLUS_AI" || typeof request.requestId !== "string") return;
  if (!["HACPLUS_GET_STATUS", "HACPLUS_RUN_ACTION"].includes(request.type)) return;
  chrome.runtime.sendMessage(request, (response) => {
    window.postMessage({
      channel: "HACPLUS_AI_RESPONSE",
      requestId: request.requestId,
      response: response || { ok: false, error: chrome.runtime.lastError?.message || "No response from extension." }
    }, location.origin);
  });
});
