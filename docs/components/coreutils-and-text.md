---
title: Coreutils、归档与系统工具
description: uutils/coreutils v0.13.0、通用容器感知 uptime，以及原生纯 Rust 文本、归档、检索与系统工具（含免 PAM su）
---

RustBox 的日常命令行工具层涵盖 **118 个常用工具**（不含 Shell / Init / APT），由 4 个可独立裁剪的纯 Rust 模块组成：
- **`coreutils`（103 个）**：基于 `uutils/coreutils v0.13.0` + 通用容器感知 `uptime`
- **`text`（4 个）**：纯 Rust `grep`、`egrep`、`fgrep`、`sed`
- **`archive`（4 个）**：纯 Rust `tar`、`gzip`、`gunzip`、`zcat`（零新增 crate，直接复用 `rustbox-apt` 压缩栈）
- **`utils`（7 个）**：纯 Rust `find`、`xargs`、`ps`、`free`、`which`、`clear` 与 **免 PAM `su`**

---

## 1. `uutils/coreutils` 适配层（`crates/rustbox/src/coreutils.rs`）

通过分层 feature 引入 103 个 `uu_*`（`0.13.0`）applet：
- **`coreutils-common`**：核心文件、目录、权限、校验与文本流工具（`ls`、`cat`、`cp`、`mv`、`rm`、`chmod`、`sha256sum`、`base64`、`dd`、`sort`、`uniq`、`cut`、`tr`、`test`/`[` 等）。
- **`coreutils-tier1`**：扩展系统与批处理工具（`df`、`du`、`env`、`hostname`、`kill`、`more`、`nice`、`nohup`、`nproc`、`sync`、`timeout`、`uptime`、`whoami`）。
- **`coreutils-unix`**：Unix 权限与设备工具（`chgrp`、`chmod`、`chown`、`chroot`、`groups`、`id`、`install`、`logname`、`mkfifo`、`mknod`、`stat`、`stty`）。

每个 `uu_*` 入口均由 `register_uu!` 统一初始化 `SIGPIPE`、Fluent 本地化（`uucore::locale::setup_localization`）并在退出前刷新 `stdout`。

---

## 2. 通用容器感知 `uptime`（`crates/rustbox/src/uptime.rs`）

在标准 Linux 容器里，普通 `uptime` 只能看到宿主机内核启动时长。RustBox 重构了 `uptime`——**移除所有厂商/平台硬编码检测**（不依赖 `/.dockerenv` 或 cgroup 字符串），统一直接读取 `/proc/1/stat`（字段 22 `starttime`，安全解析含空格/括号的 `comm`）与 `/proc/uptime` 计算 PID 1 精确启动时间与运行时长：

```text
 17:00:27 up 21 days 9:20,  0 users,  load average: 0.89, 3.39, 3.67
started 2026-12-04 16:57:24, container up 1 min 20 sec
```

- 原生通吃 **Docker、Podman、Kubernetes、Fly.io Firecracker MicroVM、Kata、gVisor、QEMU 与标准 Linux**。
- 完整兼容 `uptime -p`（`--pretty`）与 `uptime -s`（`--since`）。
- `/usr/bin/uptime` 已纳入 `rustbox-apt` 路径保护，即使通过 `apt install procps` 安装上游工具也不会被覆盖。

---

## 3. 原生纯 Rust 文本工具：`grep` 与 `sed`（`text` Feature）

- **`grep` / `egrep` / `fgrep`**（`crates/rustbox/src/grep.rs`）：支持 BRE（内置 `bre_to_ere`）、`-E`（ERE）、`-F`（字面量）及 `-i`/`-v`/`-n`/`-c`/`-l`/`-L`/`-q`/`-w`/`-x`/`-o`/`-r`/`-R`/`-h`/`-H`/`-e`/`-f`。
- **`sed`**（`crates/rustbox/src/sed.rs`）：支持 `-n`、`-e`（含组合短参数如 `-ne`）、`-f`、`-E`/`-r`、`-i[SUFFIX]`、行号/`$`/`/regex/`/范围/`!` 地址，以及 `s///[g][p][i][N]`（任意分隔符与 `\1`..`\9`/`&`）、`d`、`p`、`q`、`=`、`a`/`i`/`c`、`y///`、`N`、`{ ... }`。

