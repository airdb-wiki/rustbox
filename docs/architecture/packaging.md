---
title: 镜像构建、裁剪与 RootFS 打包
description: RustBox 多阶段静态 musl Docker 镜像、双架构 Buildx 发布、Cargo Feature 裁剪以及 Linux RootFS / Initramfs 打包方案
---

RustBox 从第一天起就围绕 **静态单二进制 + `FROM scratch` 零外部层** 设计，同时支持 Docker 镜像、双架构多平台发布与 Linux `initramfs.cpio.gz` 打包。

## 4 阶段 Docker 构建流水线

```mermaid title="Dockerfile 四阶段静态 musl 构建流程" caption="在 rust:1-alpine 中静态编译并组装标准 FHS rootfs，最终产物完全基于 FROM scratch"
flowchart LR
    subgraph S1["Stage 1: builder (rust:1-alpine)"]
        B1["apk add build-base"]
        B2["cargo build --release --locked<br/>--target HOST_TRIPLE<br/>RUSTFLAGS='-C target-feature=+crt-static'"]
        B3["组装 /rootfs<br/>usrmerge (/lib -> usr/lib)<br/>相对软链接 + base-passwd + FHS"]
        B1 --> B2 --> B3
    end

    subgraph S2["Stage 2: base (FROM scratch)"]
        BASE["COPY --from=builder /rootfs /<br/>设置 PATH / HOME / SHELL / TERM"]
    end

    subgraph S3["Stage 3: init (FROM base)"]
        INIT["ENTRYPOINT ['/sbin/init', '--verbose']<br/>容器真实 PID 1"]
    end

    subgraph S4["Stage 4: runtime (FROM base · 默认)"]
        RT["CMD ['/bin/bash']<br/>极简交互 / 沙箱基础镜像"]
    end

    S1 --> S2
    S2 --> S3
    S2 --> S4
```

### 为什么必须显式传入 `--target "${HOST_TRIPLE}"`？
在 Alpine（musl）容器中编译包含 proc-macro crate（如 `uucore_procs`、`async-recursion`）的 Rust 项目时：
- 如果只设 `RUSTFLAGS="-C target-feature=+crt-static"` 而不传 `--target`，Cargo 会把 `+crt-static` 同时应用到**宿主机 proc-macro**，导致 `.so` 动态库链接失败；
- 显式传入 `--target "${HOST_TRIPLE}"`（自动识别为 `x86_64-unknown-linux-musl` 或 `aarch64-unknown-linux-musl`）后，Cargo 仅对目标二进制应用静态链接，proc-macro 保持动态编译，从而同时兼容 `linux/amd64` 与 `linux/arm64`！

## 镜像 RootFS 标准布局

在组装 `/rootfs` 时，`Dockerfile` 与 `Makefile`（`rootfs` 目标）保持一致的 Debian 兼容 FHS 布局：

- **usrmerge 符号链接**：`/lib -> usr/lib`、`/lib64 -> usr/lib64`（确保后续 `apt install` 安装 glibc 及动态库后，ELF 动态链接器路径与 Debian 12 一致）。
- **标准目录树**：`/usr/local/{bin,sbin,lib,share}`、`/run`、`/var/run -> /run`、`/var/log`、`/var/tmp`（`1777`）、`/var/www`、`/tmp`（`1777`）、`/etc/alternatives`、`/var/lib/dpkg/{info,alternatives}`、`/var/lib/apt/lists`、`/var/cache/apt/archives`。
- **预置基础配置**：
  - `/etc/passwd`、`/etc/group`（Debian `base-passwd` 静态系统账号，含 `www-data`、`daemon`、`_apt`、`nobody`/`nogroup`）
  - `/etc/nsswitch.conf`（`passwd/group/shadow: files`、`hosts: files dns`）
  - `/etc/apt/sources.list`（默认 Debian Bookworm 源）
  - `/etc/inittab`、`/etc/issue`、`/etc/motd`、`/etc/profile`、`/etc/bash.bashrc`
- **默认 `PATH`**：`/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`。

## 双架构构建与发布（`linux/amd64` + `linux/arm64`）

在 Apple Silicon（Mac Mini）或 Linux 宿主机上通过 `docker buildx` 一键构建并推送多架构 manifest：

```bash
# 1. 创建多架构 builder（首次执行一次）
docker buildx create --name multiarch --driver docker-container --use
docker buildx inspect --bootstrap

# 2. 同时构建并推送 linux/amd64 与 linux/arm64
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t airdb/rustbox:latest \
  --push .

# 3. 验证 manifest list 同时包含双架构
docker buildx imagetools inspect airdb/rustbox:latest
```

也可以直接复用现有 `docker-compose.yaml` 通过 `bake` 推送双架构：

```bash
IMAGE_NAME=airdb/rustbox docker buildx bake \
  -f docker-compose.yaml \
  --set rustbox.platform=linux/amd64,linux/arm64 \
  --push rustbox
```

## 模块化裁剪矩阵

通过构建参数 `NO_DEFAULT_FEATURES` 与 `FEATURES` 自由裁剪镜像尺寸与攻击面：

| 规格 | Cargo 参数 | Docker 构建参数 | 适用场景 |
| --- | --- | --- | --- |
| **全量沙箱版（默认）** | 默认（128 applets） | 默认 | AI Agent 沙箱、排障镜像、通用基础镜像 |
| **极简 Shell + Init** | `--no-default-features --features init,shell` | `NO_DEFAULT_FEATURES=1 FEATURES=init,shell` | 极简脚本镜像、微型 initramfs |
| **纯 PID 1 守护器** | `--no-default-features --features init` | `NO_DEFAULT_FEATURES=1 FEATURES=init` | 替代 `tini` / `dumb-init` 的极简僵尸回收器 |
| **Init + APT 底座** | `--no-default-features --features init,apt` | `NO_DEFAULT_FEATURES=1 FEATURES=init,apt` | 自定义发行版安装器 / 极小装包环境 |

## 打包 Linux RootFS 与 Initramfs

适用于 QEMU、Firecracker MicroVM 或嵌入式 Linux：

```bash
# 组装可启动 Linux rootfs（默认输出到 ./_install）
make rootfs PREFIX=/tmp/rustbox-rootfs

# 打包为 gzip 压缩的 newc cpio 镜像（rustbox-initramfs.cpio.gz）
make initramfs

# 交叉编译静态 musl 二进制
make musl-x86_64
make musl-aarch64
```
