# Orca Word

[English](README.en.md) | 简体中文

[![CI](https://github.com/Kevin-ssss/Orca-word/actions/workflows/ci.yml/badge.svg)](https://github.com/Kevin-ssss/Orca-word/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

在 Orca 原生编辑器标签页里打开、编辑、批注和保存 Word 文档。编辑器只有一个界面：Folio 同时负责正文、评论、修订和右侧批注栏。`.doc` 与 PDF 导出由本机 LibreOffice 兼容转换；文件读写由 Orca 自己的 document session 完成，不启动本地 HTTP 服务。

**版本：3.2.0。Windows 为稳定平台；macOS/Linux 为实验性平台。**

## 下载与安装

### 安装发布包

1. 从 [Releases](https://github.com/Kevin-ssss/Orca-word/releases) 下载 `orca-word-3.2.0.zip`。
2. 解压到一个普通目录，确认该目录直接包含 `orca-plugin.json`。
3. Orca → **Settings → Plugins**，打开 **Plugin system**。
4. **Install plugin → 本地文件夹**，选择解压后的目录。
5. 首次加载会显示能力授权；同意后即可从文件树打开 Word 文档。

运行要求：

- Orca ≥ 1.4.248
- 打开 `.doc` 或导出 PDF 需要本机安装 LibreOffice。Windows 会自动检测 `Program Files`，macOS 检测 `/Applications/LibreOffice.app`，Linux 检测 `/usr/bin/soffice` 等常见路径，也可以在插件设置中填写完整路径。
- 系统字体发现目前只实现了 Windows。macOS/Linux 使用本机可用的字体和 Folio 内置字体，属于实验性支持。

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
- 单一 Folio 编辑界面：字体、段落、表格、图片、查找、标尺和缩放都在同一处
- 工具栏内直接切换修订、所有标记/最终视图/原始视图
- 在设置中为加粗、斜体、下划线、查找、打印和对齐快捷键选择“文档优先”或“Orca 优先”
- 选中文本后直接添加评论、回复和解决讨论；右侧批注栏与正文同步
- 评论和修订保存为标准 OOXML：`comments.xml`、`commentsExtended.xml`、`w:ins`、`w:del`
- 修订作者由设置中的 **修订作者** 控制，默认 `Kevin-ssss`
- 浅色、深色和跟随 Orca 主题；文档纸张保持原色，也可以选择暖色或暗色纸张
- 工具栏上方始终显示字体行（字体、字号、大纲、语言和设置），所有窗口宽度使用同一套字体命令
- 状态栏提供页面、保存状态、字体状态、缩放步进和 PDF 导出
- 始终使用本机字体排版；worker 读取字体字节后以内存 `FontFace` 注册，不经过 blob: 网络源
- 自动保存到 Orca document session；`Ctrl+S` 由 Orca 主机写盘
- 外部文件变化检测、冲突提示和导出副本
- 通过 LibreOffice 打开和保存旧版 `.doc`
- 中文输入法候选窗口在 Orca 隔离 frame 中正常工作
- 界面中文，项目文档中英双语

## 使用

| 操作 | 方式 |
|---|---|
| 打开文档 | 在 Orca 文件树里点击 `.docx`、`.docm`、`.dotx` 或 `.doc` |
| 新建文档 | 标签栏 **+** → **Word 文档**，或命令面板里的同名项 |
| 保存 | `Ctrl+S`（由 Orca 捕获并写盘） |
| 添加评论 | 选中文字 → 浮动批注按钮；右侧批注栏可以直接回复和解决 |
| 修订 | 工具栏 **修订**；标记视图选择器控制显示方式 |
| 查找 | `Ctrl+F`，编辑器自带的查找/替换面板 |
| 导出 PDF | 状态栏 **导出 PDF**，使用 Orca 原生保存对话框 |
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

编辑器外壳跟随 Orca 注入的 `--orca-*` 变量和 `light`/`dark` 类；Folio 的 `--doc-*` 语义色再映射到 Word 的界面色板：

- `orca.on('theme')` 在切换主题时原地更新，文档不重新加载。
- 浅色和深色各有一套控件状态：悬停、按下、选中、焦点。强调色使用 Word Fluent 蓝（浅色 `#0f6cbd`，深色 `#479ef5`）。
- 文档页面默认保持 Word 原色；需要暗色纸张时可在设置里切换。
- 工具栏保留 Folio 的完整控件集；字体/字号固定在工具栏上方的一行，避免被折叠进溢出菜单。
- 页面白色纸张外是 Orca 画布；评论栏使用界面色，阅读区和文档纸张分离。

Orca 的 **Appearance** 页面没有第三方外观扩展点，Word 专属设置位于 **Settings → Plugins → Orca Word**，状态栏 **视图** 弹层提供快捷入口，其中 **快捷键优先级** 可以逐项选择 Ctrl/⌘+B、I、U、F、P、L、E、R 由文档还是 Orca 响应：

| 设置 | 默认 | 说明 |
|---|---|---|
| 主题 | 跟随 Orca | 跟随 / 浅色 / 深色 |
| 纸张 | 文档原色 | 文档原色 / 暖色纸张 / 暗色纸张 |
| 工具栏密度 | 舒适 | 舒适 / 紧凑 |
| 初始缩放 | 100% | 打开时的比例；也可用状态栏 − / + 调整 |
| 新建文档默认字体 | 等线 | 只影响新建的空白文档 |
| 字体字节上限 | 48 MB | 单次加载本机字体字节的预算 |
| LibreOffice 路径 | 空 | 空则自动检测 |
| 启用 .doc 兼容转换 | 是 | 关闭后 `.doc` 显示提示 |
| 快捷键优先级 | 文档 | 逐项选择 Word 编辑快捷键优先，或交回 Orca 全局快捷键 |

## 与官方 Word 预览插件共存

本插件需要独占 `.docx` 编辑器。打开文档时会检查 Orca 的插件列表；检测到 `stablyai.orca-docx` 或另一个声明 `.docx` 的编辑器时，编辑器顶部会显示提示。

请到 **Settings → Plugins** 禁用官方 Word 预览插件后再使用。两个插件同时启用会让同一个文件出现两套保存状态，而且 Orca 的视图切换可能出现两个 Word 选项。

## 平台支持

| 平台 | 状态 | 说明 |
|---|---|---|
| Windows 10/11 | 稳定 | 系统字体发现、LibreOffice、PDF 和 `.doc` 转换 |
| macOS | 实验性 | `.docx` 编辑、LibreOffice、PDF 和 `.doc` 转换；系统字体发现未实现 |
| Linux | 实验性 | `.docx` 编辑、LibreOffice、PDF 和 `.doc` 转换；系统字体发现未实现 |

## 工作原理

```mermaid
flowchart LR
  A[Orca 文件树] --> B[Word 自定义编辑器 frame]
  B --> C[orca.document.session]
  C --> D[Orca 写盘 / 外部变更检测]
  B --> E[Folio 编辑、评论、修订]
  B -->|plugin.request 分块| F[插件 worker]
  F --> G[fonts.mjs<br/>系统字体]
  F --> H[convert.mjs<br/>LibreOffice]
```

- **编辑核心**：`@stll/folio-react` + `@stll/folio-core`。解析、排版、编辑、评论、修订和序列化都在 frame 内完成；只有一个编辑面。
- **保存**：frame 在用户停止输入后序列化整包 DOCX，调用 `session.change`；Orca 在 `Ctrl+S` 时写盘。外部修改由 Orca 的 session 检测，冲突时提供导出副本或重新加载。
- **字体**：始终使用本机字体。worker 读取系统字体，gzip 后按 512 KB 分块返回，frame 用字体字节构造内存 `FontFace`，注册到 `document.fonts`，缓存在 IndexedDB。Orca 的插件 frame 禁止 `blob:` 字体源，因此不生成对象 URL。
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
pnpm run archive     # 生成 release/orca-word-3.2.0.zip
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
  App.tsx           单一 Folio 界面、session、冲突与状态
  native/           session、字体、设置、主题、DOCX 工具
  ui/               状态栏、提示、加载、视图设置、IME 焦点桥
  theme.css         Orca 变量映射、Folio 语义色与外壳样式
types/              Orca 插件 API 类型快照
test/fixtures/      冒烟文档
```

## 已知限制

- `.doc` 依赖 LibreOffice，转换时间由它决定；复杂排版建议先另存为 `.docx`。
- `.docm` 的宏只有在保存包仍保留 `vbaProject.bin` 时才会保留；缺失时保存会被阻止。`.dotx` 按模板包原样保存，首次使用建议先保留副本。
- 浏览器客户端没有 isolated frame，此插件会在 Source 中打开并提示需要 Orca 桌面端。
- macOS/Linux 的系统字体发现尚未实现；编辑和转换可用，分页可能与 Word 有差异。
- Orca 的隔离 frame 不会在 pointerdown 时自动聚焦 guest WebContents；插件使用隐藏原生 editable 建立 IME 上下文，再交回正文。若 Orca 后续修复 guest 焦点，可以移除这一层。
- 大 CJK 字体首次加载会占用数秒；之后由 IndexedDB 缓存。
- 保存前检查只能阻止关键 OOXML 部件丢失；文本框、SmartArt、部分域代码等引擎未完整建模的内容可能被简化，保存前请用副本检查。
- 部分次要格式和修订操作会进入工具栏的 **更多格式设置** 菜单；字体和字号保持在独立字体行。
- 本机没有安装 LibreOffice 时，`.doc` 和 PDF 不可用；`.docx` 编辑不受影响。

## 许可证

本项目使用 [Apache License 2.0](LICENSE)。第三方组件和完整许可证文本见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 `licenses/` 目录。

安全问题请通过 GitHub Security Advisories 私下报告；开发与发布规范见 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [SECURITY.md](SECURITY.md)。
