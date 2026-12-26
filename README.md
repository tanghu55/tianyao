# 天耀 Tianyao

> **把世界连成一条线** —— 把「VPS 一键部署代理节点」与「本机代理客户端」装进同一个精致的 macOS 桌面应用。

[![Release](https://img.shields.io/github/v/release/tanghu55/tianyao?style=flat-square&color=5eead4)](https://github.com/tanghu55/tianyao/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%2011%2B-8b8cff?style=flat-square)](#下载安装)
[![License](https://img.shields.io/badge/license-MIT-fbbf77?style=flat-square)](LICENSE)

<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="天耀仪表盘" width="880" />
</p>

天耀（Tianyao）基于 [sing-box](https://github.com/SagerNet/sing-box) 内核构建。填入 VPS 的 SSH 信息，应用会自动上传内核、生成 Reality 密钥与 TLS 证书、写入 systemd 守护服务、放行防火墙并验证上线 —— 一次部署同时生成 **VLESS Reality、VMess WebSocket、Trojan TLS、Shadowsocks 2022、Hysteria 2** 五种协议的节点；随后在仪表盘或连接控制台一键测速、连接、切换路由模式，通过 macOS 系统代理或 TUN 虚拟网卡接管本机流量。全程无需手敲一行命令行。

## 目录

- [功能特性](#功能特性)
- [界面预览](#界面预览)
- [下载安装](#下载安装)
- [快速开始](#快速开始)
- [应用内更新](#应用内更新)
- [工作原理](#工作原理)
- [本地开发](#本地开发)
- [发布新版本](#发布新版本)
- [项目结构](#项目结构)
- [安全与隐私](#安全与隐私)
- [常见问题](#常见问题)
- [已知限制](#已知限制)
- [技术栈与致谢](#技术栈与致谢)

## 功能特性

### 🖥 VPS 服务器管理

- **SSH 连接**：支持密码认证与私钥认证（可带口令），以及非 root 账号的 `sudo` 提权部署；连接后自动记录主机密钥指纹与 SSH 延迟。
- **系统巡检**：读取发行版、内核、CPU 型号 / 核心数、内存、磁盘、负载、运行时间，并以分栏资源条对比 CPU 负载、内存与磁盘占用。
- **凭据加密**：SSH 密码、私钥、口令与 sudo 密码使用 Electron `safeStorage`（macOS 钥匙串）加密后保存在本机，渲染层永远拿不到明文，日志中也会自动脱敏。
- **多机管理**：左侧卡片式列表 + 右侧详情面板，支持标签、备注、公网接入地址（NAT / 中转场景）与自定义节点名称。

### 🚀 一键部署五种协议

| 协议 | 传输 | 说明 |
| --- | --- | --- |
| **VLESS · Reality** | TCP | XTLS Vision 流控 + Reality，借用大站真实 TLS 握手，低开销、抗探测 |
| **VMess · WebSocket** | TCP | WebSocket 传输，自定义路径，便于经由反代或 CDN 转发 |
| **Trojan · TLS** | TCP | 标准 TLS 隧道，自动签发自签证书（120 个月有效），开箱即用 |
| **Shadowsocks 2022** | TCP + UDP | AEAD-2022 三种加密方式自动生成合规密钥 |
| **Hysteria 2** | UDP | 基于 QUIC，在丢包与高延迟链路上表现强劲 |

- **7 步可视化部署**：连接服务器 → 检测系统环境 → 准备 sing-box 内核 → 生成配置与证书 → 上传节点文件 → 写入 systemd 并启动 → 验证运行状态，带实时进度与滚动日志终端。
- **自动适配架构**：自动识别远端 `x86_64` / `aarch64`，下载对应的 Linux 内核并做 **SHA-256 校验**。
- **端口占用预检**：部署前扫描远端监听端口，若与服务器上已有业务（nginx、其他代理等）冲突会明确提示更换端口，不会影响现有服务。
- **安全安装**：配置先经 `sing-box check` 校验再替换；写入 `tianyao.service`（`Restart=always`、开机自启）；启动失败自动回滚到上一份可用配置；`ufw` / `firewalld` 处于启用状态时自动放行节点端口。
- **日常运维**：重新部署（保留凭据材料，节点链接不变）、重启服务、查看 `journalctl` 服务日志、一键卸载（清理服务、二进制与 `/etc/tianyao`）。

### 🌐 代理节点资产

- 部署成功自动生成 5 个节点并加入节点页，按「自建节点 / 订阅节点 / 手动导入」分组展示，节点按协议、收藏、延迟与操作列对齐排布。
- **导入分享链接**：支持 `vless://`、`vmess://`、`trojan://`、`ss://`、`hy2://` / `hysteria2://` 分享链接，也支持整段 Base64 订阅内容、Clash / Mihomo YAML（`proxies` / `proxy-providers`）与 sing-box JSON 配置，自动去重并解析节点名称。
- **订阅管理**：添加订阅 URL，自动识别返回格式（分享链接列表 / Base64 / Clash YAML / sing-box JSON）；不同机场会按 User-Agent 返回不同格式时，天耀会以通用客户端标识拉取并在解析失败时自动换用其他标识重试；远程 `proxy-providers` 也会一并拉取。随时刷新、删除；刷新时保留节点的收藏与测速记录；暂不支持的协议（如 `tuic`、`anytls`）会跳过并在运行日志中注明。
- **真实延迟测速**：通过本地 sing-box 探测内核批量探测节点可达性与延迟，也可点击单个节点单独测速。
- **二维码分享**：为节点生成二维码与原始分享链接，方便导入手机或其他客户端。
- 收藏、重命名、删除、复制地址 / 链接等卡片操作一应俱全。

### 🧭 仪表盘（客户端首页）

- **连接状态**　首次使用时可导入节点或添加 VPS。已有节点时，选择节点并点击「连接代理」，运行后可查看本次连接时长。
- **流量监控**　查看下载和上传速率、节点延迟、会话累计流量。曲线覆盖最近一分钟，悬停可读出采样时间和速率。
- **代理控制**　切换规则、全局或直连模式，查看混合端口。连接后可开关系统代理和 TUN 虚拟网卡。
- **网络资源**　查看节点和 VPS 数量，快速连接常用节点，点击「活跃连接」查看目标主机和流量。最近动态可跳转到完整日志。

[仪表盘设计与验收记录](docs/dashboard-design.md)

### ⚡ 连接控制台（本机代理客户端）

- **内置 sing-box 客户端**：在本机开启 HTTP + SOCKS5 混合代理端口（默认 `127.0.0.1:7890`，可改，仅监听本机）。
- **三种路由模式**：规则分流（国内域名直连、其余走代理）、全局代理、直连模式；运行中切换节点或模式会自动平滑重载内核。
- **实时可观测**：60 秒上传 / 下载速率曲线、会话累计流量、活跃连接列表（目标主机、端口、网络类型、规则、流量）。
- **出口 IP 检测**：经由当前代理访问外部服务，展示出口 IP、国家 / 地区与运营商，验证节点是否真正生效。
- **macOS 系统代理**：一键将所有网络服务的 HTTP / HTTPS / SOCKS 代理指向本机端口；断开连接或退出天耀时自动恢复原始设置；异常退出后下次启动会检测并提示一键恢复。设置过程通过系统管理员授权完成，无需手动输入命令。
- **TUN 模式（虚拟网卡）**：以 root 身份运行内置 sing-box 并创建 `utun` 虚拟网卡（`auto_route` 接管默认路由、`auto_detect_interface` 绑定物理网卡防回环、DNS 劫持），不识别系统代理的 App、游戏与命令行工具也会走代理。开启时弹出一次管理员授权；之后切换节点或路由模式由守护脚本热重启内核，无需重复输入密码；关闭、断开、退出应用或应用异常退出后内核都会自动结束并回收网卡与路由。与系统代理互斥：开启 TUN 会在同一次授权中自动还原系统代理，反之开启系统代理会自动关闭 TUN。

### 🎨 体验与细节

- **「初照 / DAYBREAK」设计语言**：瓷白（浅色）与石墨（深色）两套外观跟随系统自动切换；信号橙是唯一的强调色，只用于主操作与关键读数；SF Pro / 苹方 / SF Mono 的字体层级、细线分隔与可折叠侧边栏，替代了传统的卡片堆叠。
- **四套主题色**：初照、熔金、冰川、紫兰，即时切换并同步到主按钮、选中态与强调标记；流量图表固定使用橙 / 钢蓝双色，并分别为浅色与深色背景校准对比度。
- **各司其职的页面**：仪表盘一屏呈现会话读数、实时流量与代理控制；服务器页以分栏资源条对比 CPU / 内存 / 磁盘；节点库按协议、收藏、延迟、操作列对齐；运行日志与部署终端始终是碳黑终端底色。
- **命令面板 `⌘K`**：快速跳转页面、连接节点、切换模式、开关系统代理 / TUN 模式、检查更新。
- **菜单栏图标**：显示代理状态，可快速连接 / 断开、打开主窗口、检查更新；关闭窗口可保留在菜单栏。
- **运行日志中心**：按级别 / 来源筛选、搜索、自动滚动、导出为文本文件、清空。
- **应用内更新**：新版本发布在 GitHub Releases，应用内检查、下载、校验并自动替换重启（详见下文）。

## 界面预览

| 欢迎页 | VPS 服务器 |
| --- | --- |
| ![欢迎页](docs/screenshots/welcome.png) | ![VPS 服务器](docs/screenshots/servers.png) |

| 添加服务器 | 命令面板 ⌘K |
| --- | --- |
| ![添加服务器](docs/screenshots/server-form.png) | ![命令面板](docs/screenshots/command-palette.png) |

| 代理节点 | 连接控制台 |
| --- | --- |
| ![代理节点](docs/screenshots/nodes.png) | ![连接控制台](docs/screenshots/client.png) |

| 运行日志 | 设置与主题 |
| --- | --- |
| ![运行日志](docs/screenshots/logs.png) | ![设置](docs/screenshots/settings.png) |

| 应用内更新 | 深色外观（跟随系统） |
| --- | --- |
| ![更新](docs/screenshots/update.png) | ![深色外观](docs/screenshots/dark.png) |

## 下载安装

前往 [GitHub Releases](https://github.com/tanghu55/tianyao/releases) 下载最新版本：

| 文件 | 说明 |
| --- | --- |
| `Tianyao-<版本>-arm64.dmg` | Apple Silicon（M 系列芯片）安装镜像 |
| `Tianyao-<版本>-x64.dmg` | Intel 芯片安装镜像 |
| `Tianyao-<版本>-arm64.zip` | 应用压缩包（应用内自动更新使用） |
| `SHA256SUMS.txt` | 所有安装包的 SHA-256 摘要 |

**系统要求**：macOS 11.0 及以上。

### 首次打开被拦截怎么办？

天耀目前是**未签名的开源应用**（没有 Apple 开发者公证），macOS Gatekeeper 首次打开时可能提示「无法验证开发者」或「已损坏」。任选其一：

1. 打开「系统设置 → 隐私与安全性」，在底部找到被拦截的提示，点击 **仍要打开**；
2. 或在终端执行以下命令移除隔离属性：

```bash
xattr -dr com.apple.quarantine /Applications/Tianyao.app
```

> 将天耀拖入「应用程序」文件夹后再打开；应用内自动更新也要求应用位于「应用程序」等可写位置。

## 快速开始

1. **添加 VPS**：打开「VPS 服务器」→「添加第一台 VPS」，填写名称、地址、SSH 端口、用户名与密码（或私钥）。点击「测试连接」确认 SSH 可达后保存。
2. **一键部署**：在服务器详情中点击「一键部署节点」，按需勾选协议、修改端口（默认 VLESS 443 / VMess 8080 / Trojan 8443 / Shadowsocks 8388 / Hysteria2 8443），点击「开始部署」。右侧终端会实时输出每一步执行结果，约 1–2 分钟完成。
3. **测速并连接**：进入「代理节点」点击「全部测速」查看各协议真实延迟；回到「仪表盘」选择节点并点击「连接代理」，也可在「连接控制台」启动代理。终端中即可使用代理：

   ```bash
   export https_proxy=http://127.0.0.1:7890 http_proxy=http://127.0.0.1:7890
   curl -I https://www.google.com
   ```

   或者在控制台打开「macOS 系统代理」开关（让支持系统代理的 App 走代理），或打开「TUN 模式 · 虚拟网卡」开关让整机 TCP / UDP 流量都被接管（两者都会弹出管理员授权窗口，且互斥）。

## 应用内更新

天耀没有使用 `electron-updater`，而是实现了一套面向 **GitHub Releases** 的精简更新器，适配未签名应用：

1. **检查**：启动后自动（可选）或手动请求 `https://api.github.com/repos/tanghu55/tianyao/releases/latest`，比较版本号并展示更新说明。
2. **下载**：按当前芯片架构选择 `Tianyao-<版本>-<arm64|x64>.zip`，流式下载并实时显示进度；下载完成后与发布页 `SHA256SUMS.txt` 中对应安装包的 SHA-256 摘要比对，不一致则删除文件并报错（发布页未附带摘要文件时跳过比对并记录警告）。
3. **预检**：解压至临时目录，用 `plutil` 校验应用包版本号确实为新版本。
4. **安装**：将新应用暂存到目标目录旁的临时位置，由后台脚本等待天耀退出后原子替换 `.app`、清除隔离属性并重新打开；若替换失败则自动回滚到旧版本。

**使用提示**

- 自动安装需要天耀位于 `/Applications` 等可写目录；若当前用户对目标目录没有写权限，会通过 macOS 管理员授权完成替换。
- 安装时应用会短暂退出并重新打开，正在运行的代理连接会随之断开。
- 也可以从发布页手动下载 DMG / ZIP 覆盖安装。

**开发 / 测试用环境变量**

| 变量 | 作用 |
| --- | --- |
| `TIANYAO_UPDATE_FEED` | 覆盖更新源：支持 `https://…` 地址（GitHub Releases API 格式的 JSON）或本地 JSON 文件路径（本地文件仅用于检查更新，下载仍由其中的资源 URL 决定） |
| `TIANYAO_UPDATE_TARGET_APP` | 指定安装时要替换的目标 `.app` 路径（默认当前应用） |
| `TIANYAO_UPDATE_TMPDIR` | 指定更新临时目录 |
| `TIANYAO_USER_DATA` | 指定隔离的数据目录（自动化测试用） |

## 工作原理

```
┌──────────────────────────── 天耀 Tianyao（Electron） ────────────────────────────┐
│                                                                                │
│  Renderer (React 19 + TypeScript)                                              │
│  ┌──────────┬───────────┬──────────┬────────────┬────────┬─────────┐           │
│  │ 仪表盘   │ VPS 服务器 │ 代理节点 │ 连接控制台 │ 运行日志│ 设置    │           │
│  └──────────┴───────────┴──────────┴────────────┴────────┴─────────┘           │
│                              │ contextBridge IPC（类型安全、错误统一封装）        │
│  Main Process (Node.js)      ▼                                                 │
│  ┌──────────────────────────────────────────────────────────────────────┐      │
│  │ AppCore                                                              │      │
│  │  ├─ Store：状态持久化 + safeStorage 凭据加密                          │      │
│  │  ├─ SSH：参数化远程命令、SFTP 上传、主机指纹                           │      │
│  │  ├─ 部署器：端口预检 → 配置生成 → 安装脚本（systemd / 回滚 / 防火墙）    │      │
│  │  ├─ 配置生成器：服务端 / 客户端 / 探测内核配置（sing-box 1.14）          │      │
│  │  ├─ 链接解析：vless / vmess / trojan / ss / hy2 分享链接                │      │
│  │  ├─ 代理运行时：本地 sing-box 进程、Clash API、流量 WebSocket、系统代理   │      │
│  │  └─ 更新器：GitHub Releases → 下载校验 → 替换重启                        │      │
│  └──────────────────────────────────────────────────────────────────────┘      │
│            │ Clash API / 流量 WS              │ SSH / SFTP                      │
│            ▼                                  ▼                                 │
│     本机 sing-box 客户端                 远程 VPS（Linux）                       │
│     127.0.0.1:7890 混合端口              tianyao.service → sing-box 服务端      │
│     系统代理 → 127.0.0.1:7890            /etc/tianyao/{config.json,cert.pem}   │
└────────────────────────────────────────────────────────────────────────────────┘
```

- 本机代理内核与远程服务端内核均为固定版本的 **sing-box 1.14.11**，二进制摘要固定写入 `src/shared/constants.ts` 并在下载时校验。
- 延迟测速通过一个临时 sing-box 探测进程 + Clash API `/proxies/<tag>/delay` 完成，测的是真实端到端可用性而非 TCP 握手。
- 规则模式内置常见国内域名后缀直连列表，境外域名走代理并由远端 DNS 解析。

## 本地开发

**环境要求**：macOS 11+、Node.js 22+、npm 10+。

```bash
# 1. 安装依赖
npm install

# 2. 下载并校验 sing-box 内核（darwin + linux，共 4 个目标；已存在则跳过）
npm run cores

# 3. 生成图标与安装包资源（build/icon.icns、resources/tray、build/dmg-bg.png）
npm run icons

# 4. 启动开发模式（electron-vite HMR）
npm run dev
```

常用脚本：

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 开发模式启动 |
| `npm run build` | 构建 main / preload / renderer 到 `out/` |
| `npm run typecheck` | 分别对 Node 与 Web 两个 tsconfig 做类型检查 |
| `npm test` | 运行核心单元测试（链接生成 / 解析 / 各协议配置 + `sing-box check`） |
| `npm run dist:mac` | 构建并打包 macOS arm64 的 zip + dmg 到 `release/` |
| `npm run release -- <版本>` | 完整发布流程（见下节） |

## 发布新版本

发布脚本 `scripts/release.mjs` 串起了版本号更新、构建、打包、校验和与 GitHub Release：

```bash
# 本地构建（不发布）
node scripts/release.mjs 1.0.1 --notes "新增：…；修复：…"

# 推送并发布到 GitHub（需要已登录 gh CLI 且是仓库协作者）
node scripts/release.mjs 1.0.1 --notes-file release-notes.md --publish
```

脚本会：

1. 更新 `package.json` 与 `package-lock.json` 的版本号；
2. 执行 `electron-vite build` 与 `electron-builder --mac --arm64 --x64 --publish never`，产出 `Tianyao-<版本>-{arm64,x64}.{dmg,zip}`；
3. 生成 `release/SHA256SUMS.txt` 与发布说明（含安装说明与校验和）；
4. `--publish` 时提交版本号变更（`chore(release): v<版本>`）、创建并推送 `v<版本>` 标签，通过 `gh release create` 创建 Release 并上传 DMG、ZIP、`SHA256SUMS.txt`。

> 发布前请先提交其余工作区改动（脚本只会提交 `package.json` 与 `package-lock.json` 的版本号变更）；应用内更新读取的是仓库的 **Latest Release**。版本号比较遵循 semver：客户端只会提示比当前版本更新的 Release。

## 项目结构

```
├── build/                     应用图标、DMG 背景等打包资源（由 npm run icons 生成）
├── design/                    品牌识别与设计规范「初照 / DAYBREAK」（标志、图标、配色、组件）
├── docs/screenshots/          README 截图
├── resources/
│   ├── bin/                   sing-box 内核（darwin-arm64/amd64 随应用打包，linux 内核部署时上传）
│   └── tray/                  macOS 菜单栏模板图标
├── scripts/
│   ├── build-icons.mjs        生成图标 / 托盘 / DMG 背景
│   ├── fetch-cores.mjs        下载并校验 sing-box 内核
│   ├── release.mjs            发布脚本
│   ├── run-unit.mjs           用 esbuild 打包并运行 TS 测试入口
│   └── test-core.ts           核心单元测试（117 项断言）
├── src/
│   ├── shared/                主进程与渲染层共享的类型、常量与 IPC API 约定
│   ├── preload/               contextBridge 安全桥接
│   ├── main/
│   │   ├── core.ts            AppCore：业务编排与状态事件
│   │   ├── ipc.ts              IPC 路由与统一结果封装
│   │   ├── index.ts           窗口、菜单、托盘、生命周期
│   │   └── services/
│   │       ├── store.ts       持久化 + safeStorage 加密
│   │       ├── logger.ts      日志环形缓冲
│   │       ├── ssh.ts         SSH / SFTP 会话
│   │       ├── singbox.ts     内核管理、密钥生成、进程封装
│   │       ├── configs.ts     sing-box 服务端 / 客户端 / 探测配置生成
│   │       ├── links.ts       分享链接解析与生成
│   │       ├── remote.ts      远程部署、回滚、卸载、重启、日志
│   │       ├── proxy.ts       本机代理运行时、流量统计、系统代理
│   │       └── updater.ts     GitHub Releases 应用内更新
│   └── renderer/
│       └── src/
│           ├── App.tsx        应用外壳、状态订阅、命令面板
│           ├── context.tsx    AppCtx 全局上下文
│           ├── pages/         仪表盘 / 服务器 / 节点 / 连接控制台 / 日志 / 设置
│           ├── components/    通用 UI、弹窗、部署向导、欢迎页、更新弹窗
│           └── styles/        设计令牌与各页面样式
├── electron.vite.config.ts
├── electron-builder.yml
└── package.json
```

## 安全与隐私

- **本地优先**：服务器信息、节点、订阅、设置与日志全部保存在本机 `~/Library/Application Support/Tianyao`，不会上传到任何天耀服务器（项目本身也没有后端）。
- **凭据加密**：SSH 密码、私钥、口令、sudo 密码、Reality 私钥经 Electron `safeStorage`（macOS 钥匙串）加密后写入磁盘；渲染层只会拿到「是否已保存」的布尔值；错误信息与日志会屏蔽密码。
- **最小权限**：部署脚本仅写入 `/usr/local/bin/tianyao-sing-box`、`/etc/tianyao`、`/etc/systemd/system/tianyao.service`；若 `ufw` / `firewalld` 已启用，只会放行被勾选的节点端口。
- **完整性校验**：sing-box 二进制与更新包均校验 SHA-256；部署时先 `sing-box check` 再替换线上配置，失败自动回滚。
- **渲染层隔离**：`contextIsolation` 开启、`nodeIntegration` 关闭、启用 CSP、限制外链仅能以 `https://` 在系统浏览器打开。
- **系统代理可恢复**：修改前备份各网络服务的原始代理状态，断开 / 退出 / 异常恢复时还原。
- **证书说明**：Trojan 与 Hysteria 2 使用部署时自动签发的自签证书，天耀客户端内置信任该节点；其他客户端导入节点时请开启「允许不安全证书」或改用 Realm / 自有域名证书。

## 常见问题

**Q：部署时提示「端口被占用」？**
A：说明目标端口已被服务器上的其他服务监听（如已有的 nginx、其他代理面板）。在部署窗口中为对应协议更换端口后重试即可；天耀不会停止或修改服务器上的其他服务。另外请确认云厂商安全组已放行对应 TCP / UDP 端口。

**Q：非 root 账号可以部署吗？**
A：可以。SSH 用户需要有 `sudo` 权限；请在服务器设置中填写「sudo 密码」（与登录密码不同时），部署时会自动通过 `sudo` 提权。

**Q：Hysteria 2 或 Shadowsocks 的 UDP 不通？**
A：Hysteria 2 完全基于 UDP，请确保云厂商安全组、防火墙都放行了该 UDP 端口，且本地网络未封锁 UDP。

**Q：开启「macOS 系统代理」或「TUN 模式」时弹出密码框？**
A：修改系统网络代理、创建虚拟网卡并以 root 运行内核都需要管理员权限，这是 macOS 的正常授权提示。取消授权不会修改任何系统设置，代理保持原来的普通连接；断开代理或退出天耀时会自动结束内核并恢复系统代理。

**Q：TUN 模式开启后切换节点 / 模式会再次要求输入密码吗？**
A：不会。开启 TUN 时启动的 root 守护脚本负责托管内核，切换节点、切换路由模式或修改节点都只是重写配置后让守护脚本重启内核（热重载），不再弹出授权窗口。只有点击「连接」重新开启 TUN 时才需要再次授权。想确认 TUN 是否生效，可在终端执行 `curl -s https://ipwho.is/`（不加 `-x` 代理参数），出口 IP 应显示为节点 IP。

**Q：应用内更新提示无法安装？**
A：请确认天耀位于「应用程序」文件夹，且当前账号可以写入该目录；开发模式运行或从只读位置启动时只能下载，无法自动替换。若安装后新版本启动异常，更新脚本会自动回滚到旧版本。

**Q：删除服务器会卸载远端服务吗？**
A：不会自动卸载。请先在服务器详情点击「卸载节点」清理远端的 `tianyao.service`、内核与 `/etc/tianyao`，再移除服务器记录。

## 已知限制

- 安装包未签名、未公证，首次打开需按上文手动放行；暂不支持自动签名。
- 仅支持使用 `systemd` 的 Linux 发行版（Ubuntu / Debian / CentOS / Rocky / Alma / Fedora 等）与 `x86_64` / `arm64` 架构，暂不支持 Alpine / OpenWrt 等非 systemd 系统。
- 规则分流使用内置的常见国内域名后缀列表，暂不提供自定义规则编辑。
- macOS 系统代理与 TUN 模式均依赖系统管理员授权弹窗，未做静默提权（未签名应用无法安装特权助手）。
- 系统代理仅支持 HTTP / HTTPS / SOCKS 代理协议，不包含 PAC 自动配置模式。
- TUN 模式目前仅支持 macOS；开启时需在系统弹窗中输入一次管理员密码，关闭 TUN 不需要再次授权。TUN 模式下「直连模式」仍会创建虚拟网卡，只是所有流量直连。
- TUN 模式会接管整机网络：开启期间局域网访问与本机服务对外暴露的访问同样经过虚拟网卡，如遇内网访问异常可先关闭 TUN 再排查。
- 订阅与导入支持 VLESS、VMess、Trojan、Shadowsocks、Hysteria2 五种协议及 WS / gRPC / HTTP / HTTPUpgrade 传输；`tuic`、`anytls`、`hysteria`（v1）、`ssr`、带插件的 Shadowsocks 等节点暂不支持，会被自动跳过并在运行日志中注明。

## 技术栈与致谢

- [Electron](https://www.electronjs.org/) 45 · [electron-vite](https://electron-vite.org/) · [electron-builder](https://www.electron.build/)
- [React](https://react.dev/) 19 · [TypeScript](https://www.typescriptlang.org/) · [Vite](https://vite.dev/) · [lucide-react](https://lucide.dev/)
- [sing-box](https://github.com/SagerNet/sing-box) 1.14.11（内核，GPLv3）— 感谢 SagerNet 团队
- [ssh2](https://github.com/mscdex/ssh2) · [ws](https://github.com/websockets/ws) · [qrcode](https://github.com/soldair/node-qrcode) · [@resvg/resvg-js](https://github.com/thx/resvg-js)

## 免责声明

本项目仅供学习、研究与个人网络管理用途。请遵守你所在国家或地区的法律法规以及所使用服务器的服务条款，不得用于任何违法违规用途。因使用本软件产生的一切后果由使用者自行承担。

## License

[MIT](LICENSE) © 2026 tanghu55
