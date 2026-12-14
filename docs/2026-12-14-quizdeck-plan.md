# QuizDeck 刷题舱 实施计划

> 按任务顺序执行；每个任务完成后跑对应测试。Spec: `docs/2026-12-14-quizdeck-design.md`

**Goal:** 交付 Electron 桌面应用（内含局域网 HTTP 服务、解析引擎、存储）+ 手机浏览器瘦客户端，能导入 PDF/DOCX/PPTX/TXT/CSV 自动识别题库并刷题。

**Tech Stack:** Electron, Express, React 19, Vite, TypeScript, Tailwind CSS v4, pdfjs-dist, mammoth, jszip, qrcode, lucide-react, Vitest, esbuild, electron-builder.

## 全局约束

- 单仓库目录 `quizdeck/`；`shared/` 被服务端与前端共用，不得依赖 DOM 或 Node 专属 API（除显式参数传入）。
- 所有用户文本渲染必须经 `RichText`（先转义再建 DOM），禁止对用户内容使用 `dangerouslySetInnerHTML`/`innerHTML`。
- 服务端权限：`isLocal`（回环地址）全权限；远程设备 token 仅允许：读、答题、收藏、上传解析/新建或追加题库。删除题库、改题库、清空进度、改设置、设备管理、备份导入仅本机。
- 移动端所有答题写入失败时进入 localStorage 待同步队列，重连后按序补传。
- 中文界面；深色模式/字号三档全局生效。

---

### Task 1: 工程脚手架 + 共享类型 + 内置题库种子

**Files:** `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `shared/types.ts`, `shared/constants.ts`, `shared/seed.ts`, `src/main.tsx`, `src/index.css`

**Produces:**
- `QuestionType = 'single'|'multi'|'judge'|'fill'`
- `Question { id: string; type: QuestionType; stem: string; options: string[]; answer: number | number[] | string[] | null; explanation: string; tag: string }`
- `Bank { id: string; name: string; builtin?: boolean; source?: string; createdAt: number; updatedAt: number; questions: Question[] }`
- `QuestionRecord { attempts: number; correct: number; wrongCount: number; streak: number; lastCorrect: boolean; lastAnswer: any; lastAt: number }`
- `BankProgress { records: Record<string, QuestionRecord>; favIds: string[]; daily: Record<string, {answered:number; correct:number}>; lastPos?: { mode: string; tag: string; index: number } }`
- `AiSettings { enabled: boolean; baseUrl: string; apiKey: string; model: string }`
- `Settings { serverName: string; ai: AiSettings }`
- `ParseIssue { code: 'no-answer'|'few-options'|'answer-out-of-range'|'duplicate'|'no-stem'; message: string }`
- `ParsedQuestion extends Question { issues: ParseIssue[]; number: number; sourceLine?: number }`
- `ParseResult { fileName: string; fileType: string; engine: 'local'|'ai'; textChars: number; questions: ParsedQuestion[]; warnings: string[] }`
- `SEED_BANK_ID = 'builtin'`，`makeSeedBank(): Bank`（30 道原题，id `'b1'..'b30'`）
- 前端：`ReactDOM.createRoot` + `index.css`（Tailwind v4 `@import "tailwindcss"`，主题变量、`.dark` 变体）
- Vite 配置：`base: './'`、`build.outDir: 'dist/renderer'`、`resolve.alias '@' -> src`、server proxy `/api -> http://127.0.0.1:47800`

**Verify:** `npx tsc --noEmit`；`npm run build:renderer` 产出 `dist/renderer/index.html`。

---

### Task 2: 判分与掌握度（shared/grade.ts, shared/mastery.ts）

**Files:** `shared/grade.ts`, `shared/mastery.ts`, `tests/grade.test.ts`, `tests/mastery.test.ts`

