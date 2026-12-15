# QuizDeck · 刷题舱

电脑端（Electron）作为主机负责题库存储、文档解析与局域网服务；手机浏览器扫码配对一次即用，之后打开主屏幕图标或在「移动端连接中心」点「一键连接」即可连回在线的电脑端，无需再扫码，也无需安装 App。离线可用，所有数据保存在本机。

v1.6.0 起另提供 **Android APK**：同一套移动端界面离线内嵌到原生壳（Capacitor 9 WebView）里；v1.8.0 起 App 内支持「扫码连接电脑」（扫电脑端二维码即配对），也可手动填写「电脑地址 + 6 位配对码」或粘贴直达链接，之后打开 App 点「一键连接」即直连电脑主机；v1.9.0 起支持 **App 应用内自更新**（从电脑端下载新版 APK 并调起系统安装，无需手动传包）；v1.10.0 起扫码支持 **从相册选择二维码图片** 识别。

界面采用现代色块风格：离线内嵌 **Archivo** 粗体无衬线排版 + **JetBrains Mono** 等宽代码字体；**9 套配色 × 独立浅色/深色模式（另支持跟随系统）** 随手切换。

![桌面端 · 刷题（青空，默认主题）](docs/screenshots/theme-qingkong-light.png)

## 主题一览（设置 → 外观：先选配色，再选 浅色 / 深色 / 跟随系统）

每套配色都有独立的浅色与深色色板，共 18 套主题；下方为各配色浅色 / 深色对照。

| 配色 | 浅色模式 | 深色模式 |
|---|---|---|
| **青空（默认）**<br>薄荷冰青 · 柔空蓝 · 深海夜蓝 | ![light](docs/screenshots/theme-qingkong-light.png) | ![dark](docs/screenshots/theme-qingkong-dark.png) |
| **克莱因蓝**<br>克莱因蓝 · 凯丽黄 | ![light](docs/screenshots/theme-klein-light.png) | ![dark](docs/screenshots/theme-klein-dark.png) |
| **曜石警戒**<br>冷银灰 · 曜石黑 · 警戒红 | ![light](docs/screenshots/theme-obsidian-light.png) | ![dark](docs/screenshots/theme-obsidian-dark.png) |
| **天蓝**<br>青 · 高级黑 · 天蓝 | ![light](docs/screenshots/theme-sky-light.png) | ![dark](docs/screenshots/theme-sky-dark.png) |
| **马尔斯绿**<br>马尔斯绿 · 杏色 | ![light](docs/screenshots/theme-mars-light.png) | ![dark](docs/screenshots/theme-mars-dark.png) |
| **电光蓝**<br>机甲灰 · 电光蓝 | ![light](docs/screenshots/theme-electric-light.png) | ![dark](docs/screenshots/theme-electric-dark.png) |
| **电光青**<br>石墨黑 · 深靛蓝 · 电光青 | ![light](docs/screenshots/theme-cyan-light.png) | ![dark](docs/screenshots/theme-cyan-dark.png) |
| **暗金勃艮第**<br>暗金 · 勃艮第红 · 岩石灰 | ![light](docs/screenshots/theme-burgundy-light.png) | ![dark](docs/screenshots/theme-burgundy-dark.png) |
| **纸墨经典**<br>暖纸 · 墨色 · 松绿 | ![light](docs/screenshots/theme-paper-light.png) | ![dark](docs/screenshots/theme-paper-dark.png) |

| 桌面端 · 学习统计（含每日目标） | 桌面端 · 设置（主题 / 局域网 / AI / 备份） | 桌面端 · 导入文档 |
|---|---|---|
| ![stats](docs/screenshots/desktop-stats.png) | ![settings](docs/screenshots/desktop-settings-themes.png) | ![import](docs/screenshots/desktop-import.png) |

| 手机端 · 刷题 | 手机端 · 答题卡 | 手机端 · 连接中心（已保存设备 / 一键连接） |
|---|---|---|
| ![mobile](docs/screenshots/mobile-practice.png) | ![sheet](docs/screenshots/mobile-answersheet.png) | ![connect](docs/screenshots/mobile-connect-center.png) |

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
  - 入库时自动**跳过重复题**（与目标题库及本批次内按题干归一化比对，可取消勾选保留）
- 可选 **AI 解析**：兼容 OpenAI 接口，设置页内置 **8 家常见服务商预设**（OpenAI / DeepSeek / 通义千问 / Kimi / 智谱 GLM / 硅基流动 / 火山方舟 / Ollama 本地，点击即填入 Base URL，也可手动改自定义地址）；填好 API Key 后点「获取模型」可从 Base URL 的 `/models` 接口**反向拉取模型列表**并下拉选择（也可手动输入模型名）；本地 Ollama 等无鉴权服务无需 Key；导入时切换「AI 解析」，按 ~6000 字符分块请求、解析 JSON 结果；API Key 只保存在电脑端，未启用或调用失败自动回退本地规则。
- 解析结果可**新建题库**（默认以文件名命名）或**追加到已有题库**，入库后自动切换为当前题库。

