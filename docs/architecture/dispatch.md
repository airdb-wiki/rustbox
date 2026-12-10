---
title: 多调用分发与运行时机制
description: rustbox 启动四级分发链路、brush bundled 快速路径、编译指纹追溯、argv[0] 软链接解析与 uutils 初始化机制
---

RustBox 继承 BusyBox 的核心范式：**磁盘上所有命令（`/bin/ls`、`/bin/sh`、`/bin/tar`、`/bin/ps`、`/bin/su`、`/sbin/init`、`/usr/bin/apt`、`/usr/bin/systemctl` 等）全部是同一个 `/bin/rustbox` 的符号链接**。进程启动时由 `crates/rustbox/src/main.rs` 严格按四级顺序完成分发。

## 四级启动分发流程图

```mermaid title="crates/rustbox/src/main.rs 启动分发链路" caption="严格保证 brush bundled 注册先于 entry::run()，避免 OnceLock 锁死默认空映射"
flowchart TD
    START(["rustbox 进程启动"]) --> S1["1. 构建有序 Applet 表<br/>applets::all_applets() (默认 139 个)"]
    S1 --> S2{"是否启用 shell feature?"}
    S2 -->|"是"| B1["注册全部 Direct Applet 到<br/>brush_shell::bundled::install()"]
    B1 --> B2{"参数为 --invoke-bundled <name> ?"}
    B2 -->|"是（快速路径）"| FAST["直接执行对应 Direct 函数并退出<br/>不初始化 Tokio 与 Shell 状态"]
    B2 -->|"否"| S3
    S2 -->|"否"| S3

    S3["2. 解析 argv[0]<br/>剥离目录前缀与登录 Shell 前导 '-'"]
    S3 --> MATCH0{"argv[0] 命中已注册 Applet?"}
    MATCH0 -->|"AppletKind::Shell"| RUN_SH["进程内直接调用<br/>brush_shell::entry::run()"]
    MATCH0 -->|"AppletKind::Direct(fn)"| RUN_DIR["直接调用 fn(raw_args) 并退出"]
    MATCH0 -->|"未命中（以 rustbox 调用）"| S4

    S4["3. 解析 Meta 参数<br/>-h/--help · -v · -V/--version<br/>--list · --list-full · --install [-s] [DIR]"]
    S4 --> META{"是否命中 Meta 参数?"}
    META -->|"是"| DO_META["执行版本/列表展示或软链接安装并退出"]
    META -->|"否"| S5

    S5["4. 子命令模式：rustbox <applet> [args...]"]
    S5 --> MATCH1{"查找 <applet>"}
    MATCH1 -->|"Direct(fn)"| SUB_DIR["若为 Coreutils:<br/>uucore::set_utility_is_second_arg()<br/>随后调用 fn(&raw_args[1..])"]
    MATCH1 -->|"Shell"| SUB_SH["CommandExt::exec 重新拉起自身<br/>arg0(applet.name)，sh/ash 自动补 --sh"]
    MATCH1 -->|"未找到"| ERR127["stderr 输出 '<name>: applet not found'<br/>退出码 127"]
```

## 编译指纹与版本追溯（`build.rs` + `-v` / `--version`）

`crates/rustbox/build.rs` 在编译期以零外部依赖方式自动写入三项构建元数据：
- **`RUSTBOX_BUILD_TIME`**：纯 `std` 计算的精确到秒的 UTC 时间戳（支持环境变量覆盖）。
- **`RUSTBOX_GIT_SHA`**：自动读取 `git rev-parse --short HEAD` 及 `-dirty` 标记（Docker / CI 场景通过 `--build-arg RUSTBOX_GIT_SHA=...` 传入）。
- **`RUSTBOX_TARGET`**：读取 Cargo 的 `CARGO_CFG_TARGET_OS` / `ARCH` / `ENV`，格式化为简洁的 `<os>-<arch>[-<env>]`（如 `linux-aarch64-musl`、`linux-x86_64-musl`、`macos-aarch64`）。

