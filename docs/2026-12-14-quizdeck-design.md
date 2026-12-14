# QuizDeck 刷题舱 — 设计文档

日期：2026-12-14
状态：已与用户确认（Electron 桌面应用 / 移动端瘦客户端 / 在线+断线暂存 / 本地规则引擎+可选 AI 解析）

## 1. 目标

全新的刷题软件：电脑端（Electron）负责数据库保存、文档解析等重工作；移动端通过局域网连接电脑端，免安装、扫码即用。

## 2. 架构

```
┌─────────────────────── PC（Electron 主进程）───────────────────────┐
│  Express HTTP 服务（0.0.0.0:47800，占用则顺延）                      │
│   ├─ 静态托管 React 响应式前端（PC/手机同一套）                       │
│   ├─ REST API + SSE 实时事件                                        │
│   ├─ 文档解析：pdfjs-dist / mammoth / jszip / txt(UTF-8,GB18030)    │
│   ├─ AI 解析（可选）：OpenAI 兼容 /chat/completions                  │
│   └─ 存储：data.json（原子写 + 快照）                                 │
│  鉴权：回环地址（PC 本机）免 token；局域网设备需配对换取 deviceToken    │
└────────────────────────────────────────────────────────────────────┘
        ▲  局域网 http://<PC-IP>:<port>/?pair=<一次性码>（扫码/输码）
        │
┌───────┴──────── 手机浏览器（瘦客户端）──────────┐
│ 刷题（全模式）/ 统计 / 题库列表与切换 / 上传文档    │
│ 不可：删题库、改题目、清空记录、改设置、设备管理      │
│ 断线：答题记录入 localStorage 队列，重连补传         │
└──────────────────────────────────────────────────┘
```

## 3. 数据模型（服务端 data.json）

- `banks[]`: `{ id, name, builtin?, source?, createdAt, updatedAt, questions[] }`
- `question`: `{ id, type: single|multi|judge|fill, stem, options[], answer, explanation, tag }`
  - `single/judge`: answer=选项下标；`multi`: answer=下标数组；`fill`: answer=可接受答案数组
- `progress[bankId]`: `{ records{ qid: {attempts,correct,wrongCount,streak,lastCorrect,lastAnswer,lastAt} }, favIds[], daily{ 'YYYY-MM-DD': {answered,correct} }, lastPos? }`
- `settings`: `{ serverName, ai: { enabled, baseUrl, apiKey, model } }`
- `devices[]`: 已配对设备（token 以 sha256 存储）
- 掌握度：new（未做）/ weak（最近答错）/ learning（答对且连对<2）/ mastered（连对≥2）；错题本=最近答错
- 首次启动种入内置 30 题（id 保持 1..30 语义，转为新模型）；内置题库不可删除

## 4. 文档解析流水线（shared/parser）

1. 文本提取（服务端）：PDF(pdfjs-dist legacy) / DOCX(mammoth→HTML→文本) / PPTX(jszip→slide XML) / TXT/MD(编码自动识别) / CSV(结构化) / 粘贴文本
2. 归一化：全角→半角、去零宽字符、去页眉页脚页码、智能合并折行
3. 章节/分类识别：`一、xxx`、`第X章`、`# 标题`、`分类：xxx`；纯题型标题（如“单选题”）作为 tag 兜底，大标题优先
4. 切题：`1. / 1、 / (1) / 第1题 / 1 xxx` + 题号单调校验；无题号时按选项组兜底
5. 选项：行首 A–F 或同行多选项拆分；支持 2–6 项
6. 答案：`答案：/【答案】/参考答案：`；支持文末答案区（`1.A`、`1-5 ABCDA` 区间）回填
7. 解析：`解析：/分析：/详解：` 到题末
8. 题型推断：多字母→多选；对/错/√/×/T/F 或对错选项→判断；无选项→填空（`|` 分隔多答案）；否则单选
9. 质检：缺答案/选项不足/答案越界/疑似重复/无题干
10. 预览校对（前端）：题型统计、按需校对/题型筛选、就地编辑、删除
11. 入库：新建题库（默认文件名）或追加到已有题库
12. AI 增强（可选）：文档分块→LLM 返回 JSON→校验进入同一预览流程；失败回退本地规则

## 5. API（/api）

- `GET /api/me`（isLocal、设备信息、版本）
- `POST /api/pair`（code→token，限流）；`GET /api/network`、`POST /api/pairing/refresh`、`GET /api/devices`、`DELETE /api/devices/:id`（仅本机）
- `GET/POST /api/banks`；`GET/PUT/DELETE /api/banks/:id`；`POST /api/banks/:id/questions`
  - PUT/DELETE 仅本机；创建/追加所有已认证客户端可（手机可上传文档入库）
- `GET /api/progress/:bankId`；`POST /api/progress/:bankId/answers`（批量判分写入）；`POST /api/progress/:bankId/fav`；`POST /api/progress/:bankId/pos`；`DELETE /api/progress/:bankId`（仅本机）
- `POST /api/parse`（原始文件体 + x-filename / x-engine）；`POST /api/parse-text`
- `GET/PUT /api/settings`（AI 配置：PUT 仅本机；返回 hasKey 不回传 key）；`POST /api/ai/test`
- `GET /api/export/backup`（不含 API Key）；`POST /api/import/backup`（仅本机）；`POST /api/restore-builtin`
- `GET /api/events?token=`（SSE：banks / progress / devices / settings 变更）

## 6. 前端（React 19 + TS + Tailwind v4 + lucide-react + qrcode）

- 页面：刷题（6 模式：顺序/随机/错题本/收藏/智能复习/模拟考试 + 答题卡 + 搜索跳题）、题库（列表/详情/题目编辑器/导入向导）、统计（概览/掌握度/分类正确率/14 天活动/高频错题）、设置（外观/AI 配置/局域网配对与设备/备份恢复）
- 布局：桌面侧边栏；移动端（<768px 或非本机）底部 Tab + 刷题底部操作栏、抽屉式弹窗
- 富文本：``` 代码块 ```、`行内代码`、**加粗**，先转义再生成 DOM，杜绝注入
- 主题：v1.1.0 起改为「纸墨书房」编辑式视觉（衬线题干、印章 Logo、下划线模式标签、细线分隔统计条），提供 6 套 CSS 变量主题（宣纸墨韵 / 远山青 / 靛蓝书卷 / 豆沙护眼 / 夜读墨蓝 / 石墨夜），字号三档；toast；确认弹窗；快捷键 1-4/A-F、Enter、←/→、Esc
- 学习目标：每日目标（默认 20 题/天，`/api/today` 汇总今日全题库答题数）；错题导出 Anki CSV；导入去重（按题干归一化键比对目标题库与本批次）
- 移动端断线队列：localStorage 暂存未提交答题，重连/SSE 恢复时按序补传

## 7. 工程与验证

- 目录：`shared/`（类型、判分、掌握度、CSV、解析引擎、种子题库）被 Electron 服务端与前端共用；`electron/`（main.ts 托盘/窗口 + server/）；`src/`（前端）；`tests/`（vitest）
- 构建：`vite build` → `dist/renderer`；esbuild 编译 electron 主进程；`electron-builder` 打 Windows 包
- 验证：Vitest 单测（解析引擎 20+ 场景、判分、CSV）；Node 集成脚本（起服务→配对→上传真实 PDF/DOCX/PPTX 样张→入库→作答→备份恢复）；Chrome 浏览器对构建产物做桌面 + 390px 移动端实测与截图；Electron 启动冒烟；打包核验
- 不做：OCR/扫描件、老 .doc/.ppt、云同步、手机离线（PWA）、Anki 直接写库
