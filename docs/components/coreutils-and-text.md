---
title: Coreutils 与文本工具
description: uutils/coreutils v0.13.0 集成、容器感知双行 uptime 以及原生纯 Rust grep / sed 实现
---

RustBox 的日常命令行工具层由两部分组成：社区成熟的 **`uutils/coreutils v0.13.0`**（103 个工具）以及本项目原生纯 Rust 实现的 **容器感知 `uptime`** 与 **`grep` / `egrep` / `fgrep` / `sed`**（4 个文本工具）。

## 1. `uutils/coreutils` 适配层（`crates/rustbox/src/coreutils.rs`）

RustBox 通过分层 feature 引入 103 个 `uu_*`（`0.13.0`）applet：

- **`coreutils-common`**（默认核心文件与文本流工具）：`cat`、`cp`、`mv`、`rm`、`ls`、`mkdir`、`rmdir`、`ln`、`touch`、`chmod`、`chown`、`head`、`tail`、`wc`、`sort`、`uniq`、`cut`、`tr`、`tee`、`echo`、`printf`、`env`、`sleep`、`seq`、`true`、`false`、`test`、`[`、`basename`、`dirname`、`realpath`、`readlink`、`pwd`、`uname`、`date`、`mktemp`、`sha256sum`、`md5sum`、`base64`、`dd`、`df`、`du`、`stat`、`sync`、`timeout` 等。
- **`coreutils-tier1`**（扩展批处理与校验工具）：`b2sum`、`cksum`、`comm`、`csplit`、`expand`、`unexpand`、`factor`、`fmt`、`fold`、`join`、`nl`、`numfmt`、`od`、`paste`、`pr`、`ptx`、`shuf`、`split`、`sum`、`tac`、`tsort` 等。
- **`coreutils-unix`**（Unix 系统管理工具）：`chgrp`、`chroot`、`groups`、`hostid`、`hostname`、`id`、`kill`、`logname`、`mkfifo`、`mknod`、`nice`、`nohup`、`nproc`、`pinky`、`stdbuf`、`stty`、`tty`、`uptime`、`users`、`who`、`whoami` 等。

### 统一适配宏 `register_uu!`
所有 `uu_*` 工具均通过 `register_uu!` 宏包装为标准 `fn(Vec<OsString>) -> i32` 入口，自动完成：
1. `uucore::signals::enable_pipe_errors()` / `SIGPIPE` 行为初始化；
2. `uucore::locale::setup_localization(name)` Fluent 本地化加载；
3. 执行 `uu_<name>::uumain(args)`；
4. 显式刷新 `stdout`（`finalize_uutil()`）。

---

## 2. 容器感知 `uptime`（`crates/rustbox/src/uptime.rs`）

在标准 Linux 容器里，普通 `uptime` 只能看到宿主机内核启动以来的运行时间（例如 `up 21 days`），看不到容器自身的真实启动时间。

RustBox 包装了 `uu_uptime`，在 Linux 容器环境下自动读取 `/proc/1/stat`（第 22 字段 `starttime`，正确处理含空格与括号的 `comm`）与 `/proc/uptime`，额外输出容器启动时间与精确运行时长：

```text
 17:00:27 up 21 days 9:20,  0 users,  load average: 0.89, 3.39, 3.67
started 2026-12-04 16:57:24, container up 1 min 20 sec
```

- 完整兼容 `uptime -p`（`--pretty`）与 `uptime -s`（`--since`）。
- 在非 Linux 平台（如 macOS）下自动回退至标准行为，保持 0 warning。

---

## 3. 原生纯 Rust `grep` 与 `sed`（`text` Feature）

许多 Debian 软件包的 `postinst` 维护脚本与日常 Shell 管道在安装 GNU `grep`/`sed` 之前就需要基础文本检索和流替换能力。RustBox 基于 `regex` crate 原生实现了这两套高频工具：

### `grep` / `egrep` / `fgrep`（`crates/rustbox/src/grep.rs`）
- **模式**：默认基础正则 BRE（内置 `bre_to_ere` 自动转换为 Rust `regex` 语法）、`-E` 扩展正则 ERE（`egrep`）、`-F` 固定字面量（`fgrep`）。
- **常用参数**：`-i`（忽略大小写）、`-v`（反选）、`-n`（显示行号）、`-c`（仅统计匹配数）、`-l`/`-L`（仅输出匹配/未匹配文件名）、`-q`（静默判断退出码）、`-w`（整词匹配）、`-x`（整行匹配）、`-o`（仅输出命中片段）、`-r`/`-R`（递归目录）、`-h`/`-H`（控制文件名前缀）、`-e PATTERN`、`-f FILE`。
- **退出码**：命中返回 `0`，未命中返回 `1`，发生读取或语法错误返回 `2`。

### `sed`（`crates/rustbox/src/sed.rs`）
- **常用参数**：`-n` / `--quiet` / `--silent`、`-e SCRIPT`（支持组合短参数如 `-ne`）、`-f FILE`、`-E`/`-r`（扩展正则）、`-i[SUFFIX]`（原地修改与备份）。
- **地址支持**：行号、`$` 末行、`/regex/` 正则地址、`addr1,addr2` 范围地址以及 `!` 地址取反。
- **核心命令**：`s/pat/rep/[g][p][i][N]`（支持任意分隔符如 `s|a|b|g` 与捕获组 `\1`..`\9`、`&`）、`d`、`p`、`q`、`=`、`a`、`i`、`c`、`y/src/dst/`、`N` 以及 `{ ... }` 命令块。