**Produces:**
- `normalizeFill(s: string): string`（trim、全角转半角、小写、合并空白）
- `gradeAnswer(q: Question, ans: unknown): boolean`（single/judge `ans===q.answer`；multi 集合相等；fill 任一标准化答案匹配；q.answer 为 null → false）
- `masteryOf(rec?: QuestionRecord): 'new'|'weak'|'learning'|'mastered'`
- `applyAnswer(rec: QuestionRecord | undefined, correct: boolean, lastAnswer: unknown, at: number): QuestionRecord`（attempts+1、correct+、wrongCount+、streak、lastCorrect、lastAnswer、lastAt）
- `pickSmartReview(questions, records, tag, size=20): Question[]`（tag 过滤后：weak(wrongCount↓,lastAt↑) → new → learning(lastAt↑) → mastered(lastAt↑)，取前 size）

**Tests:** 单选/多选/判断/填空判分各正反例；全角/大小写/空格归一化；mastery 四态；applyAnswer 连对推进与答错清零；pickSmartReview 优先级与 tag 过滤。

---

### Task 3: CSV 编解码（shared/csv.ts）

**Files:** `shared/csv.ts`, `tests/csv.test.ts`

**Produces:**
- `parseCSV(text: string): string[][]`（引号/转义/换行，去 BOM）
- `csvToQuestions(text: string): { questions: ParsedQuestion[]; warnings: string[] }`：按表头名映射（题型/题目/选项A-F/正确答案/解析/分类标签；旧 8 列无题型→单选）；答案写法 A-D、多选 AC/A,C、判断 对/错/√/×/T/F、填空 `|` 分隔；问题行记录 warning（行号+原因）
- `questionsToCSV(qs: Question[]): string`（新 9 列模板，UTF-8 BOM）
- `answerToText(q: Question): string`（A/AC/对/`k1 | k2`）

**Tests:** 新旧模板、含引号逗号换行、多选/判断/填空、非法行 warning、round-trip。

---

### Task 4: 文档解析引擎（shared/parser/engine.ts）

**Files:** `shared/parser/normalize.ts`, `shared/parser/engine.ts`, `tests/parser.test.ts`

**Produces:**
- `parseQuestionsFromText(text: string): { questions: ParsedQuestion[]; warnings: string[] }`
- 流程：归一化（全角字母数字→半角、去零宽、去页码行）→ 章节标题识别（返回 tag，大标题优先，纯题型词作兜底 tag）→ 切题（`1.`/`1、`/`(1)`/`第1题`/`1 xxx` + 单调校验；无题号兜底按选项组）→ 块解析（选项行/同行多选项、答案标记、解析标记、题型标记、分类标记）→ 答案解释（对错词/字母集/|分隔）→ 题型推断 → 文末答案区（`1-5 ABCDA`、`1.A 2.B`）回填缺答案题 → 折行合并 → 质检 issues。
- 导出内部纯函数便于测试：`splitIntoBlocks`, `parseBlock`, `applyAnswerKey`。

**Tests（至少 14 个）:** 标准单选；同行选项；多选答案；判断题（无选项/对错选项）；填空题；答案在题末/单独行/【答案】；文末答案区区间与逐题；章节标题 tag；`分类：`覆盖；折行合并；含 `<`、`>`、`&` 代码符号不乱；无题号选项组兜底；缺答案 issue；重复题 issue；解析中的数字列表不误切。

---

### Task 5: 服务端存储 + REST API + 配对鉴权 + SSE（electron/server/）

**Files:** `electron/server/store.ts`, `electron/server/app.ts`, `electron/server/index.ts`, `tests/server.test.ts`

**Produces:**
- `createStore(dataDir)`：load/save（原子写 data.json.tmp→rename，快照 snapshots/ 保留 10 份）、`getData()`、`mutate(fn)`（写后广播 + save）、首次种子内置题库
- `startServer({ dataDir, rendererDir, port=47800, host='0.0.0.0' }) => Promise<{ port, close() }>`
  - 鉴权中间件：回环地址 `isLocal=true`；否则需 `X-Device-Token` 或 SSE `?token=`；`/api/pair`、`/api/me`、静态资源免鉴权
  - 路由（见 spec §5）；`POST /api/pair` 校验 6 位配对码、限流、发 token（存 sha256）
  - `GET /api/network`：`os.networkInterfaces()` 非内网 IPv4，按 192.168→10→172 推荐排序，过滤虚拟网卡名
  - SSE `/api/events` 广播 `{type:'banks'|'progress'|'devices'|'settings', bankId?}`
  - `POST /api/parse`：原始二进制 body（100mb 限制）+ headers `x-filename`（encodeURIComponent）、`x-engine`
  - `GET /api/export/backup` 不含 apiKey；`POST /api/import/backup` 仅本机
