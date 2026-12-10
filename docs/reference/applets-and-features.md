---
title: Applet 清单与 Cargo Features
description: RustBox 默认 139 个 Applet 完整清单、7 大 Cargo Feature 依赖矩阵与新增 Applet 开发规范
---

RustBox 默认编译包含 **139 个 applets**，全部可通过 `rustbox --list` 或 `rustbox --list-full` 查看，并支持通过 7 大 Cargo feature flags 任意裁剪组合。

## Cargo Feature 矩阵

| Feature | 默认开启 | 数量 | 包含内容 |
| --- | --- | --- | --- |
| `coreutils` | 是 | 103 | 聚合 `coreutils-common` + `coreutils-tier1` + `coreutils-unix`（含通用 `/proc/1` 容器感知 `uptime`） |
| `coreutils-common` | 是（经 `coreutils`） | — | 核心文件、目录、权限、校验、文本流工具 |
| `coreutils-tier1` | 是（经 `coreutils`） | — | 扩展系统与批处理工具（`df`、`du`、`env`、`hostname`、`kill`、`more`、`nice`、`nohup`、`nproc`、`sync`、`timeout`、`uptime`、`whoami`） |
| `coreutils-unix` | 是（经 `coreutils`） | — | Unix 权限与设备工具（`chgrp`、`chmod`、`chown`、`chroot`、`groups`、`id`、`install`、`logname`、`mkfifo`、`mknod`、`stat`、`stty`） |
| `shell` | 是 | 4 | `sh`、`ash`、`bash`、`brush`（`brush-shell v0.5.0` + bundled shims） |
| `text` | 是 | 4 | `grep`、`egrep`、`fgrep`、`sed`（纯 Rust `regex` 实现） |
| `archive` | 是 | 4 | `tar`、`gzip`、`gunzip`、`zcat`（复用 `tar`/`flate2`/`lzma-rs`/`ruzstd`，零新增 crate） |
| `utils` | 是 | 7 | `find`、`xargs`、`ps`、`free`、`which`、`clear`、免 PAM `su`（纯标准库 + `libc`） |
| `init` | 是 | 6 | `init`、`linuxrc`、`halt`、`poweroff`、`reboot`、`systemctl` |
| `apt` | 是 | 11 | `apt`、`apt-get`、`dpkg`、`dpkg-maintscript-helper`、`dpkg-realpath`、`dpkg-statoverride`、`update-alternatives`、`invoke-rc.d`、`update-rc.d`、`deb-systemd-helper`、`deb-systemd-invoke` |

### 最小化 Feature 严格 Clippy 校验（CI 强制 0 warning）
```bash
cargo clippy --workspace --all-targets -- -D warnings
cargo clippy -p rustbox --no-default-features --features init -- -D warnings
cargo clippy -p rustbox --no-default-features --features init,shell -- -D warnings
cargo clippy -p rustbox --no-default-features --features init,apt -- -D warnings
cargo clippy -p rustbox --no-default-features --features init,archive,utils -- -D warnings
```

---

## 分类 Applet 速查与 FHS 安装路径

### Shell（`bin/`）
`ash`、`bash`、`brush`、`sh`

### Init 与服务管理
- 根目录：`linuxrc`
- `sbin/`：`halt`、`init`、`poweroff`、`reboot`
- `usr/bin/`：`systemctl`

### APT / dpkg 与维护脚本辅助工具
- `usr/bin/`：`apt`、`apt-get`、`deb-systemd-helper`、`deb-systemd-invoke`、`dpkg`、`dpkg-maintscript-helper`、`dpkg-realpath`、`dpkg-statoverride`、`update-alternatives`
- `usr/sbin/`：`invoke-rc.d`、`update-rc.d`

### 文本工具（`bin/`）
`egrep`、`fgrep`、`grep`、`sed`

### 归档与压缩工具（`bin/`）
`gunzip`、`gzip`、`tar`、`zcat`

### 检索与系统工具
- `bin/`：`ps`、`su`
- `usr/bin/`：`clear`、`find`、`free`、`which`、`xargs`

### Coreutils（103 个，按 FHS 分布在 `bin/`、`usr/bin/`、`usr/sbin/`）
包含 `[`、`arch`、`b2sum`、`base32`、`base64`、`basename`、`basenc`、`cat`、`chgrp`、`chmod`、`chown`、`chroot`、`cksum`、`comm`、`cp`、`csplit`、`cut`、`date`、`dd`、`df`、`dir`、`dircolors`、`dirname`、`du`、`echo`、`env`、`expand`、`expr`、`factor`、`false`、`fmt`、`fold`、`groups`、`head`、`hostid`、`hostname`、`id`、`install`、`join`、`kill`、`link`、`ln`、`logname`、`ls`、`md5sum`、`mkdir`、`mkfifo`、`mknod`、`mktemp`、`more`、`mv`、`nice`、`nl`、`nohup`、`nproc`、`numfmt`、`od`、`paste`、`pathchk`、`pr`、`printenv`、`printf`、`ptx`、`pwd`、`readlink`、`realpath`、`rm`、`rmdir`、`seq`、`sha1sum`、`sha224sum`、`sha256sum`、`sha384sum`、`sha512sum`、`shred`、`shuf`、`sleep`、`sort`、`split`、`stat`、`stty`、`sum`、`sync`、`tac`、`tail`、`tee`、`test`、`timeout`、`touch`、`tr`、`true`、`truncate`、`tsort`、`tty`、`uname`、`unexpand`、`uniq`、`unlink`、`uptime`、`vdir`、`wc`、`whoami`、`yes`。

---

## 如何新增一个 Applet

### 1. 新增一个 `uutils/coreutils` 工具
1. 在 `crates/rustbox/Cargo.toml` 中添加 `uu_<name> = { version = "0.13.0", optional = true }`，并加入对应 feature（`coreutils-common` / `coreutils-tier1` / `coreutils-unix`）。
2. 在 `crates/rustbox/src/coreutils.rs` 中添加一行 `register_uu!(applets, "<feature>", "<name>", <InstallDir>, uu_<name>);`。
3. 运行 `cargo test --workspace` 与 `make check`。

### 2. 新增一个原生 Rust 工具
1. 暴露标准入口函数：`pub fn <name>_main(args: Vec<OsString>) -> i32`（`args[0]` 为 `argv[0]`）。
2. 在 `crates/rustbox/src/applets.rs` 的 `all_applets()` 中注册其 `InstallDir` 与 `AppletKind::Direct(<name>_main)`。
   - 注册后自动同时支持：`argv[0]` 软链接调用、`rustbox <name>` 子命令、`--list`/`--list-full`、`--install`，以及 `brush` 内建 `PATH=""` bundled shim。
3. 在 `crates/rustbox/tests/integration.rs` 补充端到端断言。
