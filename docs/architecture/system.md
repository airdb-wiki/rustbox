---
title: 整体系统架构图
description: RustBox Workspace 分层架构、Crate 边界与内部模块协作关系
---

RustBox 采用 **Cargo Workspace 三 Crate 分层结构**，将通用多调用入口、PID 1 与服务管理、Debian 包管理清晰解耦，并统一链接为一个无外部依赖的静态单二进制。

## Workspace 整体架构图

```mermaid title="RustBox Workspace 分层架构" caption="rustbox 汇总编排五个子系统；rustbox-init 保持零异步依赖；rustbox-apt 纯 Rust 实现网络与包管理"
flowchart TB
    subgraph Entry["crates/rustbox（多调用主二进制）"]
        MAIN["main.rs<br/>统一入口与四级分发"]
        REG["applets.rs<br/>Applet 注册表 & FHS 路径"]
        INST["installer.rs<br/>--list / --list-full / --install"]
        CU_ADAPT["coreutils.rs<br/>uutils 适配层（SIGPIPE + i18n）"]
        SH_ADAPT["shell.rs<br/>brush-shell 集成 & bundled 注入"]
        UP["uptime.rs<br/>容器感知双行 uptime"]
        TEXT["grep.rs / sed.rs<br/>纯 Rust regex 文本工具"]
    end

    subgraph InitCrate["crates/rustbox-init（仅依赖 libc）"]
        INITTAB["inittab.rs<br/>解析器 & 8 种 BusyBox action"]
        SIG["signals.rs<br/>self-pipe + AtomicBool"]
        PROC["process.rs<br/>setsid / TIOCSCTTY / 僵尸回收"]
        SM["init.rs<br/>PID 1 生命周期状态机"]
        PWR["power.rs<br/>halt / poweroff / reboot"]
        SVC["service.rs<br/>纯 Rust systemctl & /proc 采集"]
    end

    subgraph AptCrate["crates/rustbox-apt（纯 Rust APT/dpkg）"]
        CLI["cli.rs<br/>apt / apt-get / dpkg CLI"]
        REPO["repo.rs & sources.rs<br/>ureq + rustls 拉源 / SHA256 / Contents"]
        RES["resolver.rs & deb822.rs<br/>传递依赖解析 & 版本比较"]
        DEB["deb.rs & db.rs<br/>ar/gz/xz/zst 解包 & status DB"]
        ALT["alternatives.rs<br/>update-alternatives"]
        MS["maintscript.rs<br/>dpkg-maintscript-helper / realpath /<br/>statoverride / invoke-rc.d 等"]
    end

    subgraph External["外部 Rust Crates"]
        UU["uutils/coreutils v0.13.0<br/>103 个 uu_* crates + uucore"]
        BRUSH["brush-shell v0.5.0<br/>POSIX / Bash 解释器"]
        REGEX["regex"]
        TLS["ureq + rustls + webpki-roots<br/>ar + tar + flate2 + xz2 + zstd"]
    end

    MAIN --> REG & INST
    REG --> CU_ADAPT & SH_ADAPT & UP & TEXT & InitCrate & AptCrate
    CU_ADAPT --> UU
    SH_ADAPT --> BRUSH
    TEXT --> REGEX
    SM --> INITTAB & SIG & PROC
    SVC --> INITTAB & PWR
    CLI --> REPO & RES & DEB & ALT & MS
    REPO --> TLS
    DEB --> TLS
```

## 仓库目录结构与边界职责

```text
rustbox/
├── Cargo.toml                         # Workspace 根配置 + opt-level="z" / LTO / strip 瘦身配置
├── Dockerfile                         # 4 阶段静态 musl 构建 -> FROM scratch
├── docker-compose.yaml                # rustbox / rustbox-init / rustbox-minimal 服务定义
├── Makefile                           # 构建、测试、裁剪、rootfs、initramfs 与 Docker 目标
├── examples/
│   ├── inittab / inittab.docker       # Linux rootfs 与容器 PID 1 用 /etc/inittab
│   ├── inittab.local                  # 非 PID 1 本地安全体验用 inittab
│   ├── sources.list                   # 默认 Debian Bookworm 软件源
│   ├── passwd / group / nsswitch.conf # 标准 Debian base-passwd 账号与解析配置
│   └── issue / motd / profile         # 系统横幅、PS1 与 command-not-found Shell Hook
└── crates/
    ├── rustbox/                       # 主二进制（feature 编排与统一分发）
    ├── rustbox-init/                  # 单线程 PID 1 init、电源控制与容器版 systemctl
    └── rustbox-apt/                   # 纯 Rust APT/dpkg 客户端与 Debian 维护脚本辅助套件
```

## 三大 Crate 的隔离原则

| Crate | 外部依赖策略 | 职责边界 |
| --- | --- | --- |
| **`rustbox`** | 汇总所有可选 feature（`coreutils`、`shell`、`init`、`apt`、`text`） | 启动分发、applet 注册、BusyBox 安装器、容器 `uptime` 与 `grep`/`sed` |
| **`rustbox-init`** | **仅依赖 `libc`**，禁止 Tokio 与多线程 | PID 1 状态机、信号处理、子进程托管、电源过渡、容器原生 `systemctl` |
| **`rustbox-apt`** | 纯 Rust HTTP/TLS/压缩栈（零 OpenSSL/C 库依赖） | Debian 源同步、依赖解析、`.deb` 解包与路径保护、状态库、`update-alternatives` 与维护脚本工具 |

下一步可继续阅读 [多调用分发与运行时机制](/rustbox/architecture/dispatch/)，了解进程启动后如何以最低开销完成分发。