- `electron/server/parseFile.ts`：`parseUploadedFile(fileName, buffer, engine, ctx): Promise<ParseResult>`，PDF=pdfjs-dist legacy、DOCX=mammoth(HTML→文本)、PPTX=jszip、TXT/MD=编码识别(UTF-8 fatal→GB18030)、CSV=csvToQuestions；x-engine=ai 且配置→AI，否则回退本地并 warning
- `electron/server/ai.ts`：`aiParseText(text, ai)`、`aiTestConnection(ai)`

**Tests（supertest 或 fetch 集成）:** 本机免 token；远程无 token 401；配对→token 访问 200；配对码错误 401；远程 DELETE bank 403；答题判分写入 progress 与 daily；SSE 连接收到 banks 事件；备份导出无 apiKey。

---

### Task 6: 真实样张 + 文件解析集成测试 + 服务端独立启动脚本

**Files:** `scripts/make-fixtures.mjs`（生成 `fixtures/sample.pdf|docx|pptx|gbk.txt|custom.csv`，devDeps: pdf-lib）、`scripts/dev-server.ts`、`tests/parsefile.test.ts`

- PDF：中文题目（单选/多选/判断/答案/解析）用 pdf-lib + 内置中文字体？→ 若嵌入中文字体复杂，则用 Win 自带 `C:/Windows/Fonts/simhei.ttf` 子集嵌入；不行则生成 ASCII+中文最小内容流。**验证以实际解析结果为准。**
- DOCX/PPTX：用 jszip 手工构造合法 OOXML 包。
- `tests/parsefile.test.ts`：三种二进制样张 → `parseQuestionsFromText` 能识别出预期题型与答案。

---

### Task 7: Electron 主进程

**Files:** `electron/main.ts`, `package.json`（`main: electron/main.cjs`）

- 单实例锁；`app.whenReady` → `startServer({ dataDir: app.getPath('userData'), rendererDir: dist/renderer })` → BrowserWindow(1280×820, minWidth 960) 加载 `http://127.0.0.1:${port}/`；contextIsolation、无 nodeIntegration
- 关闭窗口→隐藏到托盘（图标用内联 base64 PNG），托盘菜单：打开刷题舱 / 退出；托盘提示写明仍在运行供手机连接
- 无边框？否，标准窗口；去掉默认菜单（Menu.setApplicationMenu(null)）
- 冒烟：`npx electron . --smoke`（启动后 5 秒打印日志并退出）

---

### Task 8: 前端基础层

**Files:** `src/api.ts`, `src/store.tsx`, `src/lib/offline.ts`, `src/lib/format.ts`, `src/components/{Icon,Toast,Modal,Confirm,RichText,ProgressRing,Tabs,Empty}.tsx`

