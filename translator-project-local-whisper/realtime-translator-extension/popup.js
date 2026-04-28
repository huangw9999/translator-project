const fromLangEl = document.getElementById("fromLang");
const startBtn = document.getElementById("startBtn");

async function saveSettings() {
  await chrome.storage.local.set({
    fromLang: fromLangEl.value,
    toLang: fromLangEl.value
  });
}

async function loadSettings() {
  const data = await chrome.storage.local.get({
    fromLang: "ja-JP"
  });

  fromLangEl.value = data.fromLang;
}

fromLangEl.addEventListener("change", saveSettings);

startBtn.addEventListener("click", async () => {
  try {
    await saveSettings();

    const currentWindow = await chrome.windows.getCurrent();

    await chrome.sidePanel.open({
      windowId: currentWindow.id
    });

    await chrome.tabs.create({
      url: chrome.runtime.getURL("recorder.html")
    });

    window.close();
  } catch (err) {
    console.error("[popup] start error:", err);
  }
});

loadSettings();
