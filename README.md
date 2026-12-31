# 天耀 Tianyao

> **把世界连成一条线** —— 把「VPS 一键部署代理节点」与「本机代理客户端」装进同一个精致的 macOS 桌面应用。

[![Release](https://img.shields.io/github/v/release/tanghu55/tianyao?style=flat-square&color=5eead4)](https://github.com/tanghu55/tianyao/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%2011%2B-8b8cff?style=flat-square)](#下载安装)
[![License](https://img.shields.io/badge/license-MIT-fbbf77?style=flat-square)](LICENSE)

<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="天耀概览" width="880" />
</p>

天耀（Tianyao）基于 [sing-box](https://github.com/SagerNet/sing-box) 内核构建。填入 VPS 的 SSH 信息，应用会自动上传内核、生成 Reality 密钥与 TLS 证书、写入 systemd 守护服务、放行防火墙并验证上线 —— 一次部署同时生成 **VLESS Reality、VMess WebSocket、Trojan TLS、Shadowsocks 2022、Hysteria 2** 五种协议的节点；随后可在「代理节点」测速，在「概览」连接并切换路由模式，通过 macOS 系统代理或 TUN 虚拟网卡接管本机流量。全程无需手敲一行命令行。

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
- **实时监控**：打开「服务器」页后，应用会为每台服务器保持一条常驻 SSH 监控通道，约每 1 秒采样一次 CPU 使用率与各核心占用、负载、内存 / Swap、磁盘容量与读写 IO、网络吞吐与包速率、TCP 连接数、进程数、温度与最耗 CPU 的进程；卡片直接显示实时数值，详情页提供最近 4 分钟的 CPU / 内存 / 网络趋势图（悬停查看任意时刻）与实时进程表，断线后自动重连。
- **三网质量**：在服务器上后台持续向电信 / 联通 / 移动的探测点发送 ICMP（约每秒一轮、每轮 3 包），卡片以与资源占用条一致的三段分段质量条（电信蓝 / 联通珊瑚 / 移动浅金，按延迟 100–400 ms 与近 10 轮丢包率折算，越满质量越好）配合延迟与丢包数值实时显示，详情页显示延迟、抖动与近 10 轮丢包率，另有最近 4 分钟的三网延迟曲线；服务器不允许 ICMP 时明确标注而不是误报 100% 丢包。
- **流量统计**：显示默认网卡本次开机以来的累计收发流量；服务器装有并启用了 `vnstat` 时，额外显示今日、本月与累计流量（含统计起始日期），每 30 秒刷新、手动刷新时立即更新。
- **完整系统详情**：采集主机名、发行版与内核、架构、虚拟化与主机型号 / BIOS、处理器型号 / 主频 / 缓存 / 指令集、内存与缓冲明细、各挂载点与块设备、inode、公网出口 IP / 网关 / DNS / 网卡（MAC、MTU、IPv4 / IPv6）、监听端口及所属进程、内存占用最高的进程、SSH 用户与登录会话、防火墙、SELinux / AppArmor、软件包数量、是否需要重启、失败的 systemd 单元与天耀服务状态，并在监控期间定时刷新。
- **隧道环境兼容**：开启 TUN 全局接管时，若 SSH 经隧道握手失败，会自动改用物理网卡直连并记住该主机，刷新、重连与部署不再受代理链路影响。
- **凭据加密**：SSH 密码、私钥、口令与 sudo 密码使用 Electron `safeStorage`（macOS 钥匙串）加密后保存在本机，渲染层永远拿不到明文，日志中也会自动脱敏。
- **多机管理**：双列卡片展示各台服务器，点击名称或资源条打开详情，支持标签、备注、公网接入地址（NAT / 中转场景）与自定义节点名称。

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

- 部署成功后，所选协议的节点会自动加入「代理节点」。可按来源、协议和收藏筛选，也可以按延迟排序。线路图按节点名称绘制，位置仅供参考。
- **导入分享链接**：支持 `vless://`、`vmess://`、`trojan://`、`ss://`、`hy2://` / `hysteria2://` 分享链接，也支持整段 Base64 订阅内容、Clash / Mihomo YAML（`proxies` / `proxy-providers`）与 sing-box JSON 配置，自动去重并解析节点名称。
- **订阅管理**：添加订阅 URL，自动识别返回格式（分享链接列表 / Base64 / Clash YAML / sing-box JSON）；不同机场会按 User-Agent 返回不同格式时，天耀会以通用客户端标识拉取并在解析失败时自动换用其他标识重试；远程 `proxy-providers` 也会一并拉取。随时刷新、删除；刷新时保留节点的收藏与测速记录；暂不支持的协议（如 `tuic`、`anytls`）会跳过并在运行日志中注明。
- **真实延迟测速**：通过本地 sing-box 探测内核批量探测节点可达性与延迟，也可点击单个节点单独测速。
- **二维码分享**：为节点生成二维码与原始分享链接，方便导入手机或其他客户端。
- 收藏、重命名、删除、复制地址 / 链接等卡片操作一应俱全。

### 🧭 概览与连接控制

- **连接状态**　在「代理节点」导入线路或在「服务器」部署节点后，即可在概览中开启、断开连接，查看网络路径与本次连接时长。
- **流量监控**　查看实时下载、上传速率与会话累计流量。曲线可切换最近 1、5 或 15 分钟，悬停查看采样时间和速率。
- **连接详情**　查看活跃连接与目标主机，测试延迟、检测出口 IP，或复制本地代理地址和终端命令。
- **内置 sing-box 客户端**：在本机开启 HTTP + SOCKS5 混合代理端口（默认 `127.0.0.1:7890`，可改，仅监听本机）。
- **三种路由模式**：规则分流（国内域名直连、其余走代理）、全局代理、直连模式；运行中切换节点或模式会自动平滑重载内核。
- **出口 IP 检测**：经由当前代理访问外部服务，展示出口 IP、国家 / 地区与运营商，验证节点是否真正生效。
- **macOS 系统代理**由网络服务使用 SystemConfiguration 设置 HTTP、HTTPS 和 SOCKS 代理。退出或断开时尝试还原，保留用户后来改过的代理地址。
- **TUN 虚拟网卡**由网络服务创建。TCP 和 UDP 流量经本机认证通道转交普通用户内核。系统代理与 TUN 互斥。切换节点或分流模式只更新本地内核，不重新申请管理员授权。
- **TUN 下的 DNS 接管**：系统默认的 DHCP 解析器（通常是局域网路由器）不经过虚拟网卡，容易被旁路或污染。从 v1.0.19 开始，网络服务在开启 TUN 时临时把系统 DNS 设为 `8.8.8.8` 和 `1.1.1.1`，让查询进入虚拟网卡，由本机内核按当前路由模式解析；关闭 TUN、断开或退出时还原原设置，并保留你后来手动改过的 DNS。

### 🎨 体验与细节

- **石墨深色外观**　点击左上角的星球标志可收起或展开主导航。右上角可打开运行日志与命令面板。
- **界面偏好**　在「设置 → 通用与更新」中切换初照、熔金、冰川或紫兰强调色。点击「减弱动效」暂停粒子运动和数字滚动。
- **命令面板 `⌘K`**：快速跳转页面、连接节点、切换模式、开关系统代理 / TUN 模式、检查更新。
- **菜单栏图标**：显示代理状态，可快速连接 / 断开、打开主窗口、检查更新；关闭窗口可保留在菜单栏。
- **运行日志中心**：按级别 / 来源筛选、搜索、自动滚动、导出为文本文件、清空。
- **应用内更新**：新版本发布在 GitHub Releases，应用内检查、下载、校验并自动替换重启（详见下文）。

## 界面预览

以下为 macOS 应用实窗截图，节点、服务器和流量使用隔离样例数据。

| 概览 | 代理节点 |
| --- | --- |
| ![概览](docs/screenshots/dashboard.png) | ![代理节点](docs/screenshots/nodes.png) |
| **服务器** | **设置** |
| ![服务器](docs/screenshots/servers.png) | ![设置](docs/screenshots/settings.png) |

## 下载安装

已有用户可直接在天耀中检查更新。首次安装请从 [GitHub Releases](https://github.com/tanghu55/tianyao/releases/latest) 下载对应芯片的 DMG，打开镜像，把天耀拖入「应用程序」，再从 `/Applications/Tianyao.app` 启动。

使用本地代理端口无需安装服务。如需系统代理或 TUN，请到「设置 → 网络接管」点击「安装网络服务」，在系统弹窗中输入管理员密码授权一次，天耀会直接安装网络服务，不再经过 macOS 安装器。已安装 v1.0.19 网络服务的用户无需重复操作；旧版服务不含 TUN 下的 DNS 接管，升级方式见「网络服务与卸载」。

从 v1.0.18 开始，每个镜像只包含对应芯片的一份内核。应用内直接携带网络服务、启动配置和内核，不再打包安装器 PKG。安装时，天耀在受保护的系统目录中创建 root 专属副本，核对应用与服务签名证书一致、校验内核与服务的 SHA-256 后才启用服务。此副本会额外占用磁盘空间。

| 文件 | 说明 |
| --- | --- |
| `Tianyao-<版本>-arm64.dmg` | Apple Silicon（M 系列芯片）安装镜像 |
| `Tianyao-<版本>-x64.dmg` | Intel 芯片安装镜像 |
| `Tianyao-<版本>-{arm64,x64}.zip` | 应用压缩包（应用内自动更新使用） |
| `SHA256SUMS.txt` | 所有安装包的 SHA-256 摘要 |

**系统要求**：macOS 11.0 及以上。

### 网络服务与卸载

从 v1.0.17 开始，天耀使用自己的代码签名证书，未经 Apple 公证。macOS 默认不信任该证书，首次打开应用时可能提示开发者无法验证或阻止安装。请核对发布来源、文件 SHA-256 和证书指纹，无需把证书设为系统信任根。安装网络服务不再经过 macOS 安装器，因此不会被安装器以证书不受信任为由拒绝；应用会在授权后核对应用、网络服务与内核的签名证书一致，并校验内核、服务与启动配置的 SHA-256。

安装网络服务只需在「设置 → 网络接管」点击一次「安装网络服务」，在系统弹窗中输入管理员密码授权一次。天耀不会读取或保存管理员密码，授权由 macOS 处理；安装完成后不再需要管理员密码。

网络服务只支持开启本机代理、开启虚拟网卡和关闭接管。它不接收外部脚本、文件路径或节点配置。TUN 转发进程使用独立安装的内核，关闭时随网卡退出。应用断开控制连接时，服务尝试恢复系统代理和系统 DNS 设置。

从 v1.0.18 及更早版本安装的网络服务不包含 DNS 接管。升级到 v1.0.19 及更新版本后，请按下面的卸载步骤移除旧服务，再在「设置 → 网络接管」重新安装一次。

卸载时先在天耀中断开连接、确认代理已恢复并退出应用，再由管理员卸载网络服务。以下命令仅删除天耀的服务组件，应用与用户数据保留。旧版通过 PKG 安装的用户如仍残留安装回执，可再执行 `sudo pkgutil --forget com.tanghu55.tianyao.network`。

```bash
sudo launchctl bootout system/com.tanghu55.tianyao.network
sudo rm -f /Library/LaunchDaemons/com.tanghu55.tianyao.network.plist
sudo rm -f /Library/PrivilegedHelperTools/com.tanghu55.tianyao.network/{service,bridge,owner}
sudo rmdir /Library/PrivilegedHelperTools/com.tanghu55.tianyao.network
sudo rm -f /var/db/com.tanghu55.tianyao.network.plist /var/db/com.tanghu55.tianyao.network.dns.plist
```

## 快速开始

1. **添加 VPS**：打开「服务器」→「添加服务器」，填写名称、地址、SSH 端口、用户名与密码（或私钥）。点击「测试连接」确认 SSH 可达后保存。
2. **一键部署**：在服务器详情中点击「一键部署节点」，按需勾选协议、修改端口（默认 VLESS 443 / VMess 8080 / Trojan 8443 / Shadowsocks 8388 / Hysteria2 8443），点击「开始部署」。右侧终端会实时输出每一步执行结果，约 1–2 分钟完成。
3. **测速并连接**：进入「代理节点」点击「全部测速」查看各协议真实延迟；回到「概览」选择节点并点击「开启连接」。终端中即可使用代理：

   ```bash
   export https_proxy=http://127.0.0.1:7890 http_proxy=http://127.0.0.1:7890
   curl -I https://www.google.com
   ```

   或者在「概览」打开「系统代理」开关（让支持系统代理的 App 走代理），或打开「TUN 虚拟网卡」开关让整机 TCP / UDP 流量都被接管。两个开关互斥，首次使用前需安装网络服务。

## 应用内更新

点击窗口左下角版本号旁的「应用更新」，再点「检查更新」。使用 v1.0.10 时，可以按 `⌘K` 选择「检查应用更新」，也可以从「设置 → 通用与更新」进入。

天耀通过 **GitHub Releases** 获取更新。

1. **检查**：启动后自动（可选）或手动请求 `https://api.github.com/repos/tanghu55/tianyao/releases/latest`，比较版本号并展示更新说明。
2. **下载**：按当前芯片架构选择 `Tianyao-<版本>-<arm64|x64>.zip`，流式下载并实时显示进度；下载完成后与发布页 `SHA256SUMS.txt` 中对应安装包的 SHA-256 摘要比对，不一致则删除文件并报错（发布页未附带摘要文件时跳过比对并记录警告）。
3. **预检**。解压后核对版本号。从 v1.0.17 开始，更新器还会验证应用标识、资源完整性及签名证书。只有签名证书与当前应用完全一致时才会继续安装。
4. **安装**。将新应用暂存到目标目录旁的临时位置，等待天耀退出后替换 `.app` 并重新打开。替换失败时尝试回滚。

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
│  │ 概览     │ 代理节点   │ 服务器   │ 设置       │ 日志    │ 命令面板│           │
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
- TUN 开启期间，系统 DNS 被临时改为 `8.8.8.8` 和 `1.1.1.1`，查询被虚拟网卡截获后交给本机内核：规则模式下国内域名由本地 DNS（`223.5.5.5`）解析，其余域名经代理由远端 DoH（`1.1.1.1`）解析；全局模式全部经代理解析；直连模式全部由本地 DNS 解析。原 DNS 设置保存在仅 root 可读的 `/var/db/com.tanghu55.tianyao.network.dns.plist`，关闭 TUN 时还原并删除。

## 本地开发

**环境要求**：macOS 11+、Node.js 22+、npm 10+。打包与网络服务测试还需 Xcode Command Line Tools。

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
| `npm test` | 运行核心单元测试（链接生成 / 解析 / 各协议配置 + `sing-box check` + 实时监控与详情解析 + 网络服务安装脚本） |
| `npm run dist:mac` | 构建并打包 macOS arm64 的 zip + dmg 到 `release/` |
| `npm run release -- <版本>` | 完整发布流程（见下节） |

## 发布新版本

首次打包会运行 `npm run signing:init` 对应的初始化流程。它会在本机生成十年有效的自签证书，后续构建复用同一份证书。加密私钥 `release.p12` 与公开证书 `release.crt` 保存在 `~/Library/Application Support/Tianyao Signing/`，保护口令由登录钥匙串的 `com.tanghu55.tianyao.release-signing` 条目保管。请分别安全备份私钥和口令，切勿上传到仓库或 Release。

签名工具使用 [apple-codesign](https://github.com/indygreg/apple-platform-rs/releases/tag/apple-codesign%2F0.29.0) 的固定版本，下载后校验压缩包与可执行文件摘要。应用、辅助进程、内核、网络服务和 DMG 使用同一张证书。ZIP 内的应用也有签名。打包后运行 `node scripts/run-unit.mjs scripts/test-signature.ts` 验证更新器。

如果更换签名证书，旧版更新器和已签名的网络服务都会拒绝新证书。请核对新的证书指纹，按上面的卸载步骤移除旧服务，再通过 DMG 安装新应用并从设置中重装服务。自行编译的版本使用独立证书。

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
│   ├── network-install.sh     网络服务 root 安装脚本模板（构建时写入应用）
│   ├── release.mjs            发布脚本
│   ├── run-unit.mjs           用 esbuild 打包并运行 TS 测试入口
│   ├── test-core.ts           核心单元测试（211 项断言）
│   └── test-network-install.ts 网络服务安装脚本与授权流程单元测试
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
│   │       ├── ssh-fallback.ts  TUN 下 SSH 经物理网卡直连的回退判断
│   │       ├── monitor.ts     实时采样脚本、三网探测、流量统计、完整详情采集脚本与解析
│   │       ├── server-monitor.ts 常驻 SSH 实时监控（采样、重连、延迟探测）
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
│           ├── pages/         概览 / 节点 / 服务器 / 设置 / 日志
│           ├── components/    通用 UI、弹窗、部署向导、欢迎页、更新弹窗、实时趋势图与服务器详情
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

**Q：系统代理和 TUN 需要每次输密码吗？**
从 v1.0.16 开始，管理员验证只用于安装网络服务。安装时在系统弹窗中输入一次管理员密码即可，天耀不读取也不保存密码。服务安装后，在同一账户下启动天耀、开关系统代理或 TUN、切换节点和路由模式均不再请求管理员密码。服务由 macOS 的 launchd 管理，重启后仍可用。如果后台项目被禁用，请在系统设置中检查天耀的运行权限。

**Q：安装后仍然提示网络服务不可用怎么办？**
确认打开的是 `/Applications/Tianyao.app`，并使用安装服务时登录的用户。如果尚未安装服务，在「设置 → 网络接管」补装。如果服务已经安装，请检查系统的后台项目权限。普通用户内核不再尝试创建虚拟网卡，系统服务启动失败时仍能使用本地代理端口。

**Q：应用内更新提示无法安装？**
A：请确认天耀位于「应用程序」文件夹，且当前账号可以写入该目录；开发模式运行或从只读位置启动时只能下载，无法自动替换。若安装后新版本启动异常，更新脚本会自动回滚到旧版本。

**Q：删除服务器会卸载远端服务吗？**
A：不会自动卸载。请先在服务器详情点击「卸载节点」清理远端的 `tianyao.service`、内核与 `/etc/tianyao`，再移除服务器记录。

## 已知限制

- 安装包没有 Developer ID 签名和 Apple 公证，macOS 可能阻止安装。
- 仅支持使用 `systemd` 的 Linux 发行版（Ubuntu / Debian / CentOS / Rocky / Alma / Fedora 等）与 `x86_64` / `arm64` 架构，暂不支持 Alpine / OpenWrt 等非 systemd 系统。
- 规则分流使用内置的常见国内域名后缀列表，暂不提供自定义规则编辑。
- 天耀不读取或保存管理员密码。网络服务检查安装账户、当前控制台用户和客户端进程路径。从 v1.0.17 开始，服务还会核对客户端的应用标识和签名证书。如需为 v1.0.16 的服务启用签名检查，请按上文卸载旧服务后从设置中重新安装。
- 系统代理仅支持 HTTP / HTTPS / SOCKS 代理协议，不包含 PAC 自动配置模式。
- 网络服务依赖 macOS 后台项目，受设备管理策略限制的电脑可能无法使用。TUN 下的「直连模式」仍会创建虚拟网卡，所有流量直连。
- TUN 模式会接管整机网络：开启期间局域网访问与本机服务对外暴露的访问同样经过虚拟网卡，如遇内网访问异常可先关闭 TUN 再排查。
- TUN 开启期间系统 DNS 会被临时替换为 `8.8.8.8` / `1.1.1.1` 并随 TUN 关闭还原；若同时使用其他 VPN 或会改写 DNS 的软件，双方可能互相覆盖设置。使用「自定义 DNS」类工具时请留意。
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
