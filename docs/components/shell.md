---
title: 嵌入式 Shell (brush)
description: brush-shell v0.5.0 集成机制、空 PATH bundled shim、内置可编程 Tab 补全、登录横幅与 OOM / command-not-found Hook
---

RustBox 集成 [`reubeno/brush`](https://github.com/reubeno/brush)（`brush-shell v0.5.0`）作为内建 Shell 引擎，实测常驻内存仅 **~7.2 MB RSS**，统一提供四个标准入口：

| 入口路径 | 模式 | 说明 |
| --- | --- | --- |
| `/bin/bash` | Bash 模式 | 容器默认交互式 Shell（`Dockerfile` `CMD ["/bin/bash"]`，`WORKDIR /root`） |
| `/bin/brush` | Bash 模式 | `brush` 原生名称入口 |
| `/bin/sh` | POSIX `sh` 模式 | 自动前置 `--sh`，广泛用于 Debian 维护脚本与 `/etc/inittab` |
| `/bin/ash` | POSIX `sh` 模式 | BusyBox / Alpine 习惯兼容别名 |

## Bundled Shims：空 `PATH` 也能执行全部 135 个 Direct 工具

在极简容器或 `initramfs` 早期启动阶段，`/bin` 符号链接或 `PATH` 可能尚未配置。RustBox 在 `crates/rustbox/src/shell.rs` 中将全部 `AppletKind::Direct` 工具（`coreutils` + `text` + `archive` + `utils` + `init` + `apt`）注册进 `brush_shell::bundled::install(...)`：

```bash
# 即使清空 PATH，brush 依然直接调度 RustBox 内建的 tar / gzip / find / xargs / grep / sed
PATH="" rustbox sh -c 'printf "c\na\nb\n" | sort | tr a-z A-Z | grep -v "^B$" | sed "s/^/line:/"'
```

### 为什么不启用 `brush-shell/experimental-bundled-coreutils`？
- `brush-shell` 的实验特性会额外拉入一份旧版 `uutils 0.12.0`，造成依赖版本重复与二进制膨胀；
- RustBox 显式关闭该特性，由 `applets::bundled_command_map()` 将统一版本的 `uu_* 0.13.0` 与全部原生 applet 一次性注入 `brush`。

## 交互式环境与 Profile 初始化（`examples/profile`）

镜像将 `examples/profile` 同时安装到 `/etc/profile`（登录 Shell）与 `/etc/bash.bashrc`（非登录交互式 Bash），且严格同时通过 `rustbox bash -n` 与 `rustbox sh -n` 双模式语法校验，提供六项开箱即用体验：

1. **标准提示符与路径**：
   - `export PS1='\u@\h:\w\$ '`
   - 自动包含 `/usr/local/sbin:/usr/local/bin`；若存在 `/usr/local/go/bin` 自动加入 `PATH`。
2. **首次交互式 TTY 欢迎横幅 + 精简版本指纹**：
   - 仅在交互式终端且本会话尚未展示时输出 `/etc/motd` 并紧跟打印 `rustbox -v`（精确到秒显示 UTC 编译时间与目标平台），一眼确认运行的是最新构建镜像。
3. **内置可编程 Tab 自动补全**（采用 `mapfile -t COMPREPLY` 保持 100% `sh`/`bash` 语法兼容）：
   - **内建/命令/变量**：`builtin`/`help`/`enable`（`-b`）、`command`/`which`/`type`（`-c`）、`export`/`unset`/`readonly`（`-v`）
   - **`apt` / `apt-get`**：全部子命令、`list`/`search` 选项，以及从 `/var/lib/dpkg/status` 实时补全已安装包名（用于 `remove`/`purge`/`reinstall`/`show`/`info`/`list`）
   - **`systemctl`**：全部子命令及系统已安装的 `.service` 单元名
   - **`dpkg`**：常用参数、`-i` 文件路径与 `-r`/`-P`/`-L`/`-s` 已安装包名
   - **`rustbox`**：`-v`/`-V`/`--version`/`--list`/`--install` 及全部 139 个内置 applet 名
   > **提示**：`brush` 底层使用 `reedline`，终端里出现的**灰色斜体字**是历史自动联想，按 **`→`（右方向键）** 或 **`Ctrl+E`** 采纳；**`Tab`** 键触发上述参数/文件补全菜单。
4. **显式 OOM（`SIGKILL` / 退出码 `137`）诊断**：
   - `_rustbox_report_oom` 在任意交互命令或 `command-not-found` 返回 `137` 时，自动检查 `/sys/fs/cgroup/memory.events` 中的 `oom_kill` 计数并向 `stderr` 输出明确错误提示，不再静默退回提示符。
5. **毫秒级 `command-not-found` Hook**：
   - 通过 `trap '_rustbox_cnf_hook $? "$BASH_COMMAND"' ERR` 捕获 `127` 退出码（带 `_RUSTBOX_CNF_ACTIVE` 防递归保护），详见 [按需装包、OOM 诊断与维护脚本](/rustbox/flows/command-not-found/)。
6. **登录 Shell 自动加载 `~/.bashrc`**：
   - 当以 `bash -l`（如 SSH / 控制台登录）启动时自动 `source ~/.bashrc`，保证 `install-latest-{go,mise}.sh` 写入的 `PATH` 与 `mise activate bash` 在登录与非登录 Shell 下行为一致。
