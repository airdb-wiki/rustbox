---
title: 架构决策与演进路线
description: RustBox 的关键架构权衡（ADR）、设计不变量与从容器底座向独立 Linux OS 的演进路线
---

本页记录 RustBox 在整合多个 Rust 子系统、加固供应链安全与对接 Debian 生态过程中的核心架构决策（ADR），以及下一阶段的演进路线。

## 关键架构决策（ADR）

### ADR-01：复用 `uutils` + `brush` 而非从零重写全部命令
- **决策**：采用 `uutils/coreutils v0.13.0` 与 `brush-shell v0.5.0` 覆盖 107 个核心命令与 Shell，将自研投入集中在 `rustbox-init`、`rustbox-apt`、`systemctl`、`grep`/`sed`、`archive` 与 `utils`。
- **关键约束**：**禁止启用 `brush-shell/experimental-bundled-coreutils`**（其内部依赖旧版 `uutils 0.12.0`），而是由 RustBox 在启动阶段将统一版本的 `uu_* 0.13.0` 及全部原生 applet 注册进 `brush_shell::bundled::install(...)`。

### ADR-02：`rustbox-init` 坚持单线程 + 异步信号安全（零异步运行时）
- **决策**：`crates/rustbox-init` 仅依赖 `libc`，严禁引入 Tokio 或后台线程。
- **原因**：PID 1 依赖 `fork` + `pre_exec` 与 POSIX 信号处理；多线程进程在 `fork` 后容易在锁状态上死锁。采用 POSIX self-pipe + `AtomicBool` 信号监视器，保证 `handle_signal` 与 `pre_exec` 仅调用异步信号安全函数（`write`/`read`/`setsid`/`open`/`dup2`/`close`/`ioctl`/`_exit`）。

### ADR-03：纯 Rust `apt` / `dpkg` 接管 Debian 生态并保护核心路径
- **决策**：在 `resolver.rs` 中通过 `BUILTIN_PROVIDERS` 声明内置提供 `dpkg (1.22.0+rustbox)`，并在 `deb.rs` 的 `is_protected_rustbox_path` 中保护 `/bin/rustbox`、`/sbin/init`、`/usr/bin/apt*`、`/usr/bin/dpkg*`、`/usr/bin/systemctl`、`/usr/bin/update-alternatives`、`/usr/bin/uptime` 等核心入口。
- **原因**：防止 Debian 传递依赖拉取上游二进制并覆盖 RustBox 自身栈（例如 `procps` 覆盖容器感知 `uptime`）。同时保留 `control.tar.*` 全部控制文件以兼容 `debconf` 与维护脚本。

### ADR-04：移除 SysV `service`，统一提供无 systemd 依赖的 `systemctl`
- **决策**：只保留 `systemctl` applet，不再提供强依赖 `/etc/init.d/*` 的 `service`。
- **原因**：Debian 的 SysV `/etc/init.d/<name>` 脚本强依赖 `sysvinit-utils`/`lsb-base`（`/lib/init/vars.sh`、`/lib/lsb/init-functions`、`status_of_proc`），在 `FROM scratch` 环境下极易报错；而 `systemctl` 直接解析 `/lib/systemd/system/*.service`，完全绕开 SysV 脚本，天然适合非特权容器。

### ADR-05：静态 musl 构建强制显式传入 `--target`
- **决策**：在 `Dockerfile` 及静态编译脚本中，设置 `RUSTFLAGS="-C target-feature=+crt-static"` 时必须显式传递 `--target "${HOST_TRIPLE}"`。
- **原因**：不指定 `--target` 时，Cargo 会把 `+crt-static` 一并作用于宿主机 proc-macro crate（如 `uucore_procs`、`async-recursion`），导致动态库 `.so` 编不过。

### ADR-06：预置 Debian `base-passwd`、CA 根证书与完整 FHS 目录
- **决策**：预置 `examples/{passwd,group,nsswitch.conf}`、`/etc/ssl/certs/ca-certificates.crt` 及 `/usr/local/*`、`/opt`、`/srv`、`/home`、`/mnt`、`/run`、`/var/run -> /run`、`/var/log`、`/var/tmp`、`/var/www`，并将 `runtime` 阶段设为 `WORKDIR /root`。
- **原因**：Debian 假定 `Essential` 包 `base-passwd` 与 `base-files` 已存在；预置 CA 根证书（~220 KB）则让 `curl`/`git`/`go` 在 `FROM scratch` 容器内开箱走 HTTPS，无需先跑 `update-ca-certificates`。