### 刷题与学习闭环
- 六种模式：**顺序练习 / 随机乱序 / 错题本 / 收藏夹 / 智能复习 / 模拟考试**
- **智能复习（按题数间隔的到期队列）**：优先抽取已到期题（薄弱优先 → 超期题数多 → 错次多 → 间隔等级低），不足一组用新题补足；单轮初始 20 题，本轮内答错或到期的题按题数回到队尾重做（单轮上限 40 题），结束生成本轮小结
- **模拟考试**：自选题量，倒计时（每题 45 秒，最低 2 分钟），考试中不显示对错与解析，交卷确认未答题，时间到自动交卷；成绩单含得分环、用时、逐题回顾
- 掌握度四态：新题 / 薄弱（最近答错）/ 学习中 / 已掌握（复习间隔达到 35 题及以上），错题本 = 最近一次答错，答对即移出
- 逐题「重做本题」；填空题归一化判分（大小写 / 全半角 / 空格）并支持「自评改判」
- 答题卡抽屉：题号网格状态色 + 题干/选项/分类搜索跳题；题干/选项/解析支持 ```` ``` 代码块 ``` ````、`` `行内代码` ``、`**加粗**`（安全渲染，不解析 HTML）

### 科学复习：按题数间隔 + 错题回归重做
面向期末短期集中复习，**按答题序号（题数）而非自然日**排期：

| 规则 | 说明 |
|---|---|
| 题数间隔阶梯 | 答对后间隔 **4 → 10 → 20 → 35 → 55 → 80 题**逐级拉长；到期后再答对才升级 |
| 首次答对 | 进入 4 题间隔（dueSeq = 当前答题序号 + 4） |
| 到期后答对 | 升级一档；达到 35 题间隔即「已掌握」（仍需在到期后复习维持） |
| 提前答对 | 未到期时重做（如刚看解析就点「重做本题」）**不升级、不改到期序号**，防止集中练习造成“假掌握” |
| 答错 | 重置为 stage 0、立即到期，进入错题本；智能复习优先回归 |
| 本轮回归重做 | 智能复习中，答错或按题数在本轮结束前到期的题会**重新排到队尾**再次出现（单轮上限 40 题），实现一轮内的间隔重复 |
| 掌握度 | 新题 / 薄弱 / 学习中 / 已掌握（间隔 ≥ 35 题），不再使用“连续答对 2 次”的集中练习口径，旧记录自动兼容 |
| 透明提示 | 每题作答后显示「下次复习：再答 N 题后（当前间隔 X 题）」；统计页「复习计划」展示 现在 / 1-4 题 / 5-10 题 / 11-20 题 / 21-35 题 / 35 题后 六档到期分布 |

### 多题库与数据
- 多题库管理：新建 / 重命名 / 删除 / 切换当前题库 / 导出 CSV / 导出 JSON / 导入追加
- 题目编辑器：四种题型、选项 A–F 增删、答案设置、分类标签
- **导出错题 Anki**：题库详情页一键把错题导出为 Anki 卡片 CSV（正面问题 / 背面答案与解析 / 分类标签）
- 学习统计：**每日目标**（默认 20 题/天，可在统计页修改，展示今日全题库合计进度与完成状态）、累计答题、正确率、覆盖率、已掌握、掌握度分布、各分类正确率、近 14 天做题量、高频错题
- 全量 JSON 备份 / 恢复；内置 30 题种子题库可恢复；`data.json` 原子写入 + 最近 10 份自动快照

### 外观与主题
- **配色 × 模式二维主题系统**：9 套配色（青空 / 克莱因蓝 / 曜石警戒 / 天蓝 / 马尔斯绿 / 电光蓝 / 电光青 / 暗金勃艮第 / 纸墨经典）× 独立的浅色与深色色板（共 18 套），另有「跟随系统」自动切换；基于 CSS 变量实现，点击即生效并保存在本机，旧设置自动迁移
- 设置页配色卡片为双联预览（左浅右深），模式按钮实时显示当前生效的明暗
- 字号三档（小 / 标准 / 大）全局生效
- 排版：离线内嵌 Archivo（400–800）与 JetBrains Mono；题干、标题、统计大数字采用粗重无衬线 Display 排版，等宽字体呈现代码与公式，部分浅色主题带细网格纹理背景
- 快捷键：`1–4` / `A–D` 选择选项，`←` / `→` 上一题 / 下一题，`Enter` 提交填空，`Esc` 关闭弹窗

### 电脑主机 + 手机局域网端
- 电脑端主进程内嵌 HTTP 服务（默认端口 `47800`，被占用自动顺延），保存题库、解析文档都在电脑端完成
- 手机与电脑同一 Wi-Fi：扫描电脑端「设置 → 局域网连接」二维码，或输入 6 位配对码，手机浏览器即开即用
- **移动端连接中心（免扫码）**：配对成功后手机浏览器自动记住这台电脑（地址 + 设备凭据，保存在本机 `localStorage`）；之后在手机打开首页 / 桌面图标，就会看到「已保存的设备」列表与实时状态（在线 / 离线 / 配对已失效），点**「一键连接」**直接进入在线的电脑端，无需再扫码；可保存多台电脑并切换
- **直达链接**：电脑端「已配对设备」每台设备都有「直达链接」按钮（`http://<IP>:<端口>/?token=<设备凭据>`），发到手机浏览器打开即免扫码自动登录并记住这台电脑；也可粘贴到连接中心「用直达链接添加设备」保存
- **添加到主屏幕**：内置 Web App Manifest 与主屏幕图标（iOS / Android），在手机浏览器菜单选「添加到主屏幕」后，点桌面图标即打开同一地址并自动连回上次的电脑
- 配对使用一次性配对码换取设备 Token（服务端保存明文与 SHA-256 摘要，用于直达链接；`/api` 开放 CORS 以便手机探测各主机在线状态），可随时在电脑端查看并**移除设备**（移除后凭据与直达链接立即失效）
- 多网卡时列出全部候选 IP 并推荐局域网网卡（自动过滤虚拟网卡）；内置防火墙 / AP 隔离排查提示
- **移动端为瘦客户端**：可刷题、看统计与题库、切换题库、查看每日目标、上传文档给电脑端解析入库；删除题库、修改题目、系统设置与备份仅电脑端可做（服务端强制校验）
- 手机断线时答题记录进入本地队列，重连（SSE 恢复 / 定时重试）自动补传；电脑端与手机端状态通过 SSE 实时同步
- 手机端「设置（我的）→ 断开连接 / 切换设备」回到连接中心；电脑未开机导致连不上时，错误页也提供「返回连接中心」切换其他已保存主机
- 双端共用一套响应式界面：桌面侧边栏，移动端底部 Tab + 底部抽屉弹窗；Electron 关闭窗口后最小化到系统托盘继续提供局域网服务

