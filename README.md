# Margin 页边

一个专注英文阅读的桌面应用（Windows / Electron）。导入文章、边读边高亮、选中即译、把值得留下的词句收进收藏夹。

默认是白底黑字的单栏阅读：一句英文，下面跟一行中文译文；窗口拉宽后自动变成两栏，像翻杂志一样按栏翻页。

![界面预览](shots/34-bilingual-reader.png)

## 四项核心功能

| 需求 | 实现 |
| --- | --- |
| 1. 导入文章 | 支持 `.txt` / `.md` / `.html` / `.pdf`，可多选文件、拖拽进窗口、粘贴文本；自动识别 UTF-8 / GBK 编码，Markdown 与 HTML 会转成干净的段落；PDF 在主进程提取文字并重排段落（分栏识别、去页眉页脚、断词还原） |
| 2. 高亮等基本操作 | 划选文字浮出工具条：四种颜色高亮、下划式荧光笔效果、复制、朗读、加笔记；点击已有高亮可换色、写批注、删除 |
| 3. 单词短语即时翻译 | 双击单词弹出词卡；划选整句翻译；侧栏给出音标、词性、多条释义、词形变化、双语例句；可选 AI 精解（结合上下文讲解） |
| 4. 收藏夹 | 单词 / 短语 / 句子都能收藏，附释义、音标、例句上下文与来源文章；支持搜索、筛选、排序，导出 CSV / Markdown |

## 额外细节

- **一句一译**：每句英文下面一行中文，中文用小一号灰字加一道细竖线，不会和英文挤在一起；PDF 里本来就有的译文直接复用，没有的按需逐句翻译
- **两栏翻页**：窗口够宽时自动切成两栏，滚轮一次翻一栏，读完左栏接着读右栏；窗口变窄自动回到单栏
- **三种主题**：白纸（默认，纯白底黑字）、纸色、墨色
- **四种高亮色**（赭黄 / 鼠尾草绿 / 天青 / 胭脂），新标记有「笔刷扫过」动画
- **笔记**：高亮旁直接写批注，所有笔记在「笔记」页按文章归档，点击可跳回原文位置
- **朗读**：系统内置英文语音（离线），可调语速
- **阅读体验**：字号 / 行距 / 栏宽即时调节，顶部阅读进度线，段落序号；「只看英文」开关随时关掉译文
- **悬停取词**（可选）：鼠标停留 0.4 秒自动出释义，适合快速扫读
- **本地优先**：文章、高亮、收藏、设置全部存在本机 JSON 文件里，不上传
- **PDF 导入**：只取文字，按阅读顺序还原成段落；单栏 / 双栏自动判断，跳过页眉、页脚与页码，行尾断词会自动接回；双语 PDF 里的中文段落会被识别成译文，不会混进正文；扫描件（没有文字层）会提示先用 OCR 转换
- **翻译缓存**：查过的词会缓存到本地，重复查词瞬间返回，断网也能看已查过的内容
- **快捷键**：`Ctrl+O` 导入，`Esc` 关闭弹层

## 运行

需要 Node.js 18+ 与 pnpm。

```bash
pnpm install
pnpm start          # 构建前端并启动桌面应用
```

开发模式（Vite 热更新 + Electron）：

```bash
pnpm dev:vite       # 终端 1
pnpm dev:electron   # 终端 2（Windows；其它平台用 MARGIN_DEV=1 electron .）
```

## 打包成 exe

```bash
pnpm run pack           # 免安装目录：release/win-unpacked/Margin.exe
pnpm run dist           # NSIS 安装包：release/Margin Setup 1.2.1.exe
pnpm run dist:portable  # 单文件免安装：release/Margin 1.2.1.exe
```

> `pnpm run pack` 生成的是可直接双击运行的免安装版本；`pnpm run dist` 会在打好图标与版本信息后生成安装包；`pnpm run dist:portable` 打包成一个约 74 MB 的自解压 exe，双击即用、不写注册表。
> 安装包未做代码签名，Windows SmartScreen 可能提示「未知发布者」，选择「仍要运行」即可。

## 更新到新版本

数据都在 `%APPDATA%\Margin`，与程序放在哪里无关，所以三种方式可以随便切换，收藏、高亮、阅读进度都不会丢：

- **安装版**：直接双击新版安装包覆盖安装，不需要先卸载；程序文件被替换，桌面快捷方式继续有效。
- **单文件免安装**：把新的 `Margin <版本>.exe` 替换掉旧文件（或改名成固定的 `Margin.exe` 让快捷方式一直指向它）。每次启动会先解压到临时目录，约多等两三秒。
- **绿色目录版**：把 `release/win-unpacked` 整个文件夹放到固定位置（例如 `D:\Margin`），更新时用新的一份覆盖里面的文件。启动最快，但文件较多。

