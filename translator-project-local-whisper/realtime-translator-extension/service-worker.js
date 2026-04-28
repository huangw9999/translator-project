let currentSession = null;

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.set({
    fromLang: "ja-JP",
    toLang: "zh-CN"
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case "START_TRANSLATION": {
        currentSession = {
          sessionId: crypto.randomUUID(),
          startedAt: new Date().toISOString(),
          source: message.source,
          fromLang: message.fromLang,
          toLang: message.toLang
        };

        sendResponse({
          ok: true,
          session: currentSession
        });
        return;
      }

      case "STOP_TRANSLATION": {
        currentSession = null;
        sendResponse({ ok: true });
        return;
      }

      default: {
        sendResponse({ ok: true });
        return;
      }
    }
  })().catch((err) => {
    console.error("[service-worker] Error:", err);
    sendResponse({
      ok: false,
      error: err?.message || String(err)
    });
  });

  return true;
});