### Android APK（原生壳安装包）
- 用 **Capacitor 9** 把同一套移动端前端离线打进 APK（`http://localhost` 本地源，WebView 全屏运行）；API / SSE 通过局域网直连所选电脑主机（依赖主机 `/api` 已开放的 CORS）
- **扫码连接（v1.8.0 起）**：App 连接中心点「扫码连接电脑」调用原生相机（`@capacitor/barcode-scanner` + ZXing，不依赖 Google Play 服务）扫描电脑端「设置 → 局域网连接」的二维码（`http://IP:端口/?pair=6位配对码`）自动完成配对并连接；扫到直达链接二维码（`?token=…`）直接保存并连接；扫到纯地址则自动填入地址、提示输入配对码。旧版壳（1.7.0）热更新到含扫码的前端时会自动隐藏扫码按钮
- **相册选码（v1.10.0 起）**：点「相册选码」调用系统相册 / 文件选择器选择保存的二维码图片（截图、照片均可），由原生插件 **QrGallery**（`android/app/src/main/java/com/quizdeck/app/QrGalleryPlugin.java`，Java + ZXing 离线解码，无需存储权限）识别：自动按最大边 1400px 缩放防 OOM，并尝试 0/90/180/270° 旋转；识别结果与相机扫码走同一套配对 / 直达链接 / 纯地址流程；取消、未识别到二维码均有明确提示；旧壳（无 QrGallery 插件）自动隐藏「相册选码」按钮
- 首次配对：除扫码外，也可在 App 内填写电脑地址（电脑端「设置 → 局域网连接」中的「局域网访问地址」，如 `192.168.1.5:47800`）+ 6 位配对码，或粘贴电脑端复制的「直达链接」
- 配对一次即记住：连接中心列出所有已保存电脑并实时探测 在线 / 离线 / 配对已失效，点「一键连接」直连；支持多台主机切换；再次打开 App 自动连回上次的电脑；电脑未开机时可从错误页「返回连接中心」
- 包信息：应用名「刷题舱」，`applicationId com.quizdeck.app`，最低 Android 8.0（API 26），targetSdk 37；release 包使用本机调试密钥签名（自用侧载，未上架应用商店）
- **前端热更新（免重装升级界面）**：电脑主机提供 `GET /api/app/bundle`（清单：版本、`bundleId`、zip 的 SHA-256、`minShell`）与 `GET /api/app/bundle.zip`（主机当前 `dist/renderer` 的 zip）；APK 连接成功后自动比对，若与当前运行的 bundle 不同则通过 **Capawesome Live Update** 插件下载并校验 SHA-256 → 设为 next → reload 生效；也可在「设置（我的）→ 界面更新 → 检查更新」手动触发。加载失败自动回滚：新包 15 秒内未 `ready()` 下次启动回退到上一版并拉黑该包；壳版本低于 `minShell` 时跳过并提示。原生壳（权限 / 插件 / 图标）改动仍需重新安装 APK
- **App 内自更新（v1.9.0 起，应用内下载新版 APK）**：桌面端打包时把同版本 APK 内置到 `resources/quizdeck-android.apk`（`npm run android:apk` 自动复制到 `build/quizdeck-android.apk`，electron-builder `extraResources` 带入）；主机提供 `GET /api/app/apk/info`（版本 / 大小 / SHA-256 / 文件名）与 `GET /api/app/apk`（安装包字节流，需设备凭据，支持 `?token=`）；App「设置（我的）→ App 更新」检查到主机版本高于当前壳版本后，经原生插件 **ApkUpdater**（`android/app/src/main/java/com/quizdeck/app/ApkUpdaterPlugin.java`）在后台下载并校验 SHA-256 到应用缓存目录 → FileProvider 调起系统安装器；首次需在系统设置允许「安装未知应用」（`REQUEST_INSTALL_PACKAGES`，返回后再点「安装已下载的更新」即可）。旧壳（≤1.8.0）无该插件时自动隐藏入口，需手动装一次 1.9.0 APK；Android 安全机制决定安装新 APK 仍需用户在系统安装界面确认一次，无法完全静默
- **Android 17（API 37）本地网络权限（v1.10.1 起）**：APK 以 targetSdk 37 构建，Android 17 起访问局域网必须持有 `ACCESS_LOCAL_NETWORK` 运行时权限（「附近设备」权限组），否则系统静默丢弃所有局域网包（表现为「网络连接失败，请检查与电脑端的连接」，WebView 流量同样继承宿主权限）。现已声明权限并在原生插件 `LocalNetwork`（`android/app/src/main/java/com/quizdeck/app/LocalNetworkPlugin.java`）中提供 `check/request`：首次进入连接中心自动弹系统授权框；被拒后显示「授权本地网络」横幅可重新申请；连接/配对前也会自动确保授权。旧版 APK（≤1.10.0）在 Android 17 手机上需手动安装 1.10.1+
- **全面屏 / 状态栏安全区适配（v1.10.2 起）**：Android 15+ 强制 edge-to-edge，Capacitor 9 的 SystemBars 在 WebView ≥140 时把状态栏高度通过 `env(safe-area-inset-top)` 交给网页（旧 WebView 由原生补齐内边距，不会重复留白）。已按安全区适配：移动端顶栏（`padding-top: calc(env(safe-area-inset-top) + 0.625rem)`）、吸顶暂无网络提示条、主内容底部留白（避开底部导航 + 手势条）、底部导航 `pb-safe`、连接中心整页安全区、底部抽屉弹窗；并通过 `SystemBars.setStyle` 让状态栏/导航栏图标颜色跟随应用主题（浅色主题深色图标 / 深色主题浅色图标），capacitor.config 增加 SystemBars（style LIGHT、initialViewportFitValueHint cover）
- **移动端交互与动效（v1.11.0 起）**：全局按钮 / 选项按压回弹反馈与仅桌面（`hover: hover`）生效的悬停样式；移动端切题左右滑动（最后一题不误触交卷/完成）+ 底部大号「上一题 / 下一题」触控按钮（≥46px）；选项按钮答对弹跳 / 答错轻摇微动效与正确性徽标弹入；题目卡片顶部进度条与切题滑入动画；底部导航改为毛玻璃 + 胶囊高亮 + 顶部指示条；答题卡 / 弹窗底部抽屉新增拖拽手柄、支持下滑关闭，并改用 Portal 渲染（不受页面过渡动画的包含块影响）；页面切换淡入上移、连接中心卡片分层入场；移动端输入框 16px 防缩放；支持 `prefers-reduced-motion`
- 构建：`npm run android:apk`（Node 24+、JDK 21、Android SDK API 37）→ 产物 `release/QuizDeck-Android-v1.13.3.apk`（同时复制为 `build/quizdeck-android.apk` 供桌面端内置）；再执行 `npm run package` 打包桌面端即可内置该 APK。也可在 GitHub Actions 手动触发「Build Android APK」

