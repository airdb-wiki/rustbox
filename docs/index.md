---
title: 项目定位与生态全景
description: RustBox — 安全、稳定、可定制的纯 Rust 单二进制用户态底座，面向 AI Agent 沙箱与极简云原生镜像
---

**RustBox** 是一个用 Rust（Edition 2024）构建的 BusyBox 风格多调用单静态二进制（multi-call binary）用户态底座。它面向 **AI Agent / 云端代码沙箱**、**极简可裁剪的专用容器镜像**、**Kubernetes 现场排障容器** 以及 **MicroVM / 嵌入式 Linux**，将 5 大核心子系统（默认 **128 个 applets**）整合进一个 `FROM scratch` 零外部依赖的可执行文件中。

> **核心理念：安全 · 稳定 · 可定制**
> 默认极简冷启动 + 内存安全用户态 + 无 systemd 依赖的 `systemctl` + 原生兼容 Debian APT 按需装包生态。

## 生态定位与子系统全景

```mermaid title="RustBox 单静态二进制生态全景" caption="默认 128 个 applets 统一编译为 /bin/rustbox，零外部 libc / OS 层依赖"
flowchart TB
    subgraph Bin["/bin/rustbox（静态 musl 单二进制 · FROM scratch）"]
        DISP["多调用分发器<br/>--invoke-bundled / argv[0] / 子命令"]

        subgraph Sub["五大可裁剪子系统（Cargo Features）"]
            CU["coreutils (103)<br/>uutils/coreutils v0.13.0<br/>+ 容器感知 uptime"]
            SH["shell (4)<br/>reubeno/brush v0.5.0<br/>sh / ash / bash / brush"]
            TXT["text (4)<br/>纯 Rust grep / egrep / fgrep / sed"]
            INIT["init (6)<br/>PID 1 init / linuxrc / halt / poweroff / reboot<br/>+ 无 systemd 依赖 systemctl"]
            APT["apt (11)<br/>apt / apt-get / dpkg / update-alternatives<br/>+ Debian 维护脚本全套辅助工具"]
        end
    end

    subgraph Eco["外部生态与运行场景"]
        DEB["Debian Bookworm 仓库<br/>HTTPS (rustls + webpki-roots)<br/>按需安装任意 .deb"]
        AGENT["AI Agent / 云端代码沙箱<br/>极速冷启动 + 按需装包"]
        K8S["K8s Debug / 极简容器<br/>非特权 systemctl 管理服务"]
        VM["Initramfs / MicroVM<br/>QEMU / Firecracker / 嵌入式"]
    end

    DISP --> CU & SH & TXT & INIT & APT
    SH -.->|"bundled shims (空 PATH 可用)"| CU & TXT & INIT & APT
    APT -->|"SHA256 校验 & 纯 Rust 解包"| DEB
    Bin --> AGENT & K8S & VM
```

## 横向对比

| 维度 | RustBox (`FROM scratch`) | BusyBox / Alpine | Debian Slim | Distroless |
| --- | --- | --- | --- | --- |
| **用户态实现** | 纯 Rust 静态单二进制（内存安全） | C / musl | C / glibc（数百零散文件） | 无 Shell / 无工具 |
| **Shell 与核心工具** | 128 个 applets（`uutils` + `brush` bash + `grep`/`sed`） | BusyBox ash + 精简命令 | GNU Coreutils + dash/bash | 无 |
| **软件包生态** | 原生兼容 **Debian `.deb` / APT 源**（支持 `command-not-found`） | Alpine `apk` | Debian `apt` | 无 |
| **非特权容器 `systemctl`** | **原生支持**（直接解析 `.service` 单元，含状态树与日志） | 不支持 | 报 `not booted with systemd` | 不支持 |
| **模块化裁剪** | Cargo feature flags 自由组合 | Kconfig 编译裁剪 | 手动精简包 | 预置固定变体 |
| **典型场景** | **AI Agent 沙箱、云端代码执行、Debug 容器、MicroVM** | 通用轻量容器 | 传统 Debian 应用 | 生产纯静态运行 |

## 核心设计目标

1. **站在成熟 Rust 生态之上，拒绝重复造轮子**
   - 直接整合社区成熟的 `uutils/coreutils` 与 `reubeno/brush`，将精力集中在 Rust 生态缺失的关键系统拼图：BusyBox 兼容 PID 1 `init`、非特权容器版 `systemctl`、纯 Rust `apt`/`dpkg` 与 Debian 维护脚本兼容层。
2. **极简底座 + 按需生长**
   - 基础镜像只有 `/bin/rustbox`、相对软链接与标准 FHS/账号配置（`examples/{passwd,group,nsswitch.conf}`）；
   - 当开发者或 AI Agent 需要 `jq`、`git`、`curl`、`nginx`、`python3` 时，通过 `apt` 或交互式 `command-not-found` 即刻按需安装，无需维护臃肿的基础镜像。
3. **非特权容器也能拥有完整服务运维体验**
   - `systemctl` 不依赖 D-Bus 与 systemd PID 1，直接读取标准 `.service` 单元并从 `/proc` 实时汇总进程树、内存/峰值、CPU 与日志，避免为跑服务而开启 `--privileged`。
4. **严格的编译与运行不变量**
   - `rustbox-init` 严守单线程与异步信号安全（仅依赖 `libc`）；
   - 所有最小化 Cargo feature 组合（`init`、`init,shell`、`init,apt`）保持 **0 warning** 编译通过。

## 导航建议

- 想在 1 分钟内跑起容器并体验按需装包与 `systemctl`：阅读 [快速上手与 Docker 体验](/rustbox/overview/quickstart/)。
- 想了解多调用二进制如何分发与打包：阅读 [整体系统架构图](/rustbox/architecture/system/) 与 [多调用分发与运行时机制](/rustbox/architecture/dispatch/)。
- 想深入了解某个子系统的实现细节：直接查看左侧「核心子系统」栏目。