对外提供两种版本输出：
- **`rustbox -v`**（精简版，同时在交互式登录横幅自动展示）：
  ```text
  RustBox v0.1.0 (built 2026-12-10 16:28:12 UTC, linux-aarch64-musl)
  ```
- **`rustbox -V` / `rustbox --version`**（完整版，附带子系统列表与 applet 总数）：
  ```text
  RustBox v0.1.0 (5136cbd, built 2026-12-10 16:28:12 UTC, linux-aarch64-musl; uutils/coreutils + reubeno/brush + rustbox-init + rustbox-apt, 139 applets)
  ```

## 关键运行时不变量

### 1. `brush_shell::bundled::install` 的 `OnceLock` 顺序约束
- `brush-shell` 内部使用 `OnceLock` 保存 bundled 命令表，因此 `shell::install_bundled_applets(&applets)` **必须**在 `brush_shell::entry::run()` 之前执行。
- 当 `brush` 在脚本或管道中调用内建 applet（例如 `PATH="" sh -c 'tar -czf ... | gzip | zcat'`）时，它会以 `<exe> --invoke-bundled <name> [args...]` 拉起当前二进制；`main.rs` 在第二步直接拦截并执行对应 Rust 函数，**完全跳过 Tokio 运行时初始化**。
- 内置 `ps` 会自动识别并折叠 `<exe> --invoke-bundled <applet> [args...]`，在进程列表里干净展示真实的 `ps -aux`、`sleep 30` 等命令。

### 2. `uutils/coreutils` 本地化与 `SIGPIPE` 初始化
在 `crates/rustbox/src/coreutils.rs` 中，每一个 `uu_*::uumain` 适配器都统一包裹了 `prepare_uutil(...)` 与 `finalize_uutil()`：
- **Fluent i18n 初始化**：调用 `uucore::locale::setup_localization(...)`，避免报错时输出原始 Fluent key。
- **`SIGPIPE` 恢复默认**：确保管道下游提前关闭（如 `cat bigfile | head -n 5`）时上游干净退出而不是 panic。
- **Stdout 显式刷新**：在退出前调用 `finalize_uutil()` 刷新缓冲输出。
- **第二参数标识**：仅在子命令模式（`rustbox ls`）下调用 `uucore::set_utility_is_second_arg()`；在符号链接 `argv[0]`（`/bin/ls`）和 `--invoke-bundled` 模式下**绝不调用**。

### 3. 子命令模式下的 Shell `exec` 重分发
当用户执行 `rustbox sh -c '...'` 或 `rustbox bash` 时，`shell.rs` 使用 POSIX `CommandExt::exec` 就地替换当前进程，将 `arg0` 设为目标名称（`sh`、`ash`、`bash`、`brush`），并对 `sh`/`ash` 自动前置 `--sh` 进入 POSIX 兼容模式。

### 4. 相对符号链接与 `--install`
`installer.rs` 支持 BusyBox 标准的 `--list`、`--list-full` 与 `--install [-s] [DIR]`。在容器 `Dockerfile` 与 `Makefile`（`rootfs`）中按 FHS 层级生成**相对符号链接**：

| 安装目录 | 相对链接目标 | 示例 |
| --- | --- | --- |
| `bin/*` | `rustbox` | `/bin/ls -> rustbox`、`/bin/tar -> rustbox`、`/bin/ps -> rustbox`、`/bin/su -> rustbox` |
| `sbin/*` | `../bin/rustbox` | `/sbin/init -> ../bin/rustbox` |
| `usr/bin/*` | `../../bin/rustbox` | `/usr/bin/apt -> ../../bin/rustbox`、`/usr/bin/find -> ../../bin/rustbox` |
| `usr/sbin/*` | `../../bin/rustbox` | `/usr/sbin/invoke-rc.d -> ../../bin/rustbox` |
| 根目录 | `bin/rustbox` | `/linuxrc -> bin/rustbox` |
