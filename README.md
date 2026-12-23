<p align="center"><img src="apps/desktop/图标.png" width="92" alt="漩涡"></p>

<h1 align="center">漩涡情感分析</h1>

<p align="center">Windows x64 · 0.1.65 文本导入版 · 自选 AI 模型</p>

<p align="center"><a href="https://github.com/chaoa23/xuanwo/releases">下载便携版</a> · <a href="examples/sample.txt">示例聊天</a> · <a href="LICENSE">非商业许可</a></p>

漩涡把一段双人对话整理成互动统计、时间线和关系报告。你可以对照原话复盘，也可以选中几条消息，请漩涡军师拟写回复。建议由你决定是否采用，应用不会替你发送消息。

**禁止商用，禁止用于非法用途。** 只处理你有权使用的聊天记录。请勿未经授权收集、分析或公开他人的私人信息。

## 开始使用

1. 从 [Releases](https://github.com/chaoa23/xuanwo/releases) 下载文件名以 `text-win-x64.zip` 结尾的便携包。完整解压，双击「漩涡情感分析.exe」。此包未签名。
2. 在「设置」填写兼容 Chat Completions 的 API 地址、模型和所需的 API Key。测试连接后保存。生成完整报告需要模型支持流式响应和结构化内容。
3. 点击「新建分析」，选择 UTF-8 编码的 TXT 文件。第一次可以用包里的「示例聊天.txt」试用。核对消息数、时间范围和服务地址，再点「开始分析」。
4. 在报告中点击「补入记录」，添加后续消息。漩涡聊聊和手动军师可结合已导入的内容回答问题。

## 文本格式

按时间从早到晚排列，用「我」和「对方」标明发言人。建议写完整日期，只有时间时按导入当天处理。

```text
[2025-10-12 10:00] 我: 周六下午去看展吗？
[2025-10-12 10:02] 对方: 好呀，三点前我在上课，四点可以吗？
[2025-10-12 10:04] 我: 可以，那就在美术馆门口见。
```

单次最多 500 条、12 万个字符，文件不超过 512 KiB。公开版仅支持文字，未集成微信账号扫描、数据库读取、语音转写或实时监听。

## 数据与隐私

- 文本解析和统计在本机完成。调用 AI 时，相关原文、补充信息或分析摘要会发送到你配置的模型服务，可能产生费用。请先删去姓名、联系方式等敏感信息。
- 主进程使用 Electron safeStorage 保护模型凭据和本地资料文件。界面还会在本机保存会话列表及展示数据。共享电脑上请保护好自己的 Windows 账户。
- 如果开启军师的联网查词功能，所选短词可能发送至必应或维基百科。AI 的推测可能有误，请结合原话判断。
- 反馈问题请使用虚构示例，勿提交密钥、真实对话、个人目录或完整运行日志。

## 从源码运行

建议使用 Windows x64 和 Node.js 24。首次安装和构建需要联网获取 npm 依赖及 Electron 运行时。

```powershell
git clone https://github.com/chaoa23/xuanwo.git
cd xuanwo/apps/desktop
npm ci
npm test
npm run test:electron
npm start
```

在同一目录运行 `npm run build:win` 可在仓库根目录的 `dist` 中生成便携版。测试使用虚构对话和模拟模型响应，无需真实密钥。

| 目录 | 内容 |
| --- | --- |
| [apps/desktop](apps/desktop) | Electron 入口和窗口通信 |
| [apps/desktop/scripts](apps/desktop/scripts) | 文本导入、统计、模型请求、报告更新及测试 |
| [apps/desktop/renderer](apps/desktop/renderer) | 桌面界面、图表、报告和对话 |
| [prompts](prompts) | 独立的中文提示词示例，桌面端运行时提示词见脚本目录 |

## 使用许可

原创部分使用 [PolyForm Noncommercial License 1.0.0](LICENSE)。未经另行授权不得商用。第三方依赖遵循各自的许可条款。

Required Notice: Copyright 2026 chaoa23
