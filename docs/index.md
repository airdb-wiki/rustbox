---
title: 项目定位与生态全景
description: RustBox — 安全、稳定、可定制的纯 Rust 单二进制用户态底座，139 个内置工具，面向 AI Agent 沙箱、极简云原生容器与独立 IoT Linux
---

**RustBox** 是由 **AIRDB®** 开源、用 Rust（Edition 2024）构建的 BusyBox 风格多调用单静态二进制（multi-call binary）用户态底座。它面向 **AI Agent / 云端代码沙箱**、**64 MB 极低内存 MicroVM**、**极简可裁剪容器镜像**、**Kubernetes 现场排障** 以及未来的 **独立嵌入式 / IoT Linux 操作系统**，将 7 大可裁剪子系统（默认 **139 个 applets**）整合进一个 `FROM scratch` 零外部依赖的可执行文件中。

> **核心理念：安全 · 极简 · 生产可用**
> 内存安全单二进制（`/bin/bash` 仅 7.2 MB RSS、`ps` 仅 3.2 MB RSS）+ **64 MB 内存实测跑通 APT 与 Nginx** + **纯 Rust OpenPGP 验签与 Symlink-Slip 防护** + **无 systemd 依赖的 `systemctl`** + **毫秒级 `command-not-found`**。

## 为什么选择 RustBox？

| 维度 | RustBox (`FROM scratch`) | BusyBox / Alpine | Debian Slim | Distroless |
| --- | --- | --- | --- | --- |
| **用户态实现** | **纯 Rust 静态单二进制**（内存安全，musl 零外部依赖） | C / musl | C / glibc（数百零散文件） | 无 Shell / 无工具 |
| **开箱内置工具** | **139 个 applets**：`uutils` Coreutils + `brush` Bash + `grep`/`sed` + `tar`/`gzip`/`gunzip`/`zcat` + `find`/`xargs`/`ps`/`free`/`which`/`clear` + **免 PAM `su`** | BusyBox ash + 精简命令 | GNU Coreutils + dash/bash | 无 |
| **低内存表现** | **64 MB RAM 完整跑通 `apt install nginx` + `systemctl`**（APT 峰值内存 `< 2 MB`） | 极低 | 较高 | 极低 |
| **软件包与安全** | 原生兼容 **Debian `.deb` / HTTPS APT 源**、**纯 Rust OpenPGP v4 验签（`ring`）**、`Acquire-By-Hash`、防路径穿越与 Symlink-Slip、**毫秒级 `command-not-found`** | Alpine `apk` | Debian `apt` | 无 |
| **非特权容器 `systemctl`** | **原生支持**（直接解析 `.service` 单元，含进程树、内存峰值、CPU 与日志） | 不支持 | 报 `not booted with systemd` | 不支持 |
| **可观测与开发体验** | 预置 CA 根证书、内嵌编译时间戳 `rustbox -v` & `/etc/os-release`、内置可编程 Tab 补全、显式 OOM cgroup 报错、内置 `install-latest-{go,mise}.sh` | 需手动配置 | 需手动配置 | 无 |
| **模块化裁剪** | 7 大 Cargo feature flags 自由组合（0 warning） | Kconfig 编译裁剪 | 手动精简包 | 预置固定变体 |

## 生态定位与子系统全景

```mermaid title="RustBox 单静态二进制生态全景" caption="默认 139 个 applets 统一编译为 /bin/rustbox，零外部 libc / OS 层依赖"
flowchart TB
    subgraph Bin["/bin/rustbox（静态 musl 单二进制 · FROM scratch）"]
        DISP["多调用分发器<br/>--invoke-bundled / argv[0] / -v / 子命令"]

        subgraph Sub["七大可裁剪子系统（Cargo Features）"]
            CU["coreutils (103)<br/>uutils/coreutils v0.13.0<br/>+ 通用容器感知 uptime"]
            SH["shell (4)<br/>reubeno/brush v0.5.0<br/>sh / ash / bash / brush"]
            TXT["text (4)<br/>纯 Rust grep / egrep / fgrep / sed"]
            ARC["archive (4)<br/>纯 Rust tar / gzip / gunzip / zcat<br/>自动魔数解压 + Symlink-Slip 防护"]
            UTL["utils (7)<br/>纯 Rust find / xargs / ps / free<br/>which / clear / 免 PAM su"]
            INIT["init (6)<br/>PID 1 init / linuxrc / halt / poweroff / reboot<br/>+ 无 systemd 依赖 systemctl"]
            APT["apt (11)<br/>全流式 apt / apt-get / dpkg / OpenPGP 验签<br/>+ Debian 维护脚本全套辅助工具"]
        end
    end

    subgraph Eco["外部生态与运行场景"]
        DEB["Debian Bookworm HTTPS 仓库<br/>rustls + OpenPGP v4 (ring)<br/>Acquire-By-Hash + 代理支持"]
        AGENT["AI Agent / 云端代码沙箱<br/>64 MB 极速冷启动 + 毫秒级按需装包"]
        K8S["K8s Debug / 极简服务容器<br/>内置 ps/free/find/su + 非特权 systemctl"]
        VM["MicroVM / 独立 IoT Linux<br/>Fly.io / QEMU / Firecracker / 嵌入式板卡"]
    end

    DISP --> CU & SH & TXT & ARC & UTL & INIT & APT
    SH -.->|"bundled shims (空 PATH 可用)"| CU & TXT & ARC & UTL & INIT & APT
    APT -->|"OpenPGP + SHA256 + 流式解包 (<2MB RAM)"| DEB
    Bin --> AGENT & K8S & VM
```

