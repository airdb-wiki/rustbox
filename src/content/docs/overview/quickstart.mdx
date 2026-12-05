---
title: 快速上手与 Docker 体验
description: 通过预构建双架构 Docker 镜像或源码快速体验 RustBox 的 Shell、APT 按需装包与非特权 systemctl
---

本页介绍如何在 1 分钟内通过 Docker 镜像体验 RustBox，以及如何在本地（macOS / Linux）编译、测试与裁剪。

## 1. 一行命令体验 Docker 镜像

预构建镜像为多阶段静态 musl 编译产物（最终基于 `FROM scratch`），支持 `linux/amd64` 与 `linux/arm64` 双架构：

```bash
docker run --rm -it airdb/rustbox
```

进入容器后，你将看到 RustBox MOTD 欢迎横幅并处于 `/bin/bash`（`brush-shell`）交互环境中。

### 体验按需装包与 `bootstrap`

```bash
# 1. 拉取 Debian Bookworm 索引
apt update

# 2. 按需组合安装预设工具集（--min | --basic | --network | --full）
apt bootstrap --min --basic --network -y

# 3. 安装或重装任意 Debian 软件包
apt install -y jq nginx
apt reinstall jq

# 4. 按二进制或文件路径反查所属软件包
apt search --bin ifconfig
apt search --file /usr/bin/jq

# 5. 检查可升级包与已安装包文件列表
apt outdated
apt files nginx
```

### 体验 `command-not-found` 自动提示

交互式 Shell 已通过 `/etc/profile` 与 `/etc/bash.bashrc` 注册 `ERR` Hook：

```bash
# 输入尚未安装的命令（如 dig / jq / vim）
jq --version
# 自动检索 Contents 索引 -> 提示所属包与依赖体积 -> 确认 [Y/n] 后直接安装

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

`systemctl status nginx` 将直接解析 `/lib/systemd/system/nginx.service` 并实时输出 `Loaded (preset)`、`Active (since ...)`、`Docs`、`Main PID`、`Tasks (limit)`、`Memory (peak)`、`CPU`、`CGroup` 进程树及底部日志。

---

## 2. 使用 Docker Compose

仓库内置 `docker-compose.yaml`，提供三种服务形态：

```bash
# 构建默认镜像并启动交互式 Shell
docker compose build rustbox
docker compose run --rm rustbox

# 以 rustbox-init 作为真实 PID 1 启动容器（挂载 examples/inittab.docker）
docker compose up rustbox-init

# 向 PID 1 发送 SIGHUP 热重载 /etc/inittab
docker compose kill -s HUP rustbox-init

# 构建并运行极简裁剪版（仅 init + shell）
docker compose --profile minimal run --rm rustbox-minimal
```

指定目标架构运行（如在 Apple Silicon 上测试 `amd64`）：

```bash
DOCKER_DEFAULT_PLATFORM=linux/amd64 docker compose run --rm rustbox
# 或直接使用 docker run
docker run --rm -it --platform linux/amd64 airdb/rustbox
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

# 运行全部 37 项单元与集成测试
cargo test --workspace

# 校验默认及最小化 feature 组合（要求 0 warning）
make check

# 构建 Release 单二进制（target/release/rustbox）
make

# 列出所有编译内置的 applet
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

更多镜像构建与双架构发布细节见 [镜像构建、裁剪与 RootFS 打包](/rustbox/architecture/packaging/)。
