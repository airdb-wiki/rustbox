---
title: 嵌入式 Shell (brush)
description: brush-shell v0.5.0 集成机制、空 PATH bundled shim 加速、以及交互式登录配置与 command-not-found Hook
---

RustBox 集成 [`reubeno/brush`](https://github.com/reubeno/brush)（`brush-shell v0.5.0`）作为内建 Shell 引擎，统一提供四个标准入口：

| 入口路径 | 模式 | 说明 |
| --- | --- | --- |
| `/bin/bash` | Bash 模式 | 容器默认交互式 Shell（`Dockerfile` `CMD ["/bin/bash"]`） |
| `/bin/brush` | Bash 模式 | `brush` 原生名称入口 |
| `/bin/sh` | POSIX `sh` 模式 | 自动前置 `--sh`，广泛用于 Debian 维护脚本与 `/etc/inittab` |
| `/bin/ash` | POSIX `sh` 模式 | BusyBox / Alpine 习惯兼容别名 |

## Bundled Shims：空 `PATH` 也能执行全部 RustBox 工具

在极简容器或 `initramfs` 早期启动阶段，`/bin` 符号链接或 `PATH` 可能尚未配置。RustBox 在 `crates/rustbox/src/shell.rs` 中将全部 `AppletKind::Direct` 工具（`coreutils` + `text` + `init` + `apt`）注册进 `brush_shell::bundled::install(...)`：

```bash
# 即使清空 PATH，brush 依然直接调度 RustBox 内建的 sort / tr / grep / sed
PATH="" rustbox sh -c 'printf "c\na\nb\n" | sort | tr a-z A-Z | grep -v "^B$" | sed "s/^/line:/"'
# 输出：
# line:A
# line:C
```

### 为什么不启用 `brush-shell/experimental-bundled-coreutils`？
- `brush-shell` 的实验特性会额外拉入一份旧版 `uutils 0.12.0`，造成依赖版本重复与二进制膨胀；
- RustBox 显式关闭该特性，由 `applets::bundled_command_map()` 将统一的 `uu_* 0.13.0` + `rustbox-init` + `rustbox-apt` + `grep`/`sed` 一次性注入 `brush`，所有入口共享完全一致的行为与版本。

## 交互式环境与 Profile 初始化（`examples/profile`）

镜像将 `examples/profile` 同时安装到 `/etc/profile`（登录 Shell）与 `/etc/bash.bashrc`（非登录交互式 Bash），提供三项开箱即用体验：

1. **标准提示符**：`export PS1='\u@\h:\w\$ '`。
2. **首次交互式 TTY 欢迎横幅**：仅在交互式终端且本会话尚未展示时输出 `/etc/motd`，确保管道与非交互命令输出绝对干净。
3. **交互式 `command-not-found` Hook**：
   - `brush-core 0.6.0` 尚未实现 Bash 的 `command_not_found_handle` 钩子；
   - RustBox 通过 `trap '_rustbox_cnf_hook $? "$BASH_COMMAND"' ERR` 实现等效体验（仅在交互式 TTY 且退出码为 `127` 时触发，内置 `_RUSTBOX_CNF_ACTIVE` 防递归保护），具体执行链路见 [按需装包与维护脚本链路](/rustbox/flows/command-not-found/)。
