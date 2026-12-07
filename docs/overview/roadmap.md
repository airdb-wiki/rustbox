---
title: 架构决策与演进路线
description: RustBox 的关键架构权衡（ADR）、设计不变量与后续演进规划
---

本页记录 RustBox 在整合多个 Rust 子系统与对接 Debian 生态过程中的核心架构决策（ADR），以及下一阶段的演进路线。

## 关键架构决策（ADR）

### ADR-01：复用 `uutils` + `brush` 而非从零重写全部命令
- **决策**：采用 `uutils/coreutils v0.13.0` 与 `brush-shell v0.5.0` 覆盖 107 个核心命令与 Shell，将自研投入集中在 `rustbox-init`、`rustbox-apt`、`systemctl` 与 `grep`/`sed`。
- **关键约束**：**禁止启用 `brush-shell/experimental-bundled-coreutils`**（其内部依赖旧版 `uutils 0.12.0`），而是由 RustBox 在启动阶段将统一版本的 `uu_* 0.13.0` 及全部原生 applet 注册进 `brush_shell::bundled::install(...)`。

### ADR-02：`rustbox-init` 坚持单线程 + 异步信号安全（零异步运行时）
- **决策**：`crates/rustbox-init` 仅依赖 `libc`，严禁引入 Tokio 或后台线程。
- **原因**：PID 1 依赖 `fork` + `pre_exec` 与 POSIX 信号处理；多线程进程在 `fork` 后容易在锁状态上死锁。采用 POSIX self-pipe + `AtomicBool` 信号监视器，保证 `handle_signal` 与 `pre_exec` 仅调用异步信号安全函数（`write`/`read`/`setsid`/`open`/`dup2`/`close`/`ioctl`/`_exit`）。

### ADR-03：纯 Rust `apt` / `dpkg` 接管 Debian 生态并保护核心路径
- **决策**：在 `resolver.rs` 中通过 `BUILTIN_PROVIDERS` 声明内置提供 `dpkg (1.22.0+rustbox)`，并在 `deb.rs` 的 `is_protected_rustbox_path` 中保护 `/bin/rustbox`、`/sbin/init`、`/usr/bin/apt*`、`/usr/bin/dpkg*`、`/usr/bin/systemctl`、`/usr/bin/update-alternatives` 等核心入口。
- **原因**：防止 Debian 传递依赖（例如 `grep`/`gzip` 的 `dpkg (>= 1.15.4)`）意外拉取上游二进制并覆盖 RustBox 自身栈。同时保留 `control.tar.*` 中全部控制文件（含 `templates`、`config`、`triggers` 等）以兼容 `debconf` 与维护脚本。

### ADR-04：移除 SysV `service`，统一提供无 systemd 依赖的 `systemctl`
- **决策**：只保留 `systemctl` applet，不再提供强依赖 `/etc/init.d/*` 的 `service`。
- **原因**：Debian 的 SysV `/etc/init.d/<name>` 脚本强依赖 `sysvinit-utils`/`lsb-base`（`/lib/init/vars.sh`、`/lib/lsb/init-functions`、`status_of_proc`、`awk`），在 `FROM scratch` 环境下极易报错；而 `systemctl` 直接解析 `/lib/systemd/system/*.service`，完全绕开 SysV 脚本，天然适合非特权容器。

### ADR-05：静态 musl 构建强制显式传入 `--target`
- **决策**：在 `Dockerfile` 及静态编译脚本中，设置 `RUSTFLAGS="-C target-feature=+crt-static"` 时必须显式传递 `--target "${HOST_TRIPLE}"`。
- **原因**：不指定 `--target` 时，Cargo 会把 `+crt-static` 一并作用于宿主机 proc-macro crate（如 `uucore_procs`、`async-recursion`），导致动态库 `.so` 编不过。

### ADR-06：在基础 rootfs 预置 Debian `base-passwd` 静态账号与标准 FHS 目录
- **决策**：通过 `examples/{passwd,group,nsswitch.conf}` 预置 `www-data`（UID/GID 33）、`daemon`、`_apt`、`nobody`/`nogroup` 等 Debian 静态系统账号，并在镜像中预建 `/usr/local/{bin,sbin,lib,share}`、`/run`、`/var/run -> /run`、`/var/log`、`/var/tmp`、`/var/www`。
- **原因**：Debian 假定 `Essential` 包 `base-passwd` 与 `base-files` 已存在，因此 `nginx`、`ca-certificates` 等包不会在 `Depends` 中声明它们，也不会在 `postinst` 里创建 `www-data` 或 `/usr/local`。

---

## 演进路线（Roadmap）

### 已完成（v0.1 里程碑）
- 128 个 applets 统一静态单二进制，支持 `FROM scratch` 与 `linux/amd64` / `linux/arm64` 双架构构建。
- BusyBox 兼容 PID 1 `init` 全生命周期、信号协议与热重载。
- 无 systemd 依赖的容器版 `systemctl`（对齐原生 systemd 的 `status` 详情、进程树、内存/峰值、CPU、Tasks/limit、日志尾）。
- 纯 Rust `apt` / `apt-get` / `dpkg`、依赖解析、`bootstrap` 四档预设、`reinstall`、`command-not-found` 按需装包、以及 7 个 Debian 维护脚本辅助工具。
- 纯 Rust `grep` / `egrep` / `fgrep` / `sed` 与容器感知双行 `uptime`。
- 全工作区 37 项单元/集成测试通过，最小 feature 组合 0 warning。

### 近期规划（Next）
1. **Top 20 常见 Debian 服务端/开发包端到端 CI 验证**：在 GitHub Actions 双架构容器内自动化验证 `nginx`、`curl`、`git`、`vim`、`jq`、`python3`、`redis-server`、`openssh-server`、`ca-certificates` 零报错安装与运行。
2. **增强 `systemctl` 单元指令支持**：支持 `[Service]` 段的 `User=` / `Group=` 降权启动、`RuntimeDirectory=` 自动建目录与 `EnvironmentFile=` 加载，适配 `redis-server`、`postgresql`、`sshd` 等更多真实 unit。
3. **补齐剩余高频 dpkg 辅助工具**：按需补齐 `dpkg-query`、`dpkg-divert`、`dpkg-trigger`，进一步提升复杂 Debian 包维护脚本的兼容性。
4. **自动化双架构多规格发版**：通过 GitHub Actions 自动构建并推送 `latest`、`init`、`minimal` 三个 tag 的 `amd64 + arm64` 镜像，同时探索构建体积进一步瘦身。
