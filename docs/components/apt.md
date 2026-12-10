---
title: 纯 Rust 包管理器 (rustbox-apt)
description: 64 MB 极低内存全流式 APT / dpkg 客户端、OpenPGP v4 验签、Acquire-By-Hash、Symlink-Slip 防护与全套 Debian 维护脚本工具
---

`crates/rustbox-apt` 让 `FROM scratch` 零依赖容器直接接入完整的 Debian 软件源生态。全栈 **0 `unsafe`** 纯 Rust 实现——内嵌 `ureq + rustls + ring + webpki-roots`（无需 OpenSSL）以及 `ar + tar + flate2 + lzma-rs + ruzstd` 流式解压缩栈，在 **64 MB 内存容器** 中即可完成索引同步与大型软件包安装（峰值内存 `< 2 MB`）。

## 内部模块与全流式安全链路

```mermaid title="rustbox-apt 全流式与供应链安全流水线" caption="OpenPGP 验签 + Acquire-By-Hash + 按需定向加载 (<2MB RAM) + 防 Symlink-Slip 流式解包"
flowchart LR
    SRC["sources.rs<br/>/etc/apt/sources.list (HTTPS)<br/>+ Deb822 .sources<br/>[signed-by / trusted / arch]"] --> REPO["repo.rs & pgp.rs<br/>1. 代理支持 (HTTP/HTTPS_PROXY)<br/>2. RFC 4880 OpenPGP v4 验签 (ring)<br/>3. Acquire-By-Hash + 3 次重试<br/>4. 本地只读/满盘错误即时短路"]
    REPO --> RES["resolver.rs & deb822.rs<br/>load_index_for_targets 定向加载闭包<br/>Pre-Depends / Depends / Provides / 环打破"]
    RES --> DL["64 KB 流式下载 .deb<br/>边下载边算 SHA256 直写磁盘"]
    DL --> UNPACK["deb.rs: 全流式 unpack_deb<br/>1. 防 .. 穿越与 Symlink-Slip 逃逸<br/>2. 保留全部 control.tar.* 元数据<br/>3. 保护核心 RustBox 路径 (+ uptime)<br/>4. 尊重 usrmerge 软链接目录"]
    UNPACK --> CONF["configure_packages<br/>1. 刷新 /sbin/ldconfig<br/>2. 逐个执行 postinst (含 OOM 诊断)<br/>3. ca-certificates 缺失证书自动纯 Rust 合成"]
```

## 1. 极致低内存与高可靠设计

- **全链路流式化（峰值内存 `~250 MB -> < 2 MB`）**：
  - `load_index_for_targets` 以 64 KB 缓冲逐行流式扫描 `*_Packages`，仅将目标包及其传递依赖闭包加载到内存，避免载入 65,000+ 无关包；
  - 下载、SHA256 校验、`Packages.xz` 解压与 `.deb` 解包（`.gz`/`.zst`/`.xz`/`.lzma`）全程流式处理，不把完整 `data.tar.*` 缓冲到 RAM；
  - GitHub Actions CI 强制在 `--memory=64m --memory-swap=64m` 容器下验证 `apt update && apt install -y jq procps nginx`。
- **供应链安全与容错**：
  - **默认 HTTPS 源 + 代理支持**：默认指向 `https://deb.debian.org/debian` 与 `https://security.debian.org/debian-security`，自动读取 `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY`。
  - **纯 Rust RFC 4880 OpenPGP v4 验签（`pgp.rs`）**：复用 `ring::signature` 实现常量时间 **RSA-2048..8192（SHA-256/384/512）** 与 **Ed25519** 验签，支持 `InRelease` 明文规范化验签与 `Release` + `Release.gpg` 分离签名；自动加载 `[signed-by=...]`、`/etc/apt/trusted.gpg`、`/etc/apt/trusted.gpg.d/*.{gpg,asc}` 与 `/usr/share/keyrings/debian-archive-keyring.gpg`（并支持 `RUSTBOX_APT_REQUIRE_PGP=1` 强制验签与 `--allow-unauthenticated` 逃生阀）。
  - **`Acquire-By-Hash: yes` + 3 次退避重试**：解析 `InRelease` 优先请求 `by-hash/SHA256/<hash>`，彻底避免 `deb.debian.org` CDN 同步期的哈希不匹配。
  - **真实错误透出与本地 FS 错误短路**：不再吞掉底层 `Err(_)`；遇到 `Read-only file system` / `PermissionDenied` / `StorageFull` 立即返回一行清晰报错。

