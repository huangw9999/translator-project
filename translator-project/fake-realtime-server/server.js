const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = process.env.PORT || 8787;
const CHUNK_MS = 1000;
const connections = new Map();

const SAMPLE_SENTENCES = [
  {
    ja: 'こんにちは、これはテスト音声です。',
    zh: '你好，这是测试语音。',
    en: 'Hello, this is a test audio.'
  },
  {
    ja: '今日は会議を始めます。',
    zh: '今天开始开会。',
    en: 'We will start the meeting today.'
  },
  {
    ja: '少々お待ちください。',
    zh: '请稍等一下。',
    en: 'Please wait a moment.'
  },
  {
    ja: 'この機能は現在開発中です。',
    zh: '这个功能目前正在开发中。',
    en: 'This feature is currently under development.'
  },
  {
    ja: '次の項目について説明します。',
    zh: '接下来说明下一个项目。',
    en: 'Next, I will explain the following item.'
  }
];

function pickTextByLang(item, lang) {
  if (!lang) return item.ja;
  if (lang.startsWith('ja')) return item.ja;
  if (lang.startsWith('zh')) return item.zh;
  if (lang.startsWith('en')) return item.en;
  return item.ja;
}

function buildFakeResult(fromLang, toLang, chunkIndex) {
  const item = SAMPLE_SENTENCES[chunkIndex % SAMPLE_SENTENCES.length];
  const fullText = pickTextByLang(item, fromLang);
  const fullTranslation = fromLang === toLang ? fullText : pickTextByLang(item, toLang);

  const partialText = fullText.slice(0, Math.max(4, Math.floor(fullText.length * 0.6)));
  const partialTranslation = fullTranslation.slice(0, Math.max(4, Math.floor(fullTranslation.length * 0.6)));

  return {
    partialText,
    partialTranslation,
    fullText,
    fullTranslation
  };
}

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function getState(ws) {
  return connections.get(ws);
}

function handleSessionStart(ws, msg) {
  const state = getState(ws);
  state.sessionId = msg.sessionId || randomUUID();
  state.startedAt = msg.startedAt || new Date().toISOString();
  state.fromLang = msg.fromLang || 'ja-JP';
  state.toLang = msg.toLang || 'zh-CN';
  state.source = msg.source || 'microphone';
  state.chunkIndex = 0;
  state.lastMeta = null;
  state.finalCount = 0;

  console.log(
    `[SESSION_START] sessionId=${state.sessionId} from=${state.fromLang} to=${state.toLang} source=${state.source}`
  );

  sendJson(ws, {
    type: 'server_ack',
    message: 'session started',
    sessionId: state.sessionId
  });
}

function handleChunkMeta(ws, msg) {
  const state = getState(ws);
  state.lastMeta = msg;

  console.log(
    `[AUDIO_CHUNK_META] sessionId=${state.sessionId || '-'} chunkIndex=${msg.chunkIndex} mimeType=${msg.mimeType}`
  );
}

function handleSessionEnd(ws, msg) {
  const state = getState(ws);

  console.log(
    `[SESSION_END] sessionId=${state.sessionId || '-'} finalCount=${state.finalCount}`
  );

  sendJson(ws, {
    type: 'server_summary',
    sessionId: state.sessionId,
    endedAt: msg.endedAt || new Date().toISOString(),
    finalCount: state.finalCount
  });
}

function handleBinaryAudio(ws, binaryData) {
  const state = getState(ws);

  if (!state || !state.sessionId) {
    sendJson(ws, {
      type: 'error',
      message: 'No active session. Please send SESSION_START first.'
    });
    return;
  }

  const chunkIndex =
    typeof state.lastMeta?.chunkIndex === 'number'
      ? state.lastMeta.chunkIndex
      : state.chunkIndex;

  const segmentId = `seg-${chunkIndex}-${randomUUID().slice(0, 8)}`;
  const startMs = chunkIndex * CHUNK_MS;
  const fake = buildFakeResult(state.fromLang, state.toLang, chunkIndex);

  console.log(
    `[BINARY_AUDIO] sessionId=${state.sessionId} chunkIndex=${chunkIndex} size=${binaryData.length}`
  );

  sendJson(ws, {
    type: 'partial',
    sessionId: state.sessionId,
    segmentId,
    startMs,
    endMs: startMs + 700,
    text: fake.partialText,
    translation: fake.partialTranslation,
    isFinal: false
  });

  setTimeout(() => {
    if (ws.readyState !== WebSocket.OPEN) return;

    sendJson(ws, {
      type: 'final',
      sessionId: state.sessionId,
      segmentId,
      startMs,
      endMs: startMs + CHUNK_MS,
      text: fake.fullText,
      translation: fake.fullTranslation,
      isFinal: true
    });

    state.finalCount += 1;
  }, 300);

  state.chunkIndex = Math.max(state.chunkIndex, chunkIndex + 1);
  state.lastMeta = null;
}

function handleTextMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (err) {
    sendJson(ws, {
      type: 'error',
      message: 'Invalid JSON message.'
    });
    return;
  }

  switch (msg.type) {
    case 'SESSION_START':
      handleSessionStart(ws, msg);
      break;
    case 'AUDIO_CHUNK_META':
      handleChunkMeta(ws, msg);
      break;
    case 'SESSION_END':
      handleSessionEnd(ws, msg);
      break;
    default:
      sendJson(ws, {
        type: 'warning',
        message: `Unknown message type: ${msg.type || '(empty)'}`
      });
      break;
  }
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'fake-realtime-server',
        now: new Date().toISOString()
      })
    );
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('fake realtime websocket server is running');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  const connectionId = randomUUID();

  connections.set(ws, {
    connectionId,
    sessionId: null,
    startedAt: null,
    fromLang: 'ja-JP',
    toLang: 'zh-CN',
    source: 'microphone',
    chunkIndex: 0,
    lastMeta: null,
    finalCount: 0
  });

  console.log(`[CONNECTED] connectionId=${connectionId} ip=${req.socket.remoteAddress}`);

  sendJson(ws, {
    type: 'server_ready',
    message: 'fake websocket server connected'
  });

  ws.on('message', (data, isBinary) => {
    try {
      if (isBinary) {
        handleBinaryAudio(ws, data);
      } else {
        handleTextMessage(ws, data.toString('utf8'));
      }
    } catch (err) {
      console.error('[MESSAGE_ERROR]', err);
      sendJson(ws, {
        type: 'error',
        message: err.message || 'Unknown server error'
      });
    }
  });

  ws.on('close', () => {
    const state = getState(ws);
    console.log(
      `[CLOSED] connectionId=${state?.connectionId || '-'} sessionId=${state?.sessionId || '-'}`
    );
    connections.delete(ws);
  });

  ws.on('error', (err) => {
    console.error('[WS_ERROR]', err);
  });
});

server.listen(PORT, () => {
  console.log(`HTTP  : http://127.0.0.1:${PORT}`);
  console.log(`Health: http://127.0.0.1:${PORT}/health`);
  console.log(`WS    : ws://127.0.0.1:${PORT}`);
});