### 桌面端自动更新（electron-updater）
- 安装版启动 8 秒后自动检查 GitHub Releases（`package.json → build.publish`：`Lutra666/Quizdeck`），之后每 6 小时检查一次
- 发现新版本后台下载 → 完成后弹窗「立即重启安装 / 稍后」；托盘右键菜单提供「检查更新 / 重启并安装 vX」；选择「稍后」会在退出程序时自动安装
- 发布新版本时需把 `latest.yml`、`QuizDeck-Setup-x.y.z.exe`、`QuizDeck-Setup-x.y.z.exe.blockmap` 一并上传到 GitHub Release（文件名必须与 `latest.yml` 中的 `path` 一致，`artifactName` 已固定为 `QuizDeck-Setup-${version}.${ext}`）；安装包未做商业签名，更新时 Windows 可能弹出 SmartScreen 提示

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
        ▲   http://<电脑局域网IP>:47800/?pair=<一次性配对码>（首次）
        │   http://<电脑局域网IP>:47800/?token=<设备凭据>（直达链接）
        │
┌───────┴──────── 手机浏览器（瘦客户端）──────────┐
│ 连接中心：已保存设备 / 在线检测 / 一键连接 / 添加直达链接 │
│ 刷题 / 统计 / 题库列表与切换 / 上传文档解析        │
│ 断线：答题记录 localStorage 队列，重连自动补传      │
└──────────────────────────────────────────────────┘
```

```
shared/                 前后端共用：类型、判分、掌握度、CSV、解析引擎、种子题库
electron/
  main.ts               Electron 主进程：窗口、托盘、启动内嵌服务
  server/
    app.ts              Express 路由 / 鉴权 / 配对 / SSE / 今日目标
    store.ts            JSON 存储、进度、备份、快照
    parseFile.ts        PDF/DOCX/PPTX/TXT 文本提取
    ai.ts               OpenAI 兼容调用（分块、JSON 抽取、连接测试）
    index.ts
src/
  features/practice/    刷题、答题卡、考试、智能复习
  features/banks/       题库列表、题库详情、导入向导、题目编辑器
  features/stats/       学习统计、每日目标
  features/settings/    设置（主题、局域网配对二维码、设备管理、AI、备份）
  features/mobile/      移动端连接中心（已保存设备、一键连接、配对码、直达链接）
  components/ ui.tsx    通用 UI 组件
  lib/hosts.ts          已保存主机存储、直达链接解析、主机在线探测
  lib/platform.ts       原生壳（APK）检测与平台判断
  lib/liveUpdate.ts     APK 前端热更新（清单比对 / 下载校验 / 切换刷新 / 回滚就绪 / 旧包清理）
  lib/themes.ts         9 套配色 × 浅色 / 深色主题定义
  index.css             主题 CSS 变量与组件样式
  store.tsx             App 状态、SSE、离线队列、主题、连接中心
  api.ts                API 客户端（同源相对路径 / APK 模式下指向所选主机）
