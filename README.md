# QuizDeck · 刷题舱

电脑端（Electron）作为主机负责题库存储、文档解析与局域网服务；手机浏览器扫码配对即用，无需安装 App。离线可用，所有数据保存在本机。

![桌面端 · 刷题（浅色）](docs/screenshots/desktop-practice-light.png)

| 桌面端 · 刷题（深色） | 手机端 · 刷题 | 手机端 · 答题卡 |
|---|---|---|
| ![深色](docs/screenshots/desktop-practice-dark.png) | ![mobile](docs/screenshots/mobile-practice.png) | ![sheet](docs/screenshots/mobile-answersheet.png) |

| 桌面端 · 学习统计 | 桌面端 · 题库 | 桌面端 · 导入文档 |
|---|---|---|
| ![stats](docs/screenshots/desktop-stats.png) | ![banks](docs/screenshots/desktop-banks.png) | ![import](docs/screenshots/desktop-import.png) |

## 功能特性

### 文档自动识别题库
- 支持 **PDF（文字型）、Word `.docx`、PPT `.pptx`、TXT、Markdown、CSV 模板**，可一次上传多个文件；也支持直接粘贴题目文本。
- 本地规则引擎（离线、免费）：
  - 自动识别题号（`1.` / `1、` / `(1)` / `第1题`）切题，带单调递增校验，非题号数字列表不误切
  - 识别选项（A–F，支持同行多选项、换行续行合并）
  - 提取 `答案：` / `【答案】` / `参考答案：`，并支持**文末答案区**（`1.A 2.B`、`1-5 ABCDA` 区间展开）回填
  - 提取 `解析：` / `【解析】` 作为解析
  - 自动推断题型：**单选 / 多选 / 判断 / 填空**
  - 自动识别章节标题作为分类标签（`# 标题`、`一、xxx`、`第X章`、`分类：xxx`）
  - 文本编码自动识别（UTF-8 / UTF-16 / GB18030，Excel 导出的 GBK CSV/TXT 不乱码）
  - 质量检查（缺答案、选项不足、答案越界、疑似重复）→ 预览页按「需校对」筛选并就地编辑
- 可选 **AI 解析**：在「设置 → AI 解析」填入任意 OpenAI 兼容接口（Base URL / API Key / 模型），导入时切换「AI 解析」；API Key 只保存在电脑端，不配置或调用失败自动回退本地规则。
- 解析结果可**新建题库**（默认以文件名命名）或**追加到已有题库**，入库后自动切换为当前题库。

### 刷题与学习闭环
- 六种模式：**顺序练习 / 随机乱序 / 错题本 / 收藏夹 / 智能复习 / 模拟考试**
- **智能复习**：按掌握度抽题（薄弱 → 新题 → 学习中 → 已掌握），每组最多 20 题，结束生成本轮小结
- **模拟考试**：自选题量，倒计时（每题 45 秒，最低 2 分钟），考试中不显示对错与解析，交卷确认未答题，时间到自动交卷；成绩单含得分环、用时、逐题回顾
- 掌握度四态：新题 / 薄弱 / 学习中 / 已掌握（连续答对 ≥ 2 次），错题本 = 最近一次答错，答对即移出
- 逐题「重做本题」；填空题归一化判分（大小写 / 全半角 / 空格）并支持「自评改判」
- 答题卡抽屉：题号网格状态色 + 题干/选项/分类搜索跳题；题干/选项/解析支持 ```` ``` 代码块 ``` ````、`` `行内代码` ``、`**加粗**`（安全渲染，不解析 HTML）

### 多题库与数据
- 多题库管理：新建 / 重命名 / 删除 / 切换当前题库 / 导出 CSV / 导出 JSON / 导入追加
- 题目编辑器：四种题型、选项 A–F 增删、答案设置、分类标签
- 学习统计：累计答题、正确率、覆盖率、已掌握、掌握度分布、各分类正确率、近 14 天做题量、高频错题
- 全量 JSON 备份 / 恢复；内置 30 题种子题库可恢复；`data.json` 原子写入 + 最近 10 份自动快照

### 电脑主机 + 手机局域网端
- 电脑端主进程内嵌 HTTP 服务（默认端口 `47800`，被占用自动顺延），保存题库、解析文档都在电脑端完成
- 手机与电脑同一 Wi-Fi：扫描电脑端「设置 → 局域网连接」二维码，或输入 6 位配对码，手机浏览器即开即用
- 配对使用一次性配对码换取设备 Token（服务端只存 SHA-256），可随时在电脑端查看并**移除设备**
- 多网卡时列出全部候选 IP 并推荐局域网网卡（自动过滤虚拟网卡）；内置防火墙 / AP 隔离排查提示
- **移动端为瘦客户端**：可刷题、看统计与题库、切换题库、上传文档给电脑端解析入库；删除题库、修改题目、系统设置与备份仅电脑端可做（服务端强制校验）
- 手机断线时答题记录进入本地队列，重连（SSE 恢复 / 定时重试）自动补传；电脑端与手机端状态通过 SSE 实时同步
- 双端共用一套响应式界面：桌面侧边栏，移动端底部 Tab + 底部抽屉弹窗；主题（跟随系统/浅色/深色）与字号（小/标准/大）；快捷键 `1–4`/`A–D`、`←`/`→`、`Enter`、`Esc`
- Electron 关闭窗口后最小化到系统托盘继续提供局域网服务（托盘右键退出）

## 架构

