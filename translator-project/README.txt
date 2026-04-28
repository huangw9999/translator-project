使用说明

目录说明
1. fake-realtime-server
   Node.js 假后端，负责接收音频块并返回模拟翻译结果。

2. realtime-translator-extension
   Chrome 插件，负责采集麦克风、连接本地 WebSocket、展示和保存翻译记录。

启动步骤
1. 先启动后端
   打开命令行，进入 fake-realtime-server 目录：
   npm install
   npm start

   启动后应看到：
   HTTP  : http://127.0.0.1:8787
   Health: http://127.0.0.1:8787/health
   WS    : ws://127.0.0.1:8787

2. 再加载 Chrome 插件
   - 打开 Chrome
   - 进入 chrome://extensions/
   - 打开右上角“开发者模式”
   - 点击“加载已解压的扩展程序”
   - 选择 realtime-translator-extension 文件夹

3. 点击插件图标
   - 选择源语言和目标语言
   - 点击“开始”
   - 第一次会请求麦克风权限
   - 打开侧边栏后即可看到模拟翻译结果

说明
- 插件中的 WebSocket 地址已经配置为 ws://127.0.0.1:8787
- 当前后端不会解析真实音频，只会返回模拟的 partial/final 结果
- 这套代码用于先验证：录音、消息通信、侧边栏展示、记录保存是否跑通
