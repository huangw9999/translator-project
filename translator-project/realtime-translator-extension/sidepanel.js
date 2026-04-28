const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
const exportTxtBtn = document.getElementById("exportTxtBtn");
const clearBtn = document.getElementById("clearBtn");

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatMs(ms) {
  if (ms == null) return "";
  const totalSeconds = Math.floor(ms / 1000);
  const h = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
  const m = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const s = String(totalSeconds % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function renderSegment(segment) {
  let card = document.getElementById(`seg-${segment.segmentId}`);

  if (!card) {
    card = document.createElement("div");
    card.id = `seg-${segment.segmentId}`;
    card.className = "segment";
    listEl.prepend(card);
  }

  card.className = `segment ${segment.isFinal ? "" : "partial"}`;
  card.innerHTML = `
    <div class="time">${formatMs(segment.startMs)} - ${formatMs(segment.endMs)}</div>
    <div class="src"><b>原文：</b>${escapeHtml(segment.text)}</div>
    <div class="dst"><b>译文：</b>${escapeHtml(segment.translation)}</div>
    <div style="font-size:12px;color:#999;margin-top:6px;">
      ${segment.isFinal ? "最终结果" : "识别中"}
    </div>
  `;
}

chrome.runtime.onMessage.addListener((message) => {
  (async () => {
    if (message.type === "OFFSCREEN_STATUS") {
      if (message.status === "recording_started") {
        statusEl.textContent = "状态：录音中";
        if (message.session) {
          await putSession(message.session);
        }
      }

      if (message.status === "recording_stopped") {
        statusEl.textContent = "状态：已停止";
      }
    }

    if (message.type === "RECORDING_ERROR") {
      statusEl.textContent = `状态：错误 - ${message.error}`;
    }

    if (message.type === "TRANSCRIPT_UPDATE" || message.type === "TRANSCRIPT_FINAL") {
      const data = message.payload;

      const segment = {
        id: `${data.sessionId}_${data.segmentId}`,
        sessionId: data.sessionId,
        segmentId: data.segmentId,
        startMs: data.startMs,
        endMs: data.endMs,
        text: data.text,
        translation: data.translation,
        isFinal: !!data.isFinal
      };

      renderSegment(segment);
      await putSegment(segment);
    }
  })().catch(console.error);

  return false;
});

exportTxtBtn.addEventListener("click", async () => {
  const segments = await getAllSegments();
  const ordered = [...segments].sort((a, b) => {
    if (a.startMs !== b.startMs) return a.startMs - b.startMs;
    return a.segmentId.localeCompare(b.segmentId);
  });

  const content = ordered.map((x, idx) => {
    return [
      `${idx + 1}. ${formatMs(x.startMs)} - ${formatMs(x.endMs)}`,
      `原文：${x.text ?? ""}`,
      `译文：${x.translation ?? ""}`,
      ""
    ].join("\n");
  }).join("\n");

  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = `translation_record_${Date.now()}.txt`;
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

clearBtn.addEventListener("click", async () => {
  await clearAllSegments();
  listEl.innerHTML = "";
});