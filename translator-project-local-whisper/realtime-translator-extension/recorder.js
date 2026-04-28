const LOCAL_ASR_URL = 'http://127.0.0.1:3000/asr';
const SEGMENT_MS = 3000;

const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const statusEl = document.getElementById('status');
const logEl = document.getElementById('log');

let stream = null;
let mediaRecorder = null;
let activeSession = null;
let chunkIndex = 0;
let uploadQueue = Promise.resolve();
let segmentStopTimer = null;
let isStopping = false;
let currentSettings = null;
let currentMimeType = '';

function log(message) {
  const now = new Date().toLocaleTimeString();
  logEl.textContent = `[${now}] ${message}\n` + logEl.textContent;
}

function getSupportedMimeType() {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm'
  ];

  for (const mimeType of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(mimeType)) {
      return mimeType;
    }
  }

  return '';
}

async function sendAudioToLocalServer(blob, settings, session, currentChunkIndex) {
  const formData = new FormData();
  formData.append('audio', blob, 'audio.webm');
  formData.append('sessionId', session.sessionId);
  formData.append('fromLang', settings.fromLang);
  formData.append('chunkIndex', String(currentChunkIndex));
  formData.append('chunkMs', String(SEGMENT_MS));
  formData.append('mode', 'transcribe');

  const response = await fetch(LOCAL_ASR_URL, {
    method: 'POST',
    body: formData
  });

  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result?.error || `本地服务调用失败：${response.status}`);
  }

  return result;
}

function clearSegmentTimer() {
  if (segmentStopTimer) {
    clearTimeout(segmentStopTimer);
    segmentStopTimer = null;
  }
}

function queueUpload(blob, settings, session, currentChunkIndex) {
  uploadQueue = uploadQueue.then(async () => {
    log(`正在发送第 ${currentChunkIndex + 1} 段音频到本地 Whisper 服务`);

    const result = await sendAudioToLocalServer(blob, settings, session, currentChunkIndex);

    await chrome.runtime.sendMessage({
      type: 'TRANSCRIPT_FINAL',
      payload: result
    });

    log(`第 ${currentChunkIndex + 1} 段完成：${result.text || '(空结果)'}`);
  }).catch(async (err) => {
    console.error('[recorder] chunk upload error:', err);
    statusEl.textContent = `状态：错误 - ${err.message || err}`;
    log(`本地识别失败：${err.message || err}`);

    await chrome.runtime.sendMessage({
      type: 'RECORDING_ERROR',
      error: err?.message || String(err)
    });
  });
}

function beginSegmentRecording() {
  if (!stream || !activeSession || isStopping) {
    return;
  }

  const segmentChunks = [];
  const segmentSession = activeSession;
  const settings = currentSettings;
  const currentChunkIndex = chunkIndex;
  chunkIndex += 1;

  mediaRecorder = currentMimeType
    ? new MediaRecorder(stream, { mimeType: currentMimeType })
    : new MediaRecorder(stream);

  mediaRecorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      segmentChunks.push(event.data);
    }
  };

  mediaRecorder.onerror = async (event) => {
    const err = event?.error || new Error('MediaRecorder 录音失败');
    console.error('[recorder] mediaRecorder error:', err);
    statusEl.textContent = `状态：错误 - ${err.message || err}`;
    log(`录音失败：${err.message || err}`);

    await chrome.runtime.sendMessage({
      type: 'RECORDING_ERROR',
      error: err?.message || String(err)
    });
  };

  mediaRecorder.onstop = () => {
    clearSegmentTimer();

    const blob = segmentChunks.length > 0
      ? new Blob(segmentChunks, { type: currentMimeType || 'audio/webm' })
      : null;

    if (blob && blob.size > 0) {
      queueUpload(blob, settings, segmentSession, currentChunkIndex);
    }

    mediaRecorder = null;

    if (!isStopping && stream && activeSession) {
      beginSegmentRecording();
    }
  };

  mediaRecorder.start();
  log(`开始录制第 ${currentChunkIndex + 1} 段音频`);

  segmentStopTimer = setTimeout(() => {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
    }
  }, SEGMENT_MS);
}

async function startRecording() {
  try {
    startBtn.disabled = true;
    stopBtn.disabled = true;
    statusEl.textContent = '状态：准备创建会话';

    currentSettings = await chrome.storage.local.get({
      fromLang: 'ja-JP'
    });

    const resp = await chrome.runtime.sendMessage({
      type: 'START_TRANSLATION',
      source: 'microphone',
      fromLang: currentSettings.fromLang,
      toLang: currentSettings.fromLang
    });

    if (!resp?.ok || !resp.session) {
      throw new Error(resp?.error || '无法创建会话');
    }

    activeSession = resp.session;
    chunkIndex = 0;
    isStopping = false;
    uploadQueue = Promise.resolve();
    currentMimeType = getSupportedMimeType();

    statusEl.textContent = '状态：请求麦克风权限中';
    log('正在请求麦克风权限，请在浏览器弹窗中点允许');

    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video: false
    });

    statusEl.textContent = '状态：录音中（实时字幕）';
    log(`麦克风权限已获取，开始本地语音识别${currentMimeType ? `，录音格式：${currentMimeType}` : ''}`);
    stopBtn.disabled = false;

    await chrome.runtime.sendMessage({
      type: 'OFFSCREEN_STATUS',
      status: 'recording_started',
      session: activeSession
    });

    beginSegmentRecording();
  } catch (err) {
    console.error('[recorder] startRecording error:', err);
    statusEl.textContent = `状态：错误 - ${err.message || err}`;
    log(`启动失败：${err.message || err}`);
    startBtn.disabled = false;
    stopBtn.disabled = true;

    await chrome.runtime.sendMessage({
      type: 'RECORDING_ERROR',
      error: err?.message || String(err)
    });
  }
}

async function stopRecording() {
  try {
    isStopping = true;
    clearSegmentTimer();

    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    }

    await uploadQueue.catch(() => {});

    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }

    await chrome.runtime.sendMessage({
      type: 'STOP_TRANSLATION'
    });

    await chrome.runtime.sendMessage({
      type: 'OFFSCREEN_STATUS',
      status: 'recording_stopped'
    });

    stream = null;
    mediaRecorder = null;
    activeSession = null;
    chunkIndex = 0;
    currentSettings = null;
    currentMimeType = '';

    statusEl.textContent = '状态：已停止';
    log('录音已停止');
    startBtn.disabled = false;
    stopBtn.disabled = true;
  } catch (err) {
    console.error('[recorder] stopRecording error:', err);
    statusEl.textContent = `状态：停止失败 - ${err.message || err}`;
    log(`停止失败：${err.message || err}`);
  }
}

startBtn.addEventListener('click', startRecording);
stopBtn.addEventListener('click', stopRecording);

stopBtn.disabled = true;
