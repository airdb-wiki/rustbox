---
title: 纯 Rust 包管理器 (rustbox-apt)
description: 零外部依赖的纯 Rust APT / dpkg 客户端、传递依赖解析器、.deb 解包与全套 Debian 维护脚本辅助工具
---

`crates/rustbox-apt` 让 `FROM scratch` 零依赖容器直接接入完整的 Debian 软件源生态。全栈纯 Rust 实现——内嵌 `ureq + rustls + webpki-roots`（无需预装 OpenSSL 或系统 CA 证书即可发起 HTTPS 请求）以及 `ar + tar + flate2 + xz2 + zstd` 解压缩栈。

## 内部模块与安装链路

```mermaid title="rustbox-apt 包解析、下载、解包与配置流水线" caption="严格先批量解包所有依赖（确保动态库就位），再统一 ldconfig 与按序运行 postinst"
flowchart LR
    SRC["sources.rs<br/>/etc/apt/sources.list<br/>+ Deb822 .sources"] --> REPO["repo.rs<br/>HTTPS 拉取 InRelease /<br/>Packages(.xz/.gz) / Contents.gz"]
    REPO --> RES["resolver.rs & deb822.rs<br/>Pre-Depends / Depends / Provides /<br/>'|' 备选 / 环打破 / 版本比较"]
    RES --> DL["下载 .deb 到 /var/cache/apt/archives<br/>SHA256 校验与缓存复用"]
    DL --> UNPACK["deb.rs: 批量 unpack_deb<br/>1. 保留全部 control.tar.* 元数据<br/>2. 保护核心 RustBox 路径<br/>3. 尊重 usrmerge 符号链接目录<br/>4. 写入 /var/lib/dpkg/status & .list"]
    UNPACK --> CONF["configure_packages<br/>1. 刷新 /sbin/ldconfig<br/>2. 逐个执行 postinst configure<br/>3. 失败打印退出码与 -v 追踪提示"]
```

## 1. `apt` / `apt-get` 命令一览

| 命令 | 说明 |
| --- | --- |
| `apt update [--contents]` | 同步 Debian 软件源 `Packages` 索引（可选同步 `Contents-<arch>.gz` 文件反查索引） |
| `apt bootstrap [PROFILE]` | 一键安装可自由组合的预设工具集：`--min`、`--basic`、`--network`、`--full` |
| `apt install [-y] [-d] [--reinstall] PKG\|.deb...` | 解析传递依赖、校验 SHA256、批量解包并执行配置脚本 |
| `apt reinstall [-y] PKG...` | 重新解包并配置已安装软件包（摘要区分展示 `NEW` 与 `REINSTALLED`） |
| `apt remove / purge PKG...` | 执行 `prerm` 并清理包追踪的全部文件与状态记录 |
| `apt search [--bin \| --file] QUERY` | 按包名/描述检索，或流式检索 `Contents-<arch>.gz` 反查二进制/文件路径所属包 |
| `apt show / info [-L] / files PKG...` | 查看元数据或列出已安装文件列表（等价于 `dpkg -L`） |
| `apt outdated` | 对比 `/var/lib/dpkg/status` 与源索引，列出可升级软件包 |
| `apt list [--installed \| --essential]` | 列出全部/已安装/Essential 软件包 |
| `apt command-not-found / cnf BIN` | 按二进制名反查最高优先级软件包并引导安装（未命中静默返回 `127`） |
| `apt clean` | 清理 `/var/cache/apt/archives/*.deb` 缓存 |

### 四档可自由组合的 `apt bootstrap` 预设

| Profile | 包含软件包 | 说明 |
| --- | --- | --- |
| `--min`（默认） | `sed`、`grep`、`mawk`、`findutils`、`diffutils`、`debianutils` (`which`)、`tar`、`gzip`、`ncurses-base`、`file` | 补齐 Debian Essential 脚本运行时 |
| `--basic` | `ca-certificates`、`curl`、`vim`、`git`、`procps` | 常用开发与日常 CLI 工具 |
| `--network` | `netcat-openbsd` (`nc`)、`iproute2` (`ip`)、`net-tools` (`ifconfig`)、`bind9-dnsutils` (`dig`)、`iputils-ping` (`ping`) | 网络诊断套件 |
| `--full` | 以上全部 + `libc-bin`、`perl-base`、`ncurses-bin` + 全部 `Essential: yes` 包（自动排除 `apt`/`bash`/`coreutils`/`dash`/`dpkg`/`init` 等避免覆盖 RustBox） | 接近完整 Debian 基础环境 |

