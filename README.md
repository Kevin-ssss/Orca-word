# Orca Word

[English](README.en.md) | 简体中文

[![CI](https://github.com/Kevin-ssss/Orca-word/actions/workflows/ci.yml/badge.svg)](https://github.com/Kevin-ssss/Orca-word/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

在 Orca 原生编辑器标签页里打开、编辑和保存 Word 文档。`.docx`、`.docm`、`.dotx` 由浏览器端 DOCX 引擎处理；`.doc` 和 PDF 导出由本机 LibreOffice 兼容转换。文件读写由 Orca 自己的 document session 完成，不启动本地 HTTP 服务。

**版本：2.1.0。Windows 为稳定平台；macOS/Linux 为实验性平台。**

## 下载与安装

### 安装发布包

1. 从 [Releases](https://github.com/Kevin-ssss/Orca-word/releases) 下载 `orca-word-2.1.0.zip`。
2. 解压到一个普通目录，确认该目录直接包含 `orca-plugin.json`。
3. Orca → **Settings → Plugins**，打开 **Plugin system**。
4. **Install plugin → 本地文件夹**，选择解压后的目录。
5. 首次加载会显示能力授权；同意后即可从文件树打开 Word 文档。

运行要求：

- Orca ≥ 1.4.248
- 打开 `.doc` 或导出 PDF 需要本机安装 LibreOffice。Windows 自动检测 `Program Files`，macOS 检测 `/Applications/LibreOffice.app`，Linux 检测 `/usr/bin/soffice` 等常见路径，也可以在插件设置中填写完整路径。
- 系统字体精确排版目前只实现了 Windows 字体发现。macOS/Linux 会使用文档内嵌字体和引擎估算分页，属于实验性支持。

### 从源码安装

```bash
pnpm install
orca plugin types .   # 生成 .orca/types，供 TypeScript 使用
pnpm build            # 构建 web/
pnpm run pack         # 生成 dist-plugin/
```

然后按上面的步骤选择 `dist-plugin/`。开发时也可以用 `orca plugin dev load .` 加载仓库目录；重新执行 `pnpm build` 后 Orca 会热重载。

不要在安装时选择仓库根目录：`node_modules` 会超过 Orca 的 50 MB 安装上限，符号链接也会被拒绝。`dist-plugin/` 是专门导出的干净目录。

## 功能

- 打开、编辑、保存 `.docx`、`.docm`、`.dotx`
- 新建空白 Word 文档
- Word 风格的功能区、字体/字号/段落/表格/图片控件
- 浅色、深色和跟随 Orca 主题；文档纸张保持原色，也可以选择暖色或暗色纸张
- 系统字体字节加载与 IndexedDB 缓存，Windows 下提供接近 Word 的分页和换行
- 自动保存到 Orca document session；`Ctrl+S` 由 Orca 主机写盘
- 外部文件变化检测、冲突提示和导出副本
- PDF 导出
- 通过 LibreOffice 打开和保存旧版 `.doc`
- 中文输入法候选窗口在 Orca 隔离 frame 中正常工作
- **审阅模式**：工具栏 **审阅** 进入 Folio 编辑器，支持修订开关、所有标记、评论、回复和右侧评论栏；保存后写回当前文档
- 评论和修订以标准 OOXML 保存，Agent 可以直接读取 `comments.xml`、`w:ins` 和 `w:del`
- 界面中文，项目文档中英双语

审阅模式使用独立加载的 Apache-2.0 编辑器 [Folio](https://github.com/stella/folio)。正常写作仍使用当前文档引擎和系统字体排版；两套编辑器之间只交换标准 DOCX 字节。

## 使用

| 操作 | 方式 |
|---|---|
| 打开文档 | 在 Orca 文件树里点击 `.docx`、`.docm`、`.dotx` 或 `.doc` |
| 新建文档 | 标签栏 **+** → **Word 文档**，或命令面板里的同名项 |
| 保存 | `Ctrl+S`（由 Orca 捕获并写盘） |
| 另存副本 | 冲突或错误提示中的 **导出副本** |
| 导出 PDF | 状态栏 **导出 PDF**，使用 Orca 原生保存对话框 |
| 查找 | `Ctrl+F`，编辑器自带的查找/导航面板 |
| 关闭 | Orca 标签页；有未保存修改时由 Orca 提示 |

`Ctrl+S` 由 Orca 主机捕获，frame 通过 `orca.on('editor.flush')` 在写盘前提交最新字节；工具栏不提供第二个保存入口，避免两套写盘状态。

### 旧版 `.doc`

打开 `.doc` 时，frame 把字节分块交给 worker，由 LibreOffice 转成 `.docx` 后挂载。保存时把编辑后的 `.docx` 转回 `.doc`，再交给 Orca 写盘。转换在系统临时目录完成，结束后清理。

- `.doc` 的第一次用户编辑会向 session 提交一次原始字节，让 Orca 建立未保存状态；保存时提交转换后的 `.doc` 字节。
- 转换时间由 LibreOffice 决定，典型文件 2–6 秒；大于 10 MB 的 `.doc` 建议先另存为 `.docx`。
- 未安装 LibreOffice 时，`.doc` 会显示明确错误；`.docx` 不受影响。

### PDF

状态栏 **导出 PDF** 会把当前文档交给 LibreOffice 转 PDF，再通过 Orca 的 `files.saveAs` 打开原生保存对话框。转换失败会显示在错误提示里，不改变原文件。

## 外观与设置

编辑器外壳跟随 Orca 注入的 `--orca-*` 变量和 `light`/`dark` 类；工具栏与弹层再映射到 Word 的语义色板：

- `orca.on('theme')` 在切换主题时原地更新，文档不重新加载。
- 浅色和深色各有一套控件状态：悬停、按下、选中、焦点。强调色使用 Word Fluent 蓝（浅色 `#0f6cbd`，深色 `#479ef5`）。
- 文档页面默认保持 Word 原色；需要暗色纸张时可在设置里切换。
- 工具栏使用编辑器自带的完整控件集，文档区使用真实字体字节排版；界面字体跟随 Orca。

Orca 的 **Appearance** 页面没有第三方外观扩展点，Word 专属设置位于 **Settings → Plugins → Orca Word**，状态栏 **视图** 弹层提供快捷入口：

| 设置 | 默认 | 说明 |
|---|---|---|
| 主题 | 跟随 Orca | 跟随 / 浅色 / 深色 |
| 纸张 | 文档原色 | 文档原色 / 暖色纸张 / 暗色纸张 |
| 工具栏密度 | 舒适 | 舒适 / 紧凑 |
| 显示菜单栏 | 否 | Format / Insert 菜单 |
| 显示标尺 | 否 | 水平标尺 |
| 默认缩放 | 120% | 窗口变窄时自动缩小 |
| 新建文档默认字体 | 等线 | 只影响新建的空白文档 |
| 系统字体字节 | 自动 | 自动 / 始终 / 从不 |
| 字体字节上限 | 48 MB | 单次文档的字体字节预算 |
| LibreOffice 路径 | 空 | 空则自动检测 |
| 启用 .doc 兼容转换 | 是 | 关闭后 `.doc` 显示提示 |

## 与官方 Word 预览插件共存

本插件需要独占 `.docx` 编辑器。打开文档时会检查 Orca 的插件列表；检测到 `stablyai.orca-docx` 或另一个声明 `.docx` 的编辑器时，编辑器顶部会显示提示。

请到 **Settings → Plugins** 禁用官方 Word 预览插件后再使用。两个插件同时启用会让同一个文件出现两套保存状态，而且 Orca 的视图切换可能出现两个 Word 选项。

## 平台支持

| 平台 | 状态 | 说明 |
|---|---|---|
| Windows 10/11 | 稳定 | 系统字体发现、LibreOffice、PDF 和 `.doc` 转换 |
| macOS | 实验性 | `.docx` 编辑、LibreOffice、PDF 和 `.doc` 转换；系统字体排版未实现 |
| Linux | 实验性 | `.docx` 编辑、LibreOffice、PDF 和 `.doc` 转换；系统字体排版未实现 |

## 工作原理

```mermaid
flowchart LR
  A[Orca 文件树] --> B[Word 自定义编辑器 frame]
  B --> C[orca.document.session]
  C --> D[Orca 写盘 / 外部变更检测]
  B --> E[工具栏 / 状态栏 / 主题变量]
  B -->|plugin.request 分块| F[插件 worker]
  F --> G[fonts.mjs<br/>系统字体]
  F --> H[convert.mjs<br/>LibreOffice]
```

- **编辑核心**：`@docx-editor.dev/core` + `@docx-editor.dev/react`，解析、排版、编辑、序列化都在 frame 内完成。
- **保存**：frame 在用户停止输入后序列化整包 DOCX，调用 `session.change`；Orca 在 `Ctrl+S` 时写盘。外部修改由 Orca 的 session 检测，冲突时提供导出副本或重新加载。
- **字体**：worker 读取系统字体，gzip 后按 512 KB 分块返回；frame 用 `createFontSource` 生成真实字体字节，缓存在 IndexedDB。只加载文档实际使用的字体族。
- **`.doc` / PDF**：worker 使用串行队列调用 LibreOffice，每次转换使用独立用户配置目录，超时和取消由 AbortSignal 控制。
- **安全检查**：保存前读取 ZIP 中央目录，比较关键部件（`word/document.xml`、`[Content_Types].xml`、`_rels/.rels`、`vbaProject.bin`）；关键部件丢失时阻止保存，并提示先导出副本。
- **IME**：Orca 的隔离 `<webview>` 不会在程序化聚焦时建立原生输入上下文；插件使用一个隐藏的原生 editable 完成一次焦点交接，再把焦点交回正文。

## 开发

```bash
pnpm install
orca plugin types .  # 更新 Orca SDK 类型；仓库已包含 types/ 快照
pnpm build           # Vite 构建 web/
pnpm typecheck       # TypeScript
pnpm smoke           # Windows + LibreOffice 下运行 worker 冒烟
orca plugin test .   # document session 测试
pnpm run pack        # 导出 dist-plugin/
pnpm run archive     # 生成 release/orca-word-2.1.0.zip
```

CI 在 Linux 上执行 TypeScript 检查、构建、打包和发布包检查。`types/` 是 Orca 插件 API 的类型快照，CI 不依赖 Orca 桌面端。

目录：

```text
orca-plugin.json    manifest v2：customEditors / newFiles / settings
main.mjs            worker：字体、转换、共存检测
lib/
  convert.mjs       LibreOffice 串行转换
  fonts.mjs         系统字体目录与 face 解析
  font-service.mjs  字体 gzip 与分块
  transfer.mjs      .doc/PDF 分块传输
  coexist.mjs       官方 Word 插件检测
  temp.mjs          临时目录与清理
src/
  App.tsx           编辑器界面、session、冲突与状态
  native/           session、字体、设置、主题、DOCX 工具
  ui/               状态栏、提示、加载、视图设置、IME 焦点桥
  theme.css         Orca 变量映射与外壳样式
types/              Orca 插件 API 类型快照
test/fixtures/      冒烟文档
```

## 已知限制

- `.doc` 依赖 LibreOffice，转换时间由它决定；复杂排版建议先另存为 `.docx`。
- 浏览器客户端没有 isolated frame，此插件会在 Source 中打开并提示需要 Orca 桌面端。
- macOS/Linux 的系统字体精确排版尚未实现；编辑和转换可用，分页可能与 Word 有差异。
- Orca 的隔离 frame 不会在 pointerdown 时自动聚焦 guest WebContents；插件使用隐藏原生 editable 建立 IME 上下文，再交回正文。若 Orca 后续修复 guest 焦点，可以移除这一层。
- 字体字节分块首次加载大 CJK 字体需要几秒；之后由 IndexedDB 缓存。
- 保存前检查只能阻止关键 OOXML 部件丢失；文本框、SmartArt、部分域代码等引擎未完整建模的内容可能被简化，保存前请用副本检查。
- 审阅模式使用 Folio 独立排版，字体和分页可能与正常编辑器略有差异；适合批注和修订，完成后回到正常编辑器。
- 本机没有安装 LibreOffice 时，`.doc` 和 PDF 不可用；`.docx` 编辑不受影响。

## 许可证

本项目使用 [Apache License 2.0](LICENSE)。第三方组件和完整许可证文本见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 `licenses/` 目录。

安全问题请通过 GitHub Security Advisories 私下报告；开发与发布规范见 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [SECURITY.md](SECURITY.md)。