## 数据位置

- Windows：`%APPDATA%\Margin\data`
  - `articles\<id>.json` — 文章正文与全部高亮、笔记
  - `favorites.json` — 收藏夹
  - `settings.json` — 阅读偏好与 AI 配置
  - `cache\translate.json` — 翻译缓存

设置页底部会显示实际路径。复制这些文件即可备份或迁移。

## 翻译与 AI

查词顺序：**有道词典**（音标、多词性释义、词形、双语例句）→ 短语优先用有道的短语释义 → 都失败时退到 **Bing 翻译**。

句子（「一句一译」的译文行）顺序：**Bing 翻译**（免费、无需 Key、国内可直连）→ **Google 翻译 / MyMemory 并行竞速**，先到先得（Google 不可达时自动落到 MyMemory，不会卡住等待）。

- 全部是免费渠道，不需要注册任何 API Key。Bing 与 MyMemory 都是公开接口，可能限流或改版，失败时界面会给出「重试」。
- 需要联网才能查询新词与新句；已查过的词句会走本地缓存（`cache/translate.json`），断网也能看已译过的内容。
- **AI 精解**是可选功能：在「设置 → AI 精解」填入任意 OpenAI 兼容接口（DeepSeek、Moonshot、OpenAI 等）的 Base URL、模型名与 API Key，即可让模型结合上下文讲词义与语感。Key 只保存在本机 `settings.json`。

## 技术栈

Electron 33 · React 18 · TypeScript · Vite 6 · 自建 CSS 设计系统（无 UI 框架）· 本地 JSON 存储 · pdfjs-dist（PDF 文字层解析）

翻译与 PDF 解析都在主进程完成（无跨域限制、可直接读磁盘），渲染进程通过 `contextBridge` 暴露的窄接口与主进程通信（`contextIsolation: true`、`nodeIntegration: false`）。

PDF 处理流程：`getTextContent()` 取字形 → 按基线聚成行（同行但水平跳距过大视为另一栏）→ 检测双栏并逐栏读取 → 去掉重复页眉页脚与页码 → 依据行距、首行缩进、字号变化、句末标点重排段落 → 接回行尾断词。

## 界面

| 一句一译（正文） | 两栏（窗口拉宽） |
| --- | --- |
| ![一句一译](shots/34-bilingual-reader.png) | ![两栏](shots/36-two-column.png) |

| 排版面板 | 词卡与翻译侧栏 |
| --- | --- |
| ![排版](shots/35-bilingual-prefs.png) | ![词卡与侧栏](shots/06-inspector.png) |

| 收藏夹 | 书架 |
| --- | --- |
| ![收藏夹](shots/12-favorites.png) | ![书架](shots/01-library.png) |

| PDF 导入后的阅读界面 | 书架上的 PDF 卡片 |
| --- | --- |
| ![PDF 阅读](shots/19-pdf-reader.png) | ![PDF 书架](shots/24-pdf-library-final.png) |

夜间模式：

![夜间书架](shots/15-night-library.png)

## 目录

```
electron/        主进程：窗口、存储、翻译、文件导入、导出、PDF 文字层解析
src/             React 渲染进程
  components/    书架 / 阅读器 / 侧栏 / 收藏 / 笔记 / 设置 / 导入
  lib/           选择与高亮算法、文本解析、翻译客户端、朗读
  assets/fonts/  本地打包字体（Fraunces / Newsreader / IBM Plex）
scripts/         字体下载、图标生成、测试 PDF 生成、端到端与视觉自检
test-pdfs/       导入测试用的 PDF（单栏 / 双栏 / 扫描件 / Chromium 打印件）
shots/           界面截图
```

## 已知限制

- 文本格式支持 txt / md / html / pdf；EPUB、DOCX 需要先转换。
- **扫描版 PDF**（整页都是图片、没有文字层）无法提取文字，会提示先用 OCR 处理；PDF 只导入文字，插图、表格排版与原始分页不会保留。
- 安装包未做代码签名，Windows SmartScreen 可能提示「未知发布者」。
- 翻译依赖第三方公开接口，接口变动或网络受限时可能失败，界面会给出「重试」；句子译文优先用 Bing（国内可直连），不可达时退回 Google / MyMemory，偏直译，可配合 AI 精解理解语境。
- 免费接口都有额度或频控：MyMemory 按 IP 每天限额，Bing 会偶发限流（HTTP 429）。触发时部分句子会显示「没译出来 · 重试」，稍等或换网络即可；PDF 自带的译文走本地，不受影响。