---

## 2. `dpkg` 与保护机制

`dpkg` 支持 `-i/--install`、`-r/--remove`、`-P/--purge`、`-l/--list`、`-L/--listfiles`、`-s/--status`、`--configure [-a] [PKG...]`、`--print-architecture`、`--compare-versions V1 OP V2`（完整支持 `lt`/`le`/`eq`/`ne`/`ge`/`gt` 及 `lt-nl`/`le-nl`/`ge-nl`/`gt-nl` 空版本比较语义）以及 `-v/--verbose`（开启 `sh -x` + `DEBCONF_DEBUG=developer` 全链路追踪）。

### 核心保护策略
- **`BUILTIN_PROVIDERS`**：声明内置提供 `dpkg (1.22.0+rustbox)`，防止传递依赖（如 `grep`/`gzip` 的 `dpkg (>= 1.15.4)`）拉取上游 `dpkg` 二进制。
- **路径覆盖保护（`is_protected_rustbox_path`）**：解包 `.deb` 时自动跳过覆盖以下核心入口，防止破坏 RustBox 运行栈：
  `/bin/rustbox`、`/sbin/init`、`/bin/systemctl`、`/usr/bin/systemctl`、`/usr/bin/apt`、`/usr/bin/apt-get`、`/usr/bin/dpkg`、`/usr/bin/dpkg-maintscript-helper`、`/usr/bin/dpkg-realpath`、`/usr/bin/dpkg-statoverride`、`/usr/bin/update-alternatives`。
- **usrmerge 目录保护**：遇到已存在的指向目录的符号链接（如 `/lib -> usr/lib`、`/lib64 -> usr/lib64`），绝不替换为普通目录。
- **完整控制元数据保留**：提取 `control.tar.*` 中全部控制文件（`preinst`/`postinst`/`prerm`/`postrm`/`config` 权限 `0755`，`templates`/`conffiles`/`triggers`/`shlibs`/`symbols`/`md5sums` 权限 `0644`），保障 `debconf` 等包顺利配置。

---

## 3. 内置的 8 个 Debian 维护脚本辅助 Applet

| Applet | 路径 | 核心功能 |
| --- | --- | --- |
| `update-alternatives` | `/usr/bin/update-alternatives` | 纯 Rust 管理 `/etc/alternatives` 与 `/var/lib/dpkg/alternatives`（`--install`、`--remove`、`--set`、`--auto`、`--display`、`--query`，保障 `vim`、`awk`、`which` 等命令链接自动创建） |
| `dpkg-maintscript-helper` | `/usr/bin/dpkg-maintscript-helper` | 支持 `supports`、`rm_conffile`、`mv_conffile`、`symlink_to_dir`、`dir_to_symlink` |
| `dpkg-realpath` | `/usr/bin/dpkg-realpath` | 按 `DPKG_ROOT` / `--root` / `--instdir` 解析符号链接（支持 `-z`/`--zero`） |
| `dpkg-statoverride` | `/usr/bin/dpkg-statoverride` | 管理 `/var/lib/dpkg/statoverride`，支持 `--list`（含 `*`/`?` 通配符）、`--add --update`（`chown`/`chmod`）、`--remove`、`--force` |
| `invoke-rc.d` | `/usr/sbin/invoke-rc.d` | 容器友好兼容层，尊重 `/usr/sbin/policy-rc.d`，容器内默认跳过安装期守护进程拉起 |
| `update-rc.d` | `/usr/sbin/update-rc.d` | 兼容 SysV runlevel 启用/禁用钩子 |
| `deb-systemd-helper` | `/usr/bin/deb-systemd-helper` | 兼容 systemd unit 启用状态检查与 `multi-user.target.wants` 软链接维护 |
| `deb-systemd-invoke` | `/usr/bin/deb-systemd-invoke` | 容器内默认静默放行安装期服务启停钩子 |