---

## 4. 原生纯 Rust 归档工具：`tar`、`gzip`、`gunzip`、`zcat`（`archive` Feature）

直接复用 `rustbox-apt` 已引入的 `tar`、`flate2`、`lzma-rs`、`ruzstd` 四个 crate（**零额外二进制膨胀**），位于 `crates/rustbox/src/archive.rs`：

- **`tar`**：
  - 支持 `-c` / `-x` / `-t`、`-f FILE`（`-` 为 stdin/stdout）、`-C DIR`、`-z`（gzip）、`-J`（xz）、`--zstd`、`-a`、`-v`、`-O`、`-k`、`--strip-components=N`，并兼容无前导 `-` 的传统写法（如 `tar xzf archive.tar.gz`）。
  - 解压与列目录时**自动按文件魔数识别 `.gz` / `.xz` / `.zst`**（无需显式指定 `-z`/`-J`）；`.xz` 流式落盘解压保持低内存。
  - **严格安全防护**：内置路径规范化（拒绝 `..` 穿越）与 `parent_stays_within_root` 校验（阻断 **Symlink-Slip** 符号链接目录逃逸）。
- **`gzip` / `gunzip` / `zcat`**：支持 `-d`、`-c`、`-k`、`-f`、`-t`、`-1`..`-9` 以及标准输入输出流式管道。

---

## 5. 原生纯 Rust 检索与系统工具（`utils` Feature）

### `find` 与 `xargs`（`crates/rustbox/src/find.rs`）
Debian 维护脚本（如 `ca-certificates`、`libc6`）与日常排障高度依赖 `find` 与 `xargs`，纯 Rust 内置实现覆盖全部高频特性：
- **`find`**：支持多起始路径、`-maxdepth`/`-mindepth`、`-L`、`-name`/`-iname`/`-path`/`-ipath`（通配符 `*`/`?`/`[a-z]`/`[!abc]`）、`-type f|d|l|c|b|p|s`、`-empty`、`-size [+-]N[cwbkMG]`、`-perm [-/]MODE`、完整优先级逻辑表达式 `( )`/`!`/`-not`/`-a`/`-o`，以及 `-print`/`-print0`/`-delete`/`-exec CMD {} \;` 与 `-exec CMD {} +`。
- **`xargs`**：支持 `-0`/`--null`、`-d DELIM`、`-n MAX`、`-L MAX`、`-I REPLACE`、`-r`/`--no-run-if-empty`、`-t` 及 POSIX 引号/转义分词。

### `ps`、`free`、`which`、`clear` 与免 PAM `su`（`crates/rustbox/src/sysutils.rs`）
- **`ps`**：直读 `/proc/<pid>/{stat,status,cmdline}`，仅占 **~3.2 MB RSS**；支持 `ps`、`ps aux` / `ps -aux`、`ps -ef`、`ps -e`/`-A`、`ps -o pid,ppid,user,stat,comm,args`，并自动折叠内部 `--invoke-bundled` 参数，干净显示真实命令行。
- **`free`**：直读 `/proc/meminfo`，支持 `-b`/`-k`/`-m`/`-g`/`-h`/`--si`，输出标准 `Mem:` / `Swap:` 表格。
- **`which`**：支持 `-a`（全部命中）与 `-s`（静默退出码）。
- **`clear`**：零 `ncurses`/`terminfo` 依赖，直接输出标准 ANSI 清屏与回滚缓冲序列（支持 `-x` 跳过回滚清屏、兼容 `-T TERM`）。
- **免 PAM `su`**：针对极简容器缺少 `/etc/pam.d/common-*` 与 `/etc/shadow` 导致上游 Debian `su` 报 `Permission denied` 的痛点，原生实现 BusyBox 风格免 PAM `su`——直接解析 `/etc/passwd` 与 `/etc/group`，支持 `su [-] [-l] [-m|-p] [-s SHELL] [-c CMD] [USER]`，在 `root` 下安全执行 `setgroups`/`setgid`/`setuid`/`chdir`/`exec`，零依赖直通切换用户。