```
┌────────────────────── 电脑端 Electron 主进程 ──────────────────────┐
│  Express HTTP 服务（0.0.0.0:47800）                                 │
│   ├─ 静态托管 React 响应式前端（PC / 手机同一套）                     │
│   ├─ REST API + SSE 实时事件（/api/events）                         │
│   ├─ 文档解析：pdfjs-dist / mammoth / jszip / 编码识别(GB18030)      │
│   ├─ AI 解析（可选）：OpenAI 兼容 /chat/completions                 │
│   └─ 存储：userData/data.json（原子写 + 快照）                       │
│  鉴权：回环地址（PC 本机）全权限；局域网设备需配对换取 X-Device-Token  │
└─────────────────────────────────────────────────────────────────────┘
        ▲   http://<电脑局域网IP>:47800/?pair=<一次性配对码>
        │
┌───────┴──────── 手机浏览器（瘦客户端）──────────┐
│ 刷题 / 统计 / 题库列表与切换 / 上传文档解析        │
│ 断线：答题记录 localStorage 队列，重连自动补传      │
└──────────────────────────────────────────────────┘
```

```
shared/                 前后端共用：类型、判分、掌握度、CSV、解析引擎、种子题库
electron/
  main.ts               Electron 主进程：窗口、托盘、启动内嵌服务
  server/
    app.ts              Express 路由 / 鉴权 / 配对 / SSE
    store.ts            JSON 存储、进度、备份、快照
    parseFile.ts        PDF/DOCX/PPTX/TXT 文本提取
    ai.ts               OpenAI 兼容调用
    index.ts
src/
  features/practice/    刷题、答题卡、考试、智能复习
  features/banks/       题库列表、题库详情、导入向导、题目编辑器
  features/stats/       学习统计
  features/settings/    设置（局域网配对二维码、设备管理、AI、备份）
  features/mobile/      手机配对页
  components/ ui.tsx    通用 UI 组件
  store.tsx             App 状态、SSE、离线队列
  api.ts                API 客户端
tests/                  解析引擎 / 判分 / CSV / 真实文档样张 / 服务端 API 集成测试
scripts/                样张生成、Electron 构建、截图采集、开发服务
```

## 快速开始（源码运行）

环境：Node.js ≥ 20（开发使用 Node 24），Windows / macOS / Linux。

```bash
npm install

# 方式一：开发模式（Vite 热更新 + 独立服务）
npm run dev:server     # 终端 A：启动 API + 静态服务 http://127.0.0.1:47800
npm run dev            # 终端 B：Vite 开发服务器 http://localhost:5173 （/api 已代理）

# 方式二：构建后以 Electron 运行
npm run build          # 构建前端 (dist/renderer) + Electron 主进程 (electron/main.cjs)
npm start              # 启动 Electron 桌面应用
```

构建 Windows 安装包（NSIS）：

```bash
npm run package        # 产物在 release/QuizDeck Setup x.y.z.exe 与 release/win-unpacked/
```

> 国内网络下载 Electron 可设置镜像：
> `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`，
> `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`

## 测试

```bash
npm run fixtures       # 生成真实样张 fixtures/sample.pdf|docx|pptx|gbk.txt|custom.csv（需 Windows 字体 simhei.ttf）
npm test               # Vitest：解析引擎 18 例、判分、掌握度、CSV、样张解析、服务端 API 集成（共 58 例）
npx tsc --noEmit       # 类型检查
```

## CSV 题库模板

```
题型,题目,选项A,选项B,选项C,选项D,正确答案,解析,分类标签
多选,以下属于可变类型的有？,list,tuple,dict,set,"A,C,D",list/dict/set 可变,Python基础
判断,字符串是不可变类型。,正确,错误,,,对,,Python基础
填空,获取列表长度的函数是____。,,,,,len() | len,,Python基础
单选,SQL 去重的关键字是？,UNIQUE,DISTINCT,ONLY,FILTER,B,SELECT DISTINCT 用于去重,SQL查询
```

- 旧版 8 列模板（无「题型」列）按全单选兼容导入
- 答案写法：单选 `A–D`；多选 `AC` / `A,C`；判断 `对/错/正确/错误/√/×/T/F`；填空多个可接受答案用 `|` 分隔
- 文本题目也支持文档式排版：直接按 `1. 题干 / A. … / 答案：B / 解析：…` 书写，导入 TXT / MD / 粘贴文本即可

## 数据与隐私

- 所有数据保存在电脑端用户数据目录（Windows：`%APPDATA%\QuizDeck\`，含 `data.json` 与 `snapshots/`），不向任何第三方上传
- 只有主动开启「AI 解析」并填写 API Key 时，才会将文档文本发送到你所配置的 AI 接口；Key 只存电脑端且不会回传给手机、不会写入备份文件
- 手机端不存题目数据，仅保存设备 Token 与待同步队列
- 局域网访问必须通过 6 位一次性配对码换取设备 Token；危险操作（删题库、改题目、清空记录、改设置、备份导入、设备管理）仅回环地址（电脑本机）可调用

## 已知限制

- 扫描件 / 图片型 PDF 不支持（无 OCR，需先转文字型 PDF）
- 旧版 `.doc` / `.ppt` 请先另存为 `.docx` / `.pptx`
- 手机端需要与电脑端在同一局域网；局域网 HTTP 非安全上下文，不支持 PWA 离线缓存（只做断线队列补传）
- 考试进行中刷新页面不会恢复当次考试状态

## License

[MIT](LICENSE)