- `api.ts`：统一 fetch 封装（token 从 localStorage；401 抛出 `UnauthorizedError`）；`uploadFile(file, engine)` 以原始 body 发送
- `offline.ts`：`enqueueAnswer(bankId, questionId, answer)`、`flushQueue()`；`online`/定时 5s/SSE open 触发 flush
- `store.tsx`：AppProvider 管理 `me/banks/activeBank/progress/settings/toast/confirm/view`；`submitAnswers` 先本地判分更新 UI，再调 API，失败入队；SSE 订阅；主题/字号；activeBankId 存 localStorage
- `RichText`：解析 ``` 代码块、`行内代码`、**加粗**，用 textContent 建节点
- `api.ts` 需含全部端点封装

---

### Task 9: 刷题页（practice）

**Files:** `src/features/practice/PracticeView.tsx`, `QuestionCard.tsx`, `AnswerSheet.tsx`

- 模式 tabs（顺序/随机/错题本/收藏/智能复习/模拟考试 + 计数）；分类下拉；进度条（当前筛选集已答/总数）+ 统计卡（当前题数/已做/正确率/薄弱）
- 题型作答控件：单选/判断点选即判；多选勾选+提交；填空输入+提交+自评改对（仅自动判错时）；键盘 1-4/A-F、Enter、←/→
- 判错红/对绿、解析面板、重做本题、收藏、上一题/下一题；空状态文案
- 答题卡抽屉：搜索、网格状态色、点击跳题；错题本模式下答对后不立即重排当前列表（重进模式刷新）
- 智能复习：进入时 `pickSmartReview` 生成 session（本地全新作答），最后一题后弹「本轮小结」，可再抽一组
- 模拟考试：开始弹窗（10/20/全部、时长=题数×45s min120s）；考试中不显示对错/解析；交卷确认未答数；倒计时归零自动交卷；成绩单（ProgressRing 得分、用时、逐题回顾）；交卷批量提交 `POST answers`
- 持久化 lastPos（仅顺序/错题/收藏），刷新恢复

---

### Task 10: 题库页 + 题目编辑器 + 导入向导

**Files:** `src/features/banks/BanksView.tsx`, `BankDetail.tsx`, `QuestionEditor.tsx`, `ImportView.tsx`

- 题库列表：卡片（名称/题数/已答/正确率/来源/builtin 标记/当前标记）；操作：设为当前、打开详情、重命名、导出 CSV/JSON、删除（本机确认）；「导入文档」「新建空题库」
- 题库详情：题目列表（搜索/题型/分类筛选）；编辑/删除/新增；本机才可编辑
- QuestionEditor 弹窗：题型切换、题干、选项 A–F 增删、答案按题型控件、解析、分类（datalist）；校验
- 导入向导三步：① 拖拽/多选文件（pdf/docx/pptx/txt/md/csv）+ 粘贴文本 tab + 解析引擎选择（本地规则 / AI 解析已配置可用）② 解析结果：统计 chips、筛选（全部/需校对/题型）、可展开编辑/删除、warnings、issues 标红 ③ 保存：题库名、目标（新建/追加已有）；保存后跳转该题库或刷题页
- 手机端同一向导可用（上传→解析→预览→保存为新题库/追加）

---

### Task 11: 统计页 + 设置页 + 配对/移动端

**Files:** `src/features/stats/StatsView.tsx`, `src/features/settings/SettingsView.tsx`, `src/features/mobile/PairScreen.tsx`, `src/App.tsx`

- 统计：累计答题/正确率/覆盖率/已掌握 4 卡；掌握度四态堆叠条；各分类正确率条形；近 14 天柱图；高频错题 Top8
- 设置（桌面）：外观（主题 3 选/字号 3 档）、AI 解析（开关/baseUrl/key/model/测试连接）、局域网（配对二维码 dataURL + 6 位配对码 + 刷新、访问地址列表、已配对设备可撤销、防火墙/AP 隔离诊断提示）、数据（导出备份/导入备份/恢复内置/清空本库进度?）、快捷键说明
- 移动端：`?pair=CODE` 自动配对；PairScreen 输码；底部 Tab（刷题/题库/统计/我的）；我的页：连接状态/主题/字号/断开配对；做题页底部固定操作栏；离线队列指示条（待同步 N 条）
- 桌面侧边栏 + 移动端自适应；路由 view: practice|banks|bank|import|stats|settings

---

### Task 12: 构建、浏览器实测、Electron 打包、交付

- `npm run build`：vite 构建 renderer + esbuild 构建 electron 主进程
- 起 `node dist/server/standalone.cjs`（或 dev-server），Chrome 打开：桌面全流程（内置题库刷题、导入 sample.pdf/docx/pptx/gbk.txt/csv、预览校对、保存新题库、切换题库、题目编辑、考试交卷、统计、设置、配对码）
- 移动视口 390×844：配对流程（用当前配对码）、刷题、答题卡、底部栏、统计、我的；断网模拟（DevTools offline）答题→恢复→队列补传
- 截图检查深色模式；console 无错误
- `electron-builder` 打 Windows 包（失败则降级 `--dir` 绿色版）；桌面 `D:\桌面\` 放交付物 zip（含 exe/绿色版、使用说明、示例文档）；校验 zip 条目与大小；回复附 `file:///` 链接
