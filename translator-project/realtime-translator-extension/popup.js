const fromLangEl = document.getElementById("fromLang");
const toLangEl = document.getElementById("toLang");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");

async function saveSettings() {
  await chrome.storage.local.set({
    fromLang: fromLangEl.value,
    toLang: toLangEl.value
  });
}

async function loadSettings() {
  const data = await chrome.storage.local.get({
    fromLang: "ja-JP",
    toLang: "zh-CN"
  });

  fromLangEl.value = data.fromLang;
  toLangEl.value = data.toLang;
}

fromLangEl.addEventListener("change", saveSettings);
toLangEl.addEventListener("change", saveSettings);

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

stopBtn.addEventListener("click", () => {
  window.close();
});

loadSettings();