---
title: 快速上手与 Docker 体验
description: 通过双架构 Docker 镜像或源码快速体验 RustBox 的 139 个内置工具、毫秒级按需装包、非特权 systemctl 与开发工具一键脚本
---

本页介绍如何在 1 分钟内通过 Docker 镜像体验 RustBox，以及如何在本地（macOS / Linux）编译、测试与裁剪。

## 1. 一行命令体验 Docker 镜像

预构建镜像为多阶段静态 musl 编译产物（基于 `FROM scratch`），支持 `linux/amd64` 与 `linux/arm64` 双架构，默认工作目录为 `/root`：

```bash
docker run --rm -it airdb/rustbox
```

进入容器后，你会看到 MOTD 欢迎横幅与精确到秒的构建指纹（如 `RustBox v0.1.0 (built ..., linux-aarch64-musl)`），并直接处于自带可编程 Tab 补全的 `/bin/bash` 交互环境中。

### 开箱即用（无需装包即可直接运行）

```bash
# 1. 查看精简/完整版本指纹与 /etc/os-release
rustbox -v
rustbox --version
cat /etc/os-release

# 2. 直接使用内置系统与归档工具（全部纯 Rust、零外部依赖）
ps -aux          # 仅 ~3.2 MB RSS
free -h          # 实时内存概览
uptime           # 宿主机 + 容器双行精确运行时长
which rustbox
find /etc -maxdepth 1 -name 'os-release' -print0 | xargs -0 grep rustbox
printf 'hello\n' | gzip | zcat
clear

# 3. 免 PAM 直接切换用户（无需 /etc/pam.d/common-* 或 /etc/shadow）
su -s /bin/sh nobody -c 'id'
```

### 体验按需装包、升级与毫秒级 `command-not-found`

```bash
# 1. 同步 HTTPS Debian Bookworm 索引（支持 Acquire-By-Hash、代理与重试）
apt update

# 2. 按需组合安装预设工具集（--min | --basic | --network | --full）
apt bootstrap --basic --network -y

# 3. 安装、重装与升级任意 Debian 软件包（支持 64 MB 极低内存容器）
apt install -y jq nginx
apt reinstall jq
apt upgrade -y

# 4. 查看已安装软件与全量源列表
apt list                 # 默认仅显示已安装（等价 apt list --installed）
apt list --repo nginx    # 查看软件源中匹配包（也可用 -a / --all）
apt outdated
apt files nginx

# 5. 按二进制或文件路径反查所属软件包（--bin 自动建 .binindex 旁路缓存，< 5 ms）
apt search --bin ifconfig
apt search --file /usr/bin/jq
```

### 体验毫秒级 `command-not-found` 自动提示

交互式 Shell 已通过 `/etc/profile` 与 `/etc/bash.bashrc` 注册 `ERR` Hook，并内置 ~100 个高频命令直达表（`ifconfig`、`dig`、`ss`、`vim`、`curl`、`jq`、`htop`、`lsof` 等，**0 ms 命中、不静默拉取几十 MB 索引**）：

```bash
# 直接敲未安装的命令，立即提示对应包并询问安装
ifconfig
# -> ifconfig: not found, available in package 'net-tools'
# -> Do you want to continue? [Y/n]

# 可通过环境变量切换模式：
export RUSTBOX_AUTO_INSTALL=prompt   # 默认：询问 [Y/n]
export RUSTBOX_AUTO_INSTALL=yes      # AI 沙箱全自动安装模式
export RUSTBOX_AUTO_INSTALL=0        # 关闭自动提示
```

### 体验非特权容器原生 `systemctl`

```bash
apt install -y nginx
systemctl start nginx
systemctl status nginx
systemctl reload nginx
systemctl stop nginx
systemctl list-units
```

### 内置开发工具一键安装脚本（`/usr/local/bin`）

镜像已在默认 `PATH` 中内置两个适配极简环境（零 `awk`/`python3` 依赖）的一键安装脚本，安装后自动幂等写入 `~/.bashrc`：

```bash
# 安装最新稳定版 Go（支持 --prefix / --version / --force / --dry-run）
apt install -y curl
install-latest-go.sh

# 安装最新 mise 到 /usr/local/bin/mise（并写入 mise activate bash）
install-latest-mise.sh
```

---

## 2. 使用 Docker Compose 与双架构调试

仓库内置 `docker-compose.yaml` 与 `Makefile` 快捷命令：

```bash
# 本地单架构快速构建与运行
docker compose build rustbox
docker compose run --rm rustbox

# 按指定架构通过 Make + Docker Compose 启动交互式 Shell（如 Apple Silicon 测 amd64）
DOCKER_DEFAULT_PLATFORM=linux/arm64 make compose-shell
DOCKER_DEFAULT_PLATFORM=linux/amd64 make compose-shell

# 以 rustbox-init 作为真实 PID 1 启动容器（挂载 examples/inittab.docker）
docker compose up rustbox-init
docker compose kill -s HUP rustbox-init   # 热重载 /etc/inittab

# 构建并运行极简裁剪版（仅 init + shell）
docker compose --profile minimal run --rm rustbox-minimal
```

---

## 3. 从源码编译与本地测试

### 环境要求
- Rust `1.95.0+`（Edition 2024）

### 常用命令

```bash
# 克隆仓库
git clone https://github.com/airdb/rustbox.git
cd rustbox

# 运行全部 59 项单元、集成、安全属性与对抗 Fuzz 测试
cargo test --workspace

# 严格 Clippy 校验默认及全部最小化 feature 组合（0 warning）
cargo clippy --workspace --all-targets -- -D warnings
make check

# 构建 Release 单二进制（target/release/rustbox）
make

# 列出全部 139 个编译内置的 applet
./target/release/rustbox --list
./target/release/rustbox --list-full
```

### 在本地安全体验 `rustbox-init`（无需重启或虚拟机）

`rustbox-init` 提供 `--dry-run` 与 `--no-pid1-check` 模式，可在 macOS 或 Linux 普通终端安全演练完整生命周期：

```bash
# 1. 仅解析并打印执行计划
cargo run -- init --dry-run -f examples/inittab.local

# 2. 启动非 PID 1 受管会话（仅管理自身子进程，不会调用 kill(-1) 或内核 reboot）
cargo run -- init --no-pid1-check --verbose -f examples/inittab.local

# 3. 另一终端触发优雅重启退出
RUSTBOX_INIT_PID=<上面输出的pid> cargo run -- reboot -n
```

更多镜像构建、CI/CD 发布与双架构打包细节见 [镜像构建、裁剪与 RootFS 打包](/rustbox/architecture/packaging/)。
