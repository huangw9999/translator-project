本压缩包已改成：Chrome 插件前端 + 本机 localhost + whisper.cpp

目录：
- realtime-translator-extension/   Chrome 插件
- fake-realtime-server/           本机 Node 服务（已改成 localhost whisper server）

====================
一、先安装依赖
====================
1. 安装 Node.js
2. 安装 ffmpeg，并确保命令行可以直接运行 ffmpeg
3. 安装 whisper.cpp

推荐做法：
- 把 whisper.cpp 放到 fake-realtime-server/whisper.cpp/
- 下载模型到 fake-realtime-server/whisper.cpp/models/
- 至少准备一个模型文件，例如：ggml-base.bin

如果你的 whisper-cli 或模型不在默认位置，请在启动前设置环境变量：
- WHISPER_CPP_EXE
- WHISPER_MODEL_PATH
- FFMPEG_PATH（如果 ffmpeg 不在 PATH 里）

====================
二、启动本机服务
====================
进入 fake-realtime-server/ 目录：

npm install
npm start

成功后访问：
http://127.0.0.1:3000/health

返回里应包含：
- ok: true
- mode: transcribe_only

====================
三、加载 Chrome 插件
====================
1. 打开 chrome://extensions/
2. 开启开发者模式
3. 加载已解压的扩展程序
4. 选择 realtime-translator-extension/

====================
四、使用流程
====================
1. 先启动本机 localhost 服务
2. 点 Chrome 扩展图标
3. 点“开始”
4. side panel 会打开，同时会打开 recorder.html 标签页
5. 在 recorder.html 里点“开始录音”
6. 允许麦克风权限
7. 实时字幕会显示在 side panel 中

====================
五、这次修正了什么
====================
1. 当前是本地 whisper.cpp 真转写
2. 当前模式是“实时字幕”，只做语音识别，不做翻译
3. 录音端不再用 MediaRecorder 的 timeslice 分片直接上传
4. 现在改成“每 3 秒录一段，stop 后把整段 Blob 上传”，避免后续 chunk 不是完整 WebM 而导致 ffmpeg 报错