## 核心能力亮点

1. **极简底座 + 开箱即用（无需先装包就能干活）**
   - 容器启动即处于 `/root`，预置标准 FHS 目录（含 `/opt`、`/srv`、`/home`、`/mnt`、`/usr/local/*`）、Debian `base-passwd` 静态账号以及 `/etc/ssl/certs/ca-certificates.crt` 根证书（`curl` / `git` / `go` 开箱走 HTTPS）。
   - 直接内置 `tar`、`gzip`、`gunzip`、`zcat`、`find`、`xargs`、`ps`、`free`、`which`、`clear` 以及**免 PAM `su`**，覆盖日常排障与 Debian 脚本运行时的绝大多数高频命令。
2. **64 MB 极低内存 + 毫秒级按需生长**
   - `rustbox-apt` 全链路流式化（按需定向加载依赖闭包 + 64 KB 分块下载/校验 + 流式 `.deb` 解包），峰值内存从 ~250 MB 压降至 **< 2 MB**，CI 强制在 `--memory=64m` 容器内跑通 `apt install jq procps nginx` + `systemctl`。
   - `command-not-found` 内置 ~100 个高频命令直达映射表（`ifconfig`、`dig`、`ss`、`vim`、`curl`、`jq` 等）与 ~200 KB `.binindex` 旁路索引，**0 ms 响应**，不再静默下载 43 MB 全量 `Contents`。
3. **生产级供应链与解包安全**
   - 默认启用 **HTTPS Debian 源**，支持 `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY`、`Acquire-By-Hash` 与瞬时网络自动重试。
   - 内置纯 Rust **RFC 4880 OpenPGP v4 验签**（复用 `ring::signature`，支持 RSA-2048..8192 与 Ed25519、`[signed-by=...]`、`InRelease` / `Release.gpg`）。
   - `tar` 与 `.deb` 解包全链路防御 `..` 路径穿越与 **Symlink-Slip 符号链接逃逸**，全工作区 **59 项单元/集成/属性/对抗 Fuzz 测试**全绿通过。
4. **可追溯、可诊断、可演进为独立 Linux OS**
   - 编译期零依赖植入精确到秒的 UTC 编译时间戳、Git Commit SHA 与 `<os>-<arch>[-<env>]` 目标标识（`rustbox -v`、登录横幅与 `/etc/os-release` 一眼辨认新旧镜像）。
   - Shell、`dpkg` 与 `systemctl` 均内置显式 OOM（`SIGKILL` / 退出码 `137` + cgroup `oom_kill`）诊断，绝不静默退出。
   - 长期面向 **独立 Linux OS（VM 主机与 IoT 嵌入式设备）** 演进，详细蓝图见 [独立 Linux OS（VM 与 IoT 规划）](/rustbox/overview/vm-and-iot/)。

## 导航建议

- 1 分钟跑起双架构容器并体验最新能力：阅读 [快速上手与 Docker 体验](/rustbox/overview/quickstart/)。
- 了解 139 个 applets、多调用分发与构建流水线：阅读 [整体系统架构图](/rustbox/architecture/system/) 与 [镜像构建、裁剪与 RootFS 打包](/rustbox/architecture/packaging/)。
- 深入了解包管理安全、免 PAM `su`、非特权 `systemctl` 与 PID 1 `init`：查看左侧「核心子系统」。