---

## 2. `apt` / `apt-get` 命令一览

| 命令 | 说明 |
| --- | --- |
| `apt update [--contents]` | 同步 Debian 软件源 `Packages` 索引（可选同步全量 `Contents` 索引并生成 `.binindex` 旁路缓存） |
| `apt upgrade / full-upgrade / dist-upgrade [-y]` | 流式检测可升级包、解析新增依赖并升级（摘要区分 `NEW` / `UPGRADED` / `REINSTALLED`） |
| `apt bootstrap [PROFILE]` | 一键安装可自由组合的预设工具集：`--min`、`--basic`、`--network`、`--full` |
| `apt install [-y] [-d] [--reinstall] [--allow-unauthenticated] PKG\|.deb...` | 解析传递依赖、校验 SHA256、流式批量解包并执行配置脚本 |
| `apt reinstall [-y] PKG...` | 重新解包并配置已安装软件包 |
| `apt remove / purge PKG...` | 执行 `prerm` 并清理包追踪的全部文件与状态记录 |
| `apt search [--bin \| --file] QUERY` | 按包名/描述检索；`--bin` 仅拉取架构专属 `Contents-<arch>.gz` 并建 ~200 KB `.binindex` 旁路缓存，后续查询 `< 5 ms` |
| `apt show / info [-L] / files PKG...` | 流式定向提取元数据或列出已安装文件列表（等价于 `dpkg -L`） |
| `apt outdated` | 流式对比 `/var/lib/dpkg/status` 与源索引，列出可升级软件包 |
| `apt list [--installed \| --all \| -a \| --repo \| --essential] [FILTER...]` | **默认仅展示已安装软件**（等价 `--installed`）；`--all`/`-a`/`--repo` 查看全量源列表，均支持包名关键词过滤 |
| `apt command-not-found / cnf BIN` | 毫秒级查找命令所属包（内置 ~100 个常用命令表 -> 本地 `.binindex` -> 本地 `*_Packages` 同名包，绝不静默下载 43 MB `Contents`） |
| `apt clean` | 清理 `/var/cache/apt/archives/*.deb` 缓存 |

### 四档可自由组合的 `apt bootstrap` 预设

| Profile | 包含软件包 | 说明 |
| --- | --- | --- |
| `--min`（默认） | `sed`、`grep`、`mawk`、`findutils`、`diffutils`、`debianutils`、`tar`、`gzip`、`ncurses-base`、`file` | 补齐 GNU/Debian Essential 脚本运行时 |
| `--basic` | `ca-certificates`、`curl`、`vim`、`git`、`procps` | 常用开发与日常 CLI 工具 |
| `--network` | `netcat-openbsd` (`nc`)、`iproute2` (`ip`)、`net-tools` (`ifconfig`)、`bind9-dnsutils` (`dig`)、`iputils-ping` (`ping`) | 网络诊断套件 |
| `--full` | 以上全部 + `libc-bin`、`perl-base`、`ncurses-bin` + 全部 `Essential: yes` 包（自动排除核心 RustBox 包） | 接近完整 Debian 基础环境 |

---

## 3. `dpkg` 与安全保护机制