public/                 Web App Manifest、主屏幕图标（PWA）
android/                Android 原生工程（Capacitor 9，含品牌图标/启动图与 Gradle 配置）
capacitor.config.json   Capacitor 壳配置（内置前端目录、http scheme、cleartext）
tests/                  解析引擎 / 判分 / 掌握度 / CSV / AI(mock) / 样张 / 服务端 API / 已保存主机 / 原生壳 / 热更新 测试
scripts/                样张生成、Electron 构建、Android APK 构建、截图采集、开发服务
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
npm run package        # 产物在 release/QuizDeck-Setup-x.y.z.exe、latest.yml 与 release/win-unpacked/
```

构建 Android APK：

```bash
npm run android:apk    # 前端构建 → cap sync → gradlew assembleRelease → release/QuizDeck-Android-v1.7.0.apk
```

> 需要 Node.js 24+、JDK 21（`JAVA_HOME`）与 Android SDK（`platforms;android-37`、`build-tools;37.0.0`）。
> 也可在 GitHub Actions 页面手动触发「Build Android APK」工作流（`.github/workflows/android.yml`，需 Actions 可用）。

> 国内网络下载 Electron 可设置镜像：
> `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`，
> `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`

## 测试

```bash
npm run fixtures       # 生成真实样张 fixtures/sample.pdf|docx|pptx|gbk.txt|custom.csv（需 Windows 字体 simhei.ttf）
npm test               # Vitest：146 个用例（解析引擎 18 / 判分 7 / 掌握度与题数间隔调度 22 / CSV 7 / AI mock 20 / 样张 10 / 服务端 17 / 已保存主机 7 / 原生壳与 API 基址 3 / 热更新 13 / 扫码连接（相机 + 相册）8 / App 自更新 8 / 本地网络权限 4 / 状态栏样式同步 2）
npx tsc --noEmit       # 类型检查
```

AI 解析测试使用本地 mock 的 OpenAI 兼容服务（`tests/ai.test.ts`）：覆盖请求格式、长文本分块、代码围栏 JSON 抽取、401/500 处理、连接测试回退、AI 失败回退本地规则、服务端 `/api/parse-text` 联调。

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
- 手机端不存题目数据，仅保存设备 Token、已保存主机列表与待同步队列（APK 同样只是瘦客户端，数据都在电脑主机）
- 局域网访问必须通过 6 位一次性配对码换取设备 Token；危险操作（删题库、改题目、改设置、备份导入、设备管理）仅回环地址（电脑本机）可调用；已配对手机可答题、重置对应题库的错题或做题进度（只动学习记录，不影响题库内容）；移除设备后对应 Token 与直达链接立即失效

## 更新日志

### v1.13.3
- **调整平板 / 桌面宽屏的题目导航栏**：「上一题」留在左下角，「下一题」移到右下角并与题目卡片右缘对齐，题号在中间居中显示（此前三个元素都挤在左侧）；手机端保持左右等宽双按钮不变
- 测试 147 项全部通过；APK / 桌面端同步升级至 1.13.3

### v1.13.2
- **修复平板全屏安全区适配**：侧边栏布局（≥768px，平板横屏 / 大屏）此前没有避让系统安全区，导致状态栏与通知图标压住侧边栏品牌区、主内容顶部和吸顶元素。现在：
  - 侧边栏顶部留出状态栏高度，左侧按挖孔安全区加宽并内缩，底部避开手势条；主内容区同步留出顶部 / 右侧 / 底部安全区
  - 考试倒计时吸顶条、离线暂存提示条、移动端顶栏、底部导航、弹窗遮罩与 Toast 均叠加安全区偏移（含横屏左右挖孔与手势条）
  - 触屏设备不再显示无意义的「快捷键」提示
- 390px 手机、800×1280 竖屏平板、1280×800 横屏平板均已验证无横向溢出；安全区数值按 0 / 模拟非 0 两种场景核对布局
- 测试 147 项全部通过；APK / 桌面端同步升级至 1.13.2

### v1.13.1
- **答错反馈改为强调正确答案**：答错后，所选错误选项保持红色但弱化为与未选选项同等的淡出样式（并移除抖动吸引注意）；正确选项加强为绿色描边 + 柔光 + 加粗，并显示「正确答案」徽标
- **反馈区重排**：答错时不再整块红底，改为中性底 + 独立绿色「正确答案」强调块（更大字号、加粗），「你的答案」以小号淡红显示；填空题参考答案同样绿色高亮；解析保持原样
- **模拟考试逐题回顾 / 智能复习小结**：未作答或答错题目的正确答案统一改为绿色高亮块
- 测试 147 项全部通过；APK / 桌面端同步升级至 1.13.1

### v1.13.0
- **修复移动端「题库」页显示异常**：题库名称较长时卡片被撑宽，导致整页横向溢出（可左右拖动）、按钮错位的问题；卡片改为标题单行省略 + 标签信息换行，操作按钮统一对齐排布（390px 宽度下多题库 / 超长名称场景无横向滚动）
- **新增题库重置功能**：题库卡片与题库详情页新增「重置」，弹窗内按需选择：
  - 重置当前错题：只把错题本里的题目恢复为「新题」，其余题目的掌握度、复习计划、收藏与今日统计保留
  - 重置全部做题进度：清空该题库的已做记录、错题本、收藏、刷题位置与每日统计，题目本身不变
  - 电脑端与已配对手机端都可操作，重置后所有在线客户端实时同步
- **热更新可见提示**：手机 APK 应用界面热更新并自动刷新后，会提示「界面已热更新到 vX」，确认新界面已生效
- 测试 147 项全部通过；APK / 桌面端同步升级至 1.13.0

### v1.12.0
- **移动端首屏精简（自适应信息密度）**：刷题页统计由 2×2 大卡精简为一行数据条（题数 / 已做 / 正确率 / 错题），题目卡与选项整体上移约 100px，单屏可见完整题干 + 全部选项 + 上一题/下一题（桌面端保留 4 格细线 Bento）
- **统计页 Bento 布局**：桌面端改为 12 列非对称 Bento（复习计划 7 + 掌握度分布 5、各分类正确率 7 + 近 14 天做题量 5，等高对齐），标题补齐 Study Insights 层级；移动端自然堆叠
- **骨架屏加载**：刷题加载态由转圈改为与题卡同结构的骨架屏（微光呼吸、减少布局跳动）
- **无障碍增强**：Modal 增加焦点陷阱（Tab 循环）、打开自动聚焦与关闭后还原焦点；新增「跳到主要内容」跳转链接；Toast 区域 `role=status aria-live=polite`；选项补充 `aria-pressed`、题库切换补充 `aria-label`
- **AI 解析透明化**：导入页选择 AI 解析时展示当前模型与「结果逐题可校对、失败自动回退本地规则」说明
- 测试 146 项全部通过；APK / 桌面端同步升级至 1.12.0

### v1.11.0
- **移动端交互与动效深度优化**
  - 按压反馈：按钮、底部导航、模式标签、答题卡格子统一轻缩放回弹；悬停样式包裹在 `@media (hover: hover)` 中，避免触屏点按后出现“粘滞 hover”
  - 刷题体验：支持左右滑动切题（最后一题不自动交卷/完成，答题卡搜索框、填空输入框滑动不误触）；底部「上一题 / 下一题」改为等宽大按钮（≥46px 触控高度）；题卡顶部新增进度条与切题滑入动画；选项答对弹跳、答错轻摇，正确/错误徽标弹入，解析卡片浮入
  - 导航与页面：移动端底部导航升级为毛玻璃背景 + 当前项胶囊高亮 + 顶部指示条；页面切换淡入上移；模式标签横向滚动隐藏滚动条并支持吸附；连接中心卡片分层入场、在线状态点呼吸脉冲
  - 弹窗与抽屉：Modal 改为 Portal 渲染到 body（修复嵌套在动画容器中时定位/层级异常）；移动端底部抽屉新增拖拽手柄并支持下滑关闭；题库卡片增加卡片悬停上浮
  - 系统适配：移动端输入框 16px 防 iOS 聚焦放大；`overscroll-behavior-y: none`；支持 `prefers-reduced-motion` 减少动态效果
- 测试 146 项全部通过；APK / 桌面端同步升级至 1.11.0

### v1.10.2
- **修复移动端顶部被状态栏遮挡**：Android 15+ 强制 edge-to-edge，Capacitor 9 在 WebView ≥140 时不再由原生留白而把状态栏高度通过 `env(safe-area-inset-top)` 传给网页；移动端顶栏、暂无网络提示条吸顶位置、主内容底部留白、连接中心整页均按安全区适配（旧 WebView 原生补齐，不重复留白）
- 状态栏 / 导航栏图标颜色跟随主题：capacitor.config 增加 SystemBars（初始 LIGHT、viewport-fit cover 提示），主题切换时调用 `SystemBars.setStyle`（浅色主题深色图标、深色主题浅色图标）
- 新增 `tests/systembars.test.ts`（2 例），总测试 146；APK / 桌面端同步升级至 1.10.2

### v1.10.1
- **修复 Android 17（API 37）手机 App 连接电脑端提示「网络连接失败，请检查与电脑端的连接」**：Android 17 起 targetSdk 37 应用访问局域网需要 `ACCESS_LOCAL_NETWORK` 运行时权限（附近设备权限组），未授权时系统静默丢弃局域网数据包；现已在 AndroidManifest 声明权限并新增原生插件 `LocalNetwork`（check/request），首次进入连接中心自动弹出系统授权框，被拒后显示「授权本地网络」横幅可重新申请，启动连接与配对/一键连接前也会自动确保授权
- 旧版 APK（≤1.10.0）在 Android 17 设备上需手动安装一次 1.10.1 APK（安装后按提示允许「本地网络 / 附近设备」权限即可）；Android 16 及以下系统不受影响
- 新增 `tests/localnetwork.test.ts`（4 例），总测试 144；APK / 桌面端同步升级至 1.10.1

### v1.10.0
- **扫码支持相册选码**：连接中心「扫码连接电脑」旁新增「相册选码」按钮，调用系统相册 / 文件选择器（`ACTION_GET_CONTENT`，无需存储权限）选择二维码图片，由原生插件 `QrGallery`（Java + ZXing 离线解码）识别；自动缩放（最大边 1400px）并尝试 0/90/180/270° 旋转；识别结果复用配对码 / 直达链接 / 纯地址流程；取消与未识别到二维码均有提示
- 旧壳（无 `QrGallery` 插件，如 1.9.0 及更早）热更新到新版前端时自动隐藏「相册选码」按钮
- `scan.test.ts` 新增 2 例相册选码测试，总测试 140；APK / 桌面端同步升级至 1.10.0

### v1.9.0
- **APK 应用内自更新**：App「设置（我的）→ App 更新」可检查电脑主机是否提供新版安装包；确认后由原生插件 `ApkUpdater` 在后台从主机下载 APK（校验 SHA-256，存应用缓存）并调起系统安装界面；首次安装需在系统设置允许「安装未知应用」，返回后点「安装已下载的更新 vX」即可；连接主机时若发现新版 App 也会自动提示
- 电脑主机新增 `GET /api/app/apk/info` 与 `GET /api/app/apk`（安装包随桌面端内置在 `resources/quizdeck-android.apk`，`npm run android:apk` 自动复制到 `build/quizdeck-android.apk` 并由 electron-builder `extraResources` 带入）；AndroidManifest 增加 `REQUEST_INSTALL_PACKAGES`
- 旧壳（≤1.8.0）无 `ApkUpdater` 插件时自动隐藏 App 更新入口（需手动安装一次 1.9.0 APK，之后即可应用内更新）
- 新增 `tests/apkupdate.test.ts`（8 例）与安装包接口服务端测试（2 例），总测试 138；APK / 桌面端同步升级至 1.9.0

### v1.8.0
- **APK 扫码连接电脑**：连接中心新增「扫码连接电脑」按钮，调用原生相机（`@capacitor/barcode-scanner` + ZXing，不依赖 Google Play 服务）扫描电脑端「设置 → 局域网连接」二维码（`?pair=配对码`）自动解析地址与配对码并配对；扫到直达链接二维码（`?token=…`）直接保存并连接；扫到纯地址自动填入并提示输入配对码；取消/无效码/配对过期均有明确提示
- 扫码插件按需动态加载（不增加 Web 端首屏体积）；旧壳（1.7.0）热更新到新版前端时自动隐藏扫码按钮（按插件可用性检测）
- APK 增加 CAMERA 权限（相机非必需特性，无相机设备仍可安装）；APK / 桌面端同步升级至 1.8.0
- 新增 `tests/scan.test.ts`（6 例：二维码解析、能力检测、扫码调用与取消/失败归类），总测试 128

### v1.7.0
- **APK 前端热更新（免重装升级界面）**：电脑主机新增 `GET /api/app/bundle`（清单：版本 / bundleId / SHA-256 / minShell）与 `GET /api/app/bundle.zip`（当前 `dist/renderer` 的 zip，缓存于内存）；APK 连接成功后自动比对并通过 **Capawesome Live Update 9** 插件下载、校验 SHA-256、切换并刷新；加载异常的包 15 秒未 `ready()` 下次启动自动回滚并拉黑；壳版本低于 `minShell` 时跳过并提示
- 移动端「设置（我的）→ 界面更新」新增「检查更新」按钮与热更新说明（浏览器端显示「跟随电脑端实时更新」）
- **Electron 桌面端自动更新**：接入 `electron-updater`（GitHub Releases：`Lutra666/Quizdeck`），启动后及每 6 小时检查；后台下载完成后弹窗询问「立即重启安装 / 稍后」，托盘菜单支持「检查更新 / 重启并安装」；退出时自动安装
- 新增 `tests/liveupdate.test.ts`（13 例）与热更新包服务端测试（3 例），总测试 122；APK / 桌面端同步升级至 1.7.0

### v1.6.0
- **Android APK**：新增 Capacitor 9 原生壳工程（`android/`）与应用图标 / 启动图，同一套移动端前端离线随 APK 内置；应用名「刷题舱」，`applicationId com.quizdeck.app`，minSdk 26 / targetSdk 37
- APK 内首次配对：填写「电脑地址 + 6 位配对码」或粘贴直达链接（无需扫码）；连接中心保存多台电脑、实时显示在线状态、点「一键连接」直连并自动重连上次主机
- 前端 API 层支持主机基址（`getApiBase/setApiBase/apiUrl`）：浏览器与 Electron 桌面端保持同源，APK 模式下 API / SSE / 上传均指向所选电脑主机
- 新增 `npm run android:apk` 一键构建（`scripts/build-apk.mjs`）与 GitHub Actions 手动工作流；`make-icons.mjs` 同步生成 Android 启动器图标、自适应前景与启动图
- 新增原生壳与 API 基址等 4 项测试，总测试 106；Electron 桌面端同步升级至 1.6.0

### v1.5.0
- **移动端连接中心（免扫码一键连接）**：配对成功后手机自动记住电脑（地址 + 设备凭据）；之后打开首页即见「已保存的设备」列表，实时探测 在线 / 离线 / 配对已失效，点「一键连接」直接进入在线的电脑端，无需再扫码；支持保存多台主机并切换
- 新增 `src/lib/hosts.ts`：已保存主机本地存储（按地址去重、最近连接排前）、直达链接解析、主机在线探测（`/api/me` + `X-Device-Token`）
- **直达链接**：电脑端「设置 → 局域网连接 → 已配对设备」新增「直达链接」按钮，复制 `http://<IP>:<端口>/?token=<设备凭据>`；手机浏览器打开即免扫码自动登录并记住该主机，也可粘贴到连接中心「用直达链接添加设备」保存；失效链接会给出明确提示
- 配对接口同时保存设备凭据明文（供电脑端生成直达链接），`/api` 开放 CORS 以便手机跨源探测各主机状态；移除设备后凭据立即失效
- 连接失败页（电脑未开机等）新增「返回连接中心（切换设备）」入口；手机端「我的」改为「断开连接 / 切换设备」，已配对设备会保留
- 新增 Web App Manifest 与主屏幕图标（192 / 512 / maskable / apple-touch-icon），支持手机浏览器「添加到主屏幕」，点桌面图标即自动连回
- 新增 `tests/hosts.test.ts`（6 例）与服务端设备凭据 / CORS 测试，总测试 102；更新移动端截图与文档

