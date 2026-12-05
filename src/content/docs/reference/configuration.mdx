---
title: 环境变量与配置文件参考
description: RustBox 运行时环境变量、文件系统配置路径以及默认镜像文件清单
---

本页汇总 RustBox 各个子系统识别的环境变量、配置文件路径与运行时状态目录。

## 环境变量参考

| 环境变量 | 所属模块 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `PATH` | 镜像 / Shell | `/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin` | 默认命令搜索路径（`brush` 内建工具在 `PATH=""` 下也可用） |
| `RUSTBOX_AUTO_INSTALL` | `examples/profile` | `prompt` | 控制交互式 `command-not-found` 行为：`prompt`（询问）、`yes`（自动装）、`0`（关闭） |
| `RUSTBOX_INIT_PID` | `rustbox-init` (`halt`/`poweroff`/`reboot`) | `1` | 覆盖电源命令发送信号的目标 PID，用于本地非 PID 1 演练与集成测试 |
| `RUSTBOX_ROOT` | `rustbox-init` (`systemctl`) | `/` | 指定 `systemctl` 查找 unit 与 `/run/rustbox-svc` 的根目录（也可通过 `--root=DIR` 指定） |
| `RUSTBOX_INVOKE_RC_RUN` | `rustbox-apt` (`invoke-rc.d`) | 未设置 | 容器内默认跳过 `invoke-rc.d` 启动服务；设为 `1` 时允许直接执行 `/etc/init.d/<svc>` |
| `DPKG_ROOT` | `rustbox-apt` (`dpkg-realpath`/`dpkg-statoverride`) | `/` | 遵循 Debian 规范的根文件系统覆盖目录 |
| `DPKG_ADMINDIR` | `rustbox-apt` (`dpkg-statoverride`) | `/var/lib/dpkg` | 覆盖 `statoverride` 数据库所在目录 |
| `DEBIAN_FRONTEND` | `rustbox-apt`（自动注入） | `noninteractive` | 运行 `postinst`/`prerm` 维护脚本时自动设置，避免交互式阻塞 |
| `DEBCONF_DEBUG` | `rustbox-apt`（`-v` 模式注入） | — | 在 `apt -v` 或 `dpkg -v --configure` 时自动设为 `developer` |
| `MAINPID` | `rustbox-init` (`systemctl` 自动注入) | 当前服务主 PID | 执行 unit 的 `ExecReload` / `ExecStop` 时自动注入 |

---

## 配置文件与系统目录

| 路径 | 模板来源 | 用途 |
| --- | --- | --- |
| `/etc/inittab` | `examples/inittab.docker` / `examples/inittab` | `rustbox-init` PID 1 进程表 |
| `/etc/init.d/rcS` | `Dockerfile` / `Makefile` 生成 | 默认 `sysinit` 初始化脚本 |
| `/etc/apt/sources.list` | `examples/sources.list` | 默认 Debian Bookworm 软件源（同时支持 `/etc/apt/sources.list.d/*.list` 与 `.sources`） |
| `/etc/passwd` | `examples/passwd` | Debian `base-passwd` 标准静态系统账号（含 `root`、`www-data`、`daemon`、`_apt`、`nobody`） |
| `/etc/group` | `examples/group` | Debian 标准系统用户组（含 `root`、`www-data`、`adm`、`sudo`、`nogroup`） |
| `/etc/nsswitch.conf` | `examples/nsswitch.conf` | glibc 名称服务解析配置（`passwd/group/shadow: files`、`hosts: files dns`） |
| `/etc/issue` | `examples/issue` | 终端登录前系统标识（`Rustbox OSFun/Linux 0.1`） |
| `/etc/motd` | `examples/motd` | 交互式 TTY 首次进入欢迎横幅 |
| `/etc/profile` & `/etc/bash.bashrc` | `examples/profile` | 设置 `PS1`、展示 `/etc/motd` 与注册 `command-not-found` `ERR` Hook |

---

## 运行时状态目录

| 路径 | 维护模块 | 说明 |
| --- | --- | --- |
| `/run/rustbox-svc/<unit>.pid` | `systemctl` | 托管服务主 PID（兼容回退读取 unit 声明的 `PIDFile=`） |
| `/run/rustbox-svc/<unit>.log` | `systemctl` | 服务生命周期 syslog 记录与 stdout/stderr 日志 |
| `/etc/systemd/system/multi-user.target.wants/` | `systemctl` / `deb-systemd-helper` | `enable`/`disable` 维护的开机自启软链接 |
| `/var/lib/apt/lists/` | `rustbox-apt` | 缓存的 `Packages` 与 `Contents-<arch>.gz` 源索引 |
| `/var/cache/apt/archives/` | `rustbox-apt` | 下载并经 SHA256 校验缓存的 `.deb` 包 |
| `/var/lib/dpkg/status` | `rustbox-apt` | 已安装软件包状态数据库 |
| `/var/lib/dpkg/info/` | `rustbox-apt` | `<pkg>.list` 及全部控制文件（`postinst`/`prerm`/`config`/`templates`/`conffiles` 等） |
| `/var/lib/dpkg/statoverride` | `dpkg-statoverride` | 文件属主与权限覆写表 |
| `/etc/alternatives/` & `/var/lib/dpkg/alternatives/` | `update-alternatives` | 同类命令备选软链接与优先级状态库 |