`dpkg` 支持 `-i/--install`、`-r/--remove`、`-P/--purge`、`-l/--list`、`-L/--listfiles`、`-s/--status`、`--configure [-a] [PKG...]`、`--print-architecture`、`--compare-versions V1 OP V2`（完整支持 `lt`/`le`/`eq`/`ne`/`ge`/`gt` 及 `-nl` 空版本比较语义）以及 `-v/--verbose`（开启 `sh -x` + `DEBCONF_DEBUG=developer` 全链路追踪）。

### 核心安全与兼容保障
- **Zip-Slip 与 Symlink-Slip 防护**：`sanitize_archive_path` 拦截所有 `..` 路径穿越，`parent_stays_within_root` 在保留 `usrmerge`（`/lib -> usr/lib`）合法目录软链接的同时，阻断通过 `symlink -> /outside` + `symlink/file` 的目录逃逸攻击。
- **`BUILTIN_PROVIDERS`**：声明内置提供 `dpkg (1.22.0+rustbox)`，防止传递依赖拉取上游 `dpkg` 二进制。
- **核心路径保护（`is_protected_rustbox_path`）**：解包 `.deb` 时自动跳过覆盖：
  `/bin/rustbox`、`/sbin/init`、`/bin/systemctl`、`/usr/bin/systemctl`、`/usr/bin/apt`、`/usr/bin/apt-get`、`/usr/bin/dpkg`、`/usr/bin/dpkg-maintscript-helper`、`/usr/bin/dpkg-realpath`、`/usr/bin/dpkg-statoverride`、`/usr/bin/update-alternatives`、`/usr/bin/uptime`。
- **`ca-certificates` 纯 Rust 兜底（`ensure_ca_certificates_bundle`）**：安装或配置 `ca-certificates` 时，若 `/etc/ca-certificates.conf` 或 `/etc/ssl/certs/ca-certificates.crt` 缺失/为空，自动生成 `/etc/ca-certificates.conf`（使后续手动 `update-ca-certificates` 也可正常执行）并原子合并 `/usr/share/ca-certificates/**/*.crt`。
- **完整控制元数据保留**：提取 `control.tar.*` 中全部控制文件（`preinst`/`postinst`/`prerm`/`postrm`/`config` 权限 `0755`，`templates`/`conffiles`/`triggers`/`shlibs`/`symbols`/`md5sums` 权限 `0644`）。

---

## 4. 内置的 8 个 Debian 维护脚本辅助 Applet

| Applet | 路径 | 核心功能 |
| --- | --- | --- |
| `update-alternatives` | `/usr/bin/update-alternatives` | 纯 Rust 管理 `/etc/alternatives` 与 `/var/lib/dpkg/alternatives`（`--install`、`--remove`、`--set`、`--auto`、`--display`、`--query`） |
| `dpkg-maintscript-helper` | `/usr/bin/dpkg-maintscript-helper` | 支持 `supports`、`rm_conffile`、`mv_conffile`、`symlink_to_dir`、`dir_to_symlink` |
| `dpkg-realpath` | `/usr/bin/dpkg-realpath` | 按 `DPKG_ROOT` / `--root` / `--instdir` 解析符号链接（支持 `-z`/`--zero`） |
| `dpkg-statoverride` | `/usr/bin/dpkg-statoverride` | 管理 `/var/lib/dpkg/statoverride`（`--list`、`--add --update`、`--remove`、`--force`） |
| `invoke-rc.d` | `/usr/sbin/invoke-rc.d` | 容器友好兼容层，尊重 `/usr/sbin/policy-rc.d`，容器内默认跳过安装期守护进程拉起 |
| `update-rc.d` | `/usr/sbin/update-rc.d` | 兼容 SysV runlevel 启用/禁用钩子 |
| `deb-systemd-helper` | `/usr/bin/deb-systemd-helper` | 兼容 systemd unit 启用状态检查与 `multi-user.target.wants` 软链接维护 |
| `deb-systemd-invoke` | `/usr/bin/deb-systemd-invoke` | 容器内默认静默放行安装期服务启停钩子 |
