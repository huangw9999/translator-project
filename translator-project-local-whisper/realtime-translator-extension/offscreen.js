const WS_URL = "ws://127.0.0.1:8787";

let stream = null;
let mediaRecorder = null;
let ws = null;
let activeSession = null;
let chunkIndex = 0;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message.type === "OFFSCREEN_START") {
      await startRecording(message.session);
    }

    if (message.type === "OFFSCREEN_STOP") {
      await stopRecording();
    }

    sendResponse({ ok: true });
  })().catch((err) => {
    console.error(err);
    chrome.runtime.sendMessage({
      type: "RECORDING_ERROR",
      error: err?.message || String(err)
    });
    sendResponse({ ok: false, error: err?.message || String(err) });
  });

  return true;
});

async function startRecording(session) {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    return;
  }

  activeSession = session;
  chunkIndex = 0;

  stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    },
    video: false
  });

  ws = new WebSocket(WS_URL);
  ws.binaryType = "arraybuffer";

  ws.onopen = async () => {
    ws.send(JSON.stringify({
      type: "SESSION_START",
      sessionId: session.sessionId,
      startedAt: session.startedAt,
      fromLang: session.fromLang,
      toLang: session.toLang,
      source: session.source
    }));

    await chrome.runtime.sendMessage({
      type: "OFFSCREEN_STATUS",
      status: "recording_started",
      session
    });
  };

  ws.onmessage = async (event) => {
    const data = JSON.parse(event.data);

    if (data.type === "partial") {
      await chrome.runtime.sendMessage({
        type: "TRANSCRIPT_UPDATE",
        payload: data
      });
    }

    if (data.type === "final") {
      await chrome.runtime.sendMessage({
        type: "TRANSCRIPT_FINAL",
        payload: data
      });
    }
  };

  ws.onerror = async () => {
    await chrome.runtime.sendMessage({
      type: "RECORDING_ERROR",
      error: "WebSocket 连接失败"
    });
  };

  mediaRecorder = new MediaRecorder(stream, {
    mimeType: "audio/webm"
  });

  mediaRecorder.ondataavailable = async (event) => {
    if (!event.data || event.data.size === 0) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    const arrayBuffer = await event.data.arrayBuffer();

    ws.send(JSON.stringify({
      type: "AUDIO_CHUNK_META",
      sessionId: activeSession.sessionId,
      chunkIndex,
      mimeType: event.data.type || "audio/webm",
      createdAt: new Date().toISOString()
    }));

    ws.send(arrayBuffer);
    chunkIndex += 1;
  };

  mediaRecorder.start(1000);
}

async function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  }

  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: "SESSION_END",
      sessionId: activeSession?.sessionId,
      endedAt: new Date().toISOString()
    }));
    ws.close();
  }

  stream = null;
  mediaRecorder = null;
  ws = null;
  activeSession = null;

  await chrome.runtime.sendMessage({
    type: "OFFSCREEN_STATUS",
    status: "recording_stopped"
  });
}
