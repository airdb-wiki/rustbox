---
title: 整体系统架构图
description: RustBox Workspace 分层架构、Crate 边界与内部模块协作关系
---

RustBox 采用 **Cargo Workspace 三 Crate 分层结构**，将通用多调用入口（含 139 个内置工具）、PID 1 与服务管理、纯 Rust Debian 包管理清晰解耦，并统一链接为一个无外部依赖的静态单二进制。

## Workspace 整体架构图

```mermaid title="RustBox Workspace 分层架构" caption="rustbox 编排七大可裁剪子系统；rustbox-init 保持零异步依赖；rustbox-apt 纯 Rust 实现全流式包管理与 OpenPGP 验签"
flowchart TB
    subgraph Entry["crates/rustbox（多调用主二进制 · 139 applets）"]
        BUILD["build.rs<br/>零依赖编译时间戳 / Git SHA / target"]
        MAIN["main.rs<br/>统一入口与四级分发 (-v / -V / bundled)"]
        REG["applets.rs & installer.rs<br/>Applet 注册表 & --install"]
        CU_ADAPT["coreutils.rs & uptime.rs<br/>uutils 适配层 + /proc/1 通用 uptime"]
        SH_ADAPT["shell.rs<br/>brush-shell 集成 & bundled 注入"]
        TEXT["grep.rs / sed.rs<br/>纯 Rust regex 文本工具"]
        ARC["archive.rs<br/>tar / gzip / gunzip / zcat<br/>+ Symlink-Slip 防护"]
        UTILS["find.rs / sysutils.rs<br/>find / xargs / ps / free /<br/>which / clear / 免 PAM su"]
    end

    subgraph InitCrate["crates/rustbox-init（仅依赖 libc）"]
        INITTAB["inittab.rs<br/>解析器 & 8 种 BusyBox action"]
        SIG["signals.rs<br/>self-pipe + AtomicBool"]
        PROC["process.rs<br/>setsid / TIOCSCTTY / 僵尸回收"]
        SM["init.rs<br/>PID 1 生命周期状态机"]
        PWR["power.rs<br/>halt / poweroff / reboot<br/>(含非 init PID 1 提示)"]
        SVC["service.rs<br/>纯 Rust systemctl & /proc 采集<br/>(含 OOM 诊断)"]
    end

    subgraph AptCrate["crates/rustbox-apt（纯 Rust APT/dpkg · 0 unsafe）"]
        CLI["cli.rs<br/>apt / apt-get / dpkg CLI<br/>(upgrade / list / 毫秒级 cnf)"]
        REPO["repo.rs & sources.rs<br/>HTTPS / 代理 / Acquire-By-Hash /<br/>流式定向加载 / .binindex 旁路缓存"]
        PGP["pgp.rs<br/>RFC 4880 OpenPGP v4 验签<br/>(ring RSA-2048..8192 & Ed25519)"]
        RES["resolver.rs & deb822.rs<br/>传递依赖解析 & 版本全序比较"]
        DEB["deb.rs & db.rs<br/>全流式 .deb 解包 / Symlink-Slip 防护 /<br/>CA 证书兜底 / status DB"]
        ALT["alternatives.rs & maintscript.rs<br/>update-alternatives + 7 个维护脚本工具"]
    end

    subgraph External["外部 Rust Crates（静态单文件内聚）"]
        UU["uutils/coreutils v0.13.0<br/>103 个 uu_* crates + uucore"]
        BRUSH["brush-shell v0.5.0<br/>POSIX / Bash 解释器"]
        REGEX["regex"]
        TLS["ureq + rustls + ring + webpki-roots<br/>ar + tar + flate2 + lzma-rs + ruzstd"]
    end

    BUILD -.-> MAIN
    MAIN --> REG
    REG --> CU_ADAPT & SH_ADAPT & TEXT & ARC & UTILS & InitCrate & AptCrate
    CU_ADAPT --> UU
    SH_ADAPT --> BRUSH
    TEXT --> REGEX
    ARC --> TLS
    SM --> INITTAB & SIG & PROC
    SVC --> INITTAB & PWR
    CLI --> REPO & RES & DEB & ALT
    REPO --> PGP & TLS
    DEB --> TLS
```

## 仓库目录结构与边界职责

```text
rustbox/
├── .github/workflows/
│   ├── ci.yml                         # 59 项测试、严格 Clippy 矩阵、脚本语法与 64MB 容器冒烟
│   └── docker-publish.yml             # 自动双架构 (amd64+arm64) 推送 GHCR 与 Docker Hub
├── Cargo.toml                         # Workspace 根配置 + opt-level="z" / LTO / strip 瘦身配置
├── Dockerfile                         # 4 阶段静态 musl 构建 -> FROM scratch (WORKDIR /root)
├── docker-compose.yaml                # rustbox / rustbox-init / rustbox-minimal 服务定义
├── Makefile                           # 构建、测试、裁剪、rootfs、initramfs 与 Docker 目标
├── changelog/                         # 按日期记录的迭代变更日志
├── docs/                              # 演进规划文档（含 vm-and-iot-os-roadmap.md）
├── examples/
│   ├── inittab / inittab.docker       # Linux rootfs 与容器 PID 1 用 /etc/inittab
│   ├── inittab.local                  # 非 PID 1 本地安全体验用 inittab
│   ├── sources.list                   # 默认 Debian Bookworm HTTPS 软件源
│   ├── passwd / group / nsswitch.conf # 标准 Debian base-passwd 账号与解析配置
│   ├── issue / motd / profile         # 系统横幅、可编程 Tab 补全、OOM 诊断与 cnf Hook
│   └── install-latest-{go,mise}.sh    # 内置于 /usr/local/bin 的 Go / mise 一键安装脚本
└── crates/
    ├── rustbox/                       # 主二进制（feature 编排、分发、文本/归档/系统工具 + parser_fuzz）
    ├── rustbox-init/                  # 单线程 PID 1 init、电源控制与容器版 systemctl
    └── rustbox-apt/                   # 纯 Rust APT/dpkg、OpenPGP 验签与维护脚本套件 (+ security_fuzz)
```

## 三大 Crate 的隔离原则

| Crate | 外部依赖策略 | 职责边界 |
| --- | --- | --- |
| **`rustbox`** | 汇总全部 7 大可选 feature（`coreutils`、`shell`、`init`、`apt`、`text`、`archive`、`utils`） | 编译指纹注入、启动分发、applet 注册、BusyBox 安装器、容器 `uptime`、`grep`/`sed`、`tar`/`gzip`、`find`/`xargs`/`ps`/`free`/`which`/`clear`/`su` |
| **`rustbox-init`** | **仅依赖 `libc`**，禁止 Tokio 与多线程 | PID 1 状态机、信号处理、子进程托管、电源过渡、容器原生 `systemctl` |
| **`rustbox-apt`** | **0 `unsafe`**，纯 Rust HTTP/TLS/OpenPGP/压缩栈（零 OpenSSL/C 库依赖） | 全流式 Debian 源同步、OpenPGP v4 验签、`Acquire-By-Hash`、依赖解析、流式 `.deb` 解包与路径/Symlink-Slip 防护、CA 证书兜底、`update-alternatives` 与维护脚本工具 |

下一步可继续阅读 [多调用分发与运行时机制](/rustbox/architecture/dispatch/)，了解进程启动后如何以最低开销完成分发。