### ADR-07：`rustbox-apt` 全链路流式与按需定向加载（峰值内存 `< 2 MB`）
- **决策**：移除 `PackageEntry.raw` 全量缓存，采用 `load_index_for_targets` 仅加载目标包及传递依赖闭包，下载、SHA256 校验、解压与 `unpack_deb` 全链路 64 KB 流式处理。
- **原因**：此前一次性载入 45 MB `Packages` 与整个 `data.tar.*` 导致峰值内存高达 ~250 MB，在 64–256 MB 容器或 Fly.io MicroVM 极易触发内核 OOM-Kill（退出码 `137`）。重构后 CI 在 `--memory=64m` 容器下稳定通过端到端装包与服务启动。

### ADR-08：零新增依赖复用策略（OpenPGP 验签 + 11 个新增内置工具）
- **决策**：
  - 直接复用 `rustls` 已链接的 `ring::signature` 实现纯 Rust RFC 4880 OpenPGP v4 验签（RSA-2048..8192 + Ed25519，0 `unsafe`）；
  - 直接复用 `rustbox-apt` 已有依赖（`tar`/`flate2`/`lzma-rs`/`ruzstd`）暴露 `tar`/`gzip`/`gunzip`/`zcat`；
  - 用纯标准库 + `libc` 实现 `find`/`xargs`/`ps`/`free`/`which`/`clear` 与免 PAM `su`。
- **原因**：在不引入额外外部 crate、几乎不增加二进制体积的前提下，一次性消除容器内高频装包痛点、补齐供应链验签，并杜绝 `su` 因缺 `/etc/pam.d/common-*` 报错的问题。

### ADR-09：`command-not-found` 三级零阻塞查表（43 MB -> `< 1 ms`）
- **决策**：`apt command-not-found` 按「内置 ~100 个常用命令表（0 ms）-> 本地 `.binindex` 旁路缓存（< 5 ms）-> 本地 `*_Packages` 同名包（< 30 ms）」顺序查找，绝不因交互式拼写错误静默拉取 43 MB Debian `Contents`。
- **原因**：此前首次触发会下载 10.7 MB `Contents-<arch>.gz` + 32.4 MB `Contents-all.gz` 并每次全量解压，导致敲错命令卡死数十秒。

---

## 演进路线（Roadmap）

### 已完成（v0.1 – v0.2 核心能力里程碑）
- **139 个 applets** 统一静态单二进制，支持 `FROM scratch` 与 `linux/amd64` / `linux/arm64` 双架构自动构建与发布（GHCR + Docker Hub）。
- **64 MB 极低内存验证**：`rustbox-apt` 全流式化（峰值 `< 2 MB`），GitHub Actions CI 强制在 64 MB 内存容器内跑通 `apt install jq procps nginx` + `uptime` + `systemctl` + 内置工具冒烟测试。
- **生产级包管理与安全**：HTTPS 默认源、代理支持、`Acquire-By-Hash`、3 次自动重试、本地文件系统错误短路、纯 Rust OpenPGP v4 验签、Zip-Slip & **Symlink-Slip** 路径逃逸防护、`ca-certificates` 自动合成 `/etc/ca-certificates.conf` 与证书包。
- **开发者体验全面升级**：编译时间/Git SHA 追溯（`rustbox -v` + `/etc/os-release`）、内置可编程 Tab 补全、显式 OOM cgroup 诊断、毫秒级 `command-not-found`、通用 `/proc/1/stat` `uptime`、免 PAM `su`、内置 `install-latest-{go,mise}.sh`。
- **质量防线**：全工作区 **59/59 项测试全绿**（含真实 RSA-2048 OpenPGP 验签、恶意 `.deb`/`.tar` 逃逸防御、版本号数学全序属性测试与上千组解析器对抗性 Fuzz 压测），全 feature 矩阵 `clippy -- -D warnings` **0 warning**。

### 近期与中长期规划（Next）
1. **独立 Linux OS（VM 主机 & IoT 嵌入式设备镜像）**：详见专门规划页 [独立 Linux OS（VM 与 IoT 规划）](/rustbox/overview/vm-and-iot/)——新增纯 Rust 原生 `mount`/`umount`、`make vm-image` 一键构建 GPT+UEFI `.img`/`.qcow2`，以及面向 IoT 硬件的防断电 SquashFS+OverlayFS、A/B OTA 与硬件看门狗。
2. **增强 `systemctl` 单元指令支持**：支持 `[Service]` 段的 `User=` / `Group=` 降权启动、`RuntimeDirectory=` 自动建目录与 `EnvironmentFile=` 加载，适配 `redis-server`、`postgresql`、`sshd` 等更多真实 unit。
3. **补齐剩余高频 dpkg 辅助工具**：按需补齐 `dpkg-query`、`dpkg-divert`、`dpkg-trigger`，进一步提升复杂 Debian 包维护脚本的兼容性。
4. **预置官方 Debian Archive Keyring**：探索将轻量精简版 Debian 官方公钥环直接打入基础镜像，实现零配置默认开启 OpenPGP 强制验签。