### v1.4.1
- AI 解析设置新增常见服务商预设：OpenAI / DeepSeek / 通义千问 / Kimi / 智谱 GLM / 硅基流动 / 火山方舟 / Ollama 本地，点击即填入 Base URL（可再手动修改）
- 新增「获取模型」：服务端 `POST /api/ai/models` 从 `{Base URL}/models` 反向拉取可用模型列表（去重排序），设置页以输入提示 + 下拉选择呈现；接口不支持或认证失败时给出明确提示
- 支持无 API Key 的本地 OpenAI 兼容服务（如 Ollama）：AI 解析、测试连接、获取模型均可不填 Key
- 新增 6 项测试（模型列表探测 / 无 Key 解析 / 接口联调），总测试 95

### v1.4.0
- 配色与明暗模式解耦：9 套配色各自补齐浅色与深色两套色板（共 18 组 CSS 变量），新增「跟随系统」模式
- 外观设置拆分为「配色（9 套双联预览色卡）」+「模式（浅色 / 深色 / 跟随系统）」，本地设置升级为 `{ palette, mode, fontScale }` 并自动迁移旧值
- 更新 9 配色 × 浅/深 共 18 张主题截图与 README / 使用说明

### v1.3.0
- 主题色板按参考配色重构为 9 套：青空（默认）/ 克莱因蓝 / 曜石警戒 / 天蓝 / 马尔斯绿 / 电光蓝 / 电光青 / 暗金勃艮第 / 纸墨经典，旧主题 id 自动迁移
- 离线内嵌 Archivo（400–800）与 JetBrains Mono 字体；标题、题干、统计数字改为粗重无衬线 Display 排版，字距收紧
- 色块化细节：侧边导航反色块高亮、3px 下划线模式标签、移动端底部 3px 色条、配对页三色条、卡片圆角 0.9rem
- 更新 9 套主题截图与 README / 使用说明

