const status = document.getElementById("status");
document.getElementById("authorize").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/.test(tab.url || "")) {
    status.textContent = "Open a regular website tab first.";
    return;
  }
  await chrome.storage.session.set({
    authorizedTabId: tab.id,
    authorizedAt: Date.now(),
    authorizedOrigin: new URL(tab.url).origin
  });
  status.textContent = "Authorized this tab. Return to HAC+ AI.";
});
