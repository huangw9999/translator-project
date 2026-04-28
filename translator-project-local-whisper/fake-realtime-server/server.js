const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

const PORT = Number(process.env.PORT || 3000);
const CHUNK_MS = Number(process.env.CHUNK_MS || 3000);
const FFMPEG_PATH = process.env.FFMPEG_PATH || 'ffmpeg';
const WHISPER_CPP_EXE = process.env.WHISPER_CPP_EXE || '';
const WHISPER_MODEL_PATH = process.env.WHISPER_MODEL_PATH || '';
const TMP_DIR = path.join(os.tmpdir(), 'realtime-translator-local-whisper');

app.use(cors());
app.use(express.json());

function localeBase(locale) {
  return String(locale || '').trim().toLowerCase().split('-')[0];
}

function guessWhisperExecutable() {
  if (WHISPER_CPP_EXE) {
    return WHISPER_CPP_EXE;
  }

  const candidates = [
    path.join(process.cwd(), 'whisper.cpp', 'build', 'bin', process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'),
    path.join(process.cwd(), 'whisper.cpp', 'build', 'bin', process.platform === 'win32' ? 'main.exe' : 'main'),
    process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli',
    process.platform === 'win32' ? 'main.exe' : 'main'
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate.includes(path.sep)) {
      if (fs.existsSync(candidate)) return candidate;
    } else {
      return candidate;
    }
  }

  return candidates[candidates.length - 1];
}

function guessModelPath() {
  if (WHISPER_MODEL_PATH) {
    return WHISPER_MODEL_PATH;
  }

  const candidates = [
    path.join(process.cwd(), 'whisper.cpp', 'models', 'ggml-base.bin'),
    path.join(process.cwd(), 'whisper.cpp', 'models', 'ggml-small.bin'),
    path.join(process.cwd(), 'models', 'ggml-base.bin'),
    path.join(process.cwd(), 'models', 'ggml-small.bin')
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  return '';
}

async function ensureTempDir() {
  await fsp.mkdir(TMP_DIR, { recursive: true });
}

async function convertToWav(inputPath, outputPath) {
  await execFileAsync(FFMPEG_PATH, [
    '-y',
    '-i', inputPath,
    '-vn',
    '-ar', '16000',
    '-ac', '1',
    '-c:a', 'pcm_s16le',
    outputPath
  ], {
    windowsHide: true,
    maxBuffer: 20 * 1024 * 1024
  });
}

async function runWhisper(wavPath, sourceLang) {
  const exePath = guessWhisperExecutable();
  const modelPath = guessModelPath();

  if (!modelPath) {
    throw new Error('未找到 Whisper 模型文件。请设置 WHISPER_MODEL_PATH，或把 ggml-base.bin 放到 fake-realtime-server/whisper.cpp/models/ 下。');
  }

  const outputBase = path.join(TMP_DIR, `whisper_${Date.now()}_${randomUUID().slice(0, 8)}`);
  const args = [
    '-m', modelPath,
    '-f', wavPath,
    '-otxt',
    '-of', outputBase,
    '-nt'
  ];

  const lang = localeBase(sourceLang);
  if (lang && lang !== 'auto') {
    args.push('-l', lang);
  }

  let stdout = '';
  let stderr = '';
  try {
    const result = await execFileAsync(exePath, args, {
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true
    });
    stdout = result.stdout || '';
    stderr = result.stderr || '';
  } catch (error) {
    const detail = [error.stdout, error.stderr, error.message].filter(Boolean).join('\n');
    throw new Error(`调用 whisper.cpp 失败。请确认 whisper-cli 和模型路径配置正确。\n${detail}`);
  }

  const txtPath = `${outputBase}.txt`;
  let text = '';
  if (fs.existsSync(txtPath)) {
    text = (await fsp.readFile(txtPath, 'utf8')).trim();
    await fsp.unlink(txtPath).catch(() => {});
  }

  if (!text) {
    text = String(stdout || stderr || '').trim();
  }

  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\[[^\]]+\]\s*/, '').trim())
    .filter(Boolean)
    .join(' ')
    .trim();
}

app.get('/health', async (req, res) => {
  res.json({
    ok: true,
    service: 'local-whisper-server',
    mode: 'transcribe_only',
    port: PORT,
    ffmpegPath: FFMPEG_PATH,
    whisperExecutable: guessWhisperExecutable(),
    whisperModelPath: guessModelPath() || null,
    chunkMs: CHUNK_MS
  });
});

app.post('/asr', upload.single('audio'), async (req, res) => {
  await ensureTempDir();

  const sessionId = String(req.body.sessionId || randomUUID());
  const fromLang = String(req.body.fromLang || 'ja-JP');
  const chunkIndex = Number(req.body.chunkIndex || 0);
  const chunkMs = Number(req.body.chunkMs || CHUNK_MS);

  if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
    return res.status(400).json({ ok: false, error: '没有收到音频数据。' });
  }

  const baseName = `${sessionId}_${chunkIndex}_${Date.now()}`;
  const inputPath = path.join(TMP_DIR, `${baseName}.webm`);
  const wavPath = path.join(TMP_DIR, `${baseName}.wav`);

  try {
    await fsp.writeFile(inputPath, req.file.buffer);
    await convertToWav(inputPath, wavPath);

    const text = await runWhisper(wavPath, fromLang);

    return res.json({
      ok: true,
      sessionId,
      segmentId: `seg-${chunkIndex}-${randomUUID().slice(0, 8)}`,
      startMs: chunkIndex * chunkMs,
      endMs: (chunkIndex + 1) * chunkMs,
      text,
      translation: '',
      isFinal: true,
      mode: 'transcribe_only'
    });
  } catch (error) {
    console.error('[LOCAL_ASR_ERROR]', error);
    return res.status(500).json({
      ok: false,
      error: error.message || '本地 Whisper 转写失败。'
    });
  } finally {
    await Promise.all([
      fsp.unlink(inputPath).catch(() => {}),
      fsp.unlink(wavPath).catch(() => {})
    ]);
  }
});

app.listen(PORT, async () => {
  await ensureTempDir();
  console.log('Local Whisper server running at:');
  console.log(`http://127.0.0.1:${PORT}`);
  console.log(`Health: http://127.0.0.1:${PORT}/health`);
  console.log(`mode: transcribe_only`);
  console.log(`ffmpeg: ${FFMPEG_PATH}`);
  console.log(`whisper executable: ${guessWhisperExecutable()}`);
  console.log(`whisper model: ${guessModelPath() || '(not found yet)'}`);
});