### v1.2.0
- 复习调度升级为**按题数间隔**（不按自然日）：答对后隔 4 → 10 → 20 → 35 → 55 → 80 题逐级拉长；答错立即重置到期；未到期提前重做不升级
- 智能复习改为到期队列：薄弱优先、超期题数优先，到期不足 20 题用新题补足；标签页显示「待复习」数量
- **错题回归重做**：一轮智能复习中，答错或到期的题自动排回队尾再次出现（单轮上限 40 题），小结显示回归重做次数
- 作答反馈新增题数间隔提示（下次复习：再答 N 题后 · 当前间隔 X 题）；掌握度改为间隔等级口径（已掌握 = 间隔 ≥ 35 题），旧记录自动兼容
- 统计页新增「复习计划（按题数间隔）」六档到期分布图；题数间隔调度单测 22 例（总测试 89）

### v1.1.0
- 界面改版为「纸墨书房」风格（去模板化）：衬线题干、印章式 Logo、下划线模式标签、细线分隔统计条、纸纹背景
- 新增 6 套可切换主题：宣纸墨韵 / 远山青 / 靛蓝书卷 / 豆沙护眼 / 夜读墨蓝 / 石墨夜（旧版 light/dark/auto 设置自动迁移）
- 新增「每日目标」：默认 20 题/天，统计页展示今日全题库合计进度、完成状态，电脑端可修改（`/api/today`）
- 题库详情新增「导出错题 Anki」：错题一键导出为 Anki 卡片 CSV
- 导入向导新增「跳过重复题」：追加/新建时按题干归一化比对目标题库与本批次重复并跳过（可取消）
- 修复模拟考试多选题连续快速点选可能互相覆盖的问题（改为函数式状态更新）
- 表单控件补充 name 属性，消除 Chrome 控制台可访问性提示
- 新增 AI 解析链路的 mock 服务测试（14 例），测试总数 58 → 73

