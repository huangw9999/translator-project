const WS_URL = "ws://127.0.0.1:8787";

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const statusEl = document.getElementById("status");
const logEl = document.getElementById("log");

let stream = null;
let mediaRecorder = null;
let ws = null;
let activeSession = null;
let chunkIndex = 0;

function log(message) {
  const now = new Date().toLocaleTimeString();
  logEl.textContent = `[${now}] ${message}\n` + logEl.textContent;
}

async function startRecording() {
  try {
    startBtn.disabled = true;
    stopBtn.disabled = true;
    statusEl.textContent = "状态：准备创建会话";

    const settings = await chrome.storage.local.get({
      fromLang: "ja-JP",
      toLang: "zh-CN"
    });

    const resp = await chrome.runtime.sendMessage({
      type: "START_TRANSLATION",
      source: "microphone",
      fromLang: settings.fromLang,
      toLang: settings.toLang
    });

    if (!resp?.ok || !resp.session) {
      throw new Error(resp?.error || "无法创建会话");
    }

    activeSession = resp.session;
    chunkIndex = 0;

    statusEl.textContent = "状态：请求麦克风权限中";
    log("正在请求麦克风权限，请在浏览器弹窗中点允许");

    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video: false
    });

    log("麦克风权限已获取");
    statusEl.textContent = "状态：连接 WebSocket 中";

    ws = new WebSocket(WS_URL);
    ws.binaryType = "arraybuffer";

    ws.onopen = async () => {
      ws.send(JSON.stringify({
        type: "SESSION_START",
        sessionId: activeSession.sessionId,
        startedAt: activeSession.startedAt,
        fromLang: activeSession.fromLang,
        toLang: activeSession.toLang,
        source: activeSession.source
      }));

      statusEl.textContent = "状态：录音中";
      log("WebSocket 已连接，开始录音");
      stopBtn.disabled = false;

      await chrome.runtime.sendMessage({
        type: "OFFSCREEN_STATUS",
        status: "recording_started",
        session: activeSession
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

      if (data.type === "server_ready") {
        log("服务端已就绪");
      }

      if (data.type === "server_ack") {
        log("会话已在服务端建立");
      }
    };

    ws.onerror = async () => {
      statusEl.textContent = "状态：WebSocket 连接失败";
      log("WebSocket 连接失败");
      await chrome.runtime.sendMessage({
        type: "RECORDING_ERROR",
        error: "WebSocket 连接失败"
      });
    };

    ws.onclose = () => {
      log("WebSocket 已关闭");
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
  } catch (err) {
    console.error("[recorder] startRecording error:", err);
    statusEl.textContent = `状态：错误 - ${err.message || err}`;
    log(`启动失败：${err.message || err}`);
    startBtn.disabled = false;
    stopBtn.disabled = true;

    await chrome.runtime.sendMessage({
      type: "RECORDING_ERROR",
      error: err?.message || String(err)
    });
  }
}

async function stopRecording() {
  try {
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

    await chrome.runtime.sendMessage({
      type: "STOP_TRANSLATION"
    });

    await chrome.runtime.sendMessage({
      type: "OFFSCREEN_STATUS",
      status: "recording_stopped"
    });

    stream = null;
    mediaRecorder = null;
    ws = null;
    activeSession = null;
    chunkIndex = 0;

    statusEl.textContent = "状态：已停止";
    log("录音已停止");
    startBtn.disabled = false;
    stopBtn.disabled = true;
  } catch (err) {
    console.error("[recorder] stopRecording error:", err);
    statusEl.textContent = `状态：停止失败 - ${err.message || err}`;
    log(`停止失败：${err.message || err}`);
  }
}

startBtn.addEventListener("click", startRecording);
stopBtn.addEventListener("click", stopRecording);

stopBtn.disabled = true;