### v1.0.0
- 首个版本：Electron 桌面主机 + 手机局域网瘦客户端、文档自动识别题库（PDF/DOCX/PPTX/TXT/MD/CSV）、AI 解析（可选）、六种练习模式、智能复习、模拟考试、学习统计、深色模式、JSON 备份

## 已知限制

- 扫描件 / 图片型 PDF 不支持（无 OCR，需先转文字型 PDF）
- 旧版 `.doc` / `.ppt` 请先另存为 `.docx` / `.pptx`
- 手机端需要与电脑端在同一局域网；局域网 HTTP 非安全上下文，不支持 Service Worker 离线缓存（只做断线队列补传与主屏幕图标）
- Android APK 为个人侧载包：使用调试密钥签名、未上架应用商店；APK 内暂不支持把 Anki / CSV / JSON 导出保存为手机文件（请在电脑端或手机浏览器中使用）；扫码连接需 APK 1.8.0+ 并授予相机权限（旧壳 1.7.0 热更新后不显示扫码入口，仍可手动地址 + 配对码或粘贴直达链接）；相册选码需 APK 1.10.0+（旧壳自动隐藏入口）；应用内自更新需 APK 1.9.0+（旧壳需手动装一次 1.9.0+），且安装新 APK 仍需用户在系统安装界面确认一次（Android 安全限制）；Android 17 设备需 APK 1.10.1+ 并授予「本地网络 / 附近设备」权限后才能连接电脑主机
- 热更新只覆盖 Web 前端（界面 / 交互逻辑），涉及原生壳（权限、插件、图标、SDK）的改动仍需重新安装 APK；桌面端自动更新依赖能访问 GitHub Releases，安装包未签名时 Windows 可能弹出 SmartScreen 提示
- 考试进行中刷新页面不会恢复当次考试状态

## License

[MIT](LICENSE)
