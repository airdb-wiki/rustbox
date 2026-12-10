---
title: 镜像构建、裁剪与 RootFS 打包
description: RustBox 多阶段静态 musl Docker 镜像、GitHub Actions 双架构 CI/CD、Cargo Feature 裁剪以及 Linux RootFS / Initramfs 打包方案
---

RustBox 围绕 **静态单二进制 + `FROM scratch` 零外部层** 设计，支持多阶段 Docker 镜像、GitHub Actions 自动化双架构 CI/CD 发布以及 Linux `initramfs.cpio.gz` 打包。

## 4 阶段 Docker 构建流水线

```mermaid title="Dockerfile 四阶段静态 musl 构建流程" caption="在 rust:1-alpine 中静态编译并组装标准 FHS rootfs，最终产物完全基于 FROM scratch"
flowchart LR
    subgraph S1["Stage 1: builder (rust:1-alpine)"]
        B1["apk add build-base ca-certificates"]
        B2["cargo build --release --locked<br/>--target HOST_TRIPLE<br/>RUSTFLAGS='-C target-feature=+crt-static'<br/>注入 RUSTBOX_GIT_SHA & RUSTBOX_BUILD_TIME"]
        B3["组装 /rootfs<br/>usrmerge (/lib -> usr/lib) + 相对软链接<br/>base-passwd + CA 根证书 + /etc/os-release<br/>+ /usr/local/bin/install-latest-{go,mise}.sh"]
        B1 --> B2 --> B3
    end

    subgraph S2["Stage 2: base (FROM scratch)"]
        BASE["COPY --from=builder /rootfs /<br/>设置 PATH / HOME / SHELL / TERM<br/>WORKDIR /"]
    end

    subgraph S3["Stage 3: init (FROM base)"]
        INIT["ENTRYPOINT ['/sbin/init', '--verbose']<br/>容器真实 PID 1"]
    end

    subgraph S4["Stage 4: runtime (FROM base · 默认)"]
        RT["WORKDIR /root<br/>CMD ['/bin/bash']<br/>极简交互 / 沙箱基础镜像"]
    end

    S1 --> S2
    S2 --> S3
    S2 --> S4
```

### 为什么必须显式传入 `--target "${HOST_TRIPLE}"`？
在 Alpine（musl）容器中编译包含 proc-macro crate（如 `uucore_procs`、`async-recursion`）的 Rust 项目时：
- 如果只设 `RUSTFLAGS="-C target-feature=+crt-static"` 而不传 `--target`，Cargo 会把 `+crt-static` 同时应用到**宿主机 proc-macro**，导致 `.so` 动态库链接失败；
- 显式传入 `--target "${HOST_TRIPLE}"`（自动识别为 `x86_64-unknown-linux-musl` 或 `aarch64-unknown-linux-musl`）后，Cargo 仅对目标二进制应用静态链接，proc-macro 保持动态编译，原生同时兼容 `linux/amd64` 与 `linux/arm64`。

## 镜像 RootFS 标准布局

在组装 `/rootfs` 时，`Dockerfile` 与 `Makefile`（`rootfs` 目标）保持一致的 Debian 兼容 FHS 布局：

- **usrmerge 符号链接**：`/lib -> usr/lib`、`/lib64 -> usr/lib64`（确保后续 `apt install` 安装 glibc 及动态库后，动态链接器路径与 Debian 12 一致）。
- **完整 FHS 目录树**：`/usr/local/{bin,sbin,lib,share}`、`/opt`、`/srv`、`/home`、`/mnt`、`/run`、`/var/run -> /run`、`/var/log`、`/var/tmp`（`1777`）、`/var/www`、`/tmp`（`1777`）、`/etc/ssl/certs`、`/etc/alternatives`、`/var/lib/dpkg/{info,alternatives}`、`/var/lib/apt/lists`、`/var/cache/apt/archives`。
- **预置基础配置与工具**：
  - `/etc/ssl/certs/ca-certificates.crt`：预置根证书包（~220 KB），`curl`/`git`/`go` 开箱支持 HTTPS。
  - `/etc/os-release`：自动写入 `BUILD_ID`（UTC 构建时间）与 `RUSTBOX_VERSION`。
  - `/etc/passwd`、`/etc/group`（Debian `base-passwd` 静态系统账号）与 `/etc/nsswitch.conf`。
  - `/etc/apt/sources.list`（默认 Debian Bookworm **HTTPS** 源）。
  - `/etc/inittab`、`/etc/issue`、`/etc/motd`、`/etc/profile`、`/etc/bash.bashrc`。
  - `/usr/local/bin/install-latest-go.sh` & `/usr/local/bin/install-latest-mise.sh`（默认位于 `PATH` 中，零 `awk`/`python3` 依赖）。
- **默认工作目录**：`runtime` 阶段为 `WORKDIR /root`（`docker run -it` 直接进入 `~`）；`init` 阶段保持 `WORKDIR /`。
- **默认 `PATH`**：`/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`。

## GitHub Actions CI/CD 与双架构发布

主仓库内置两条自动化流水线：

1. **`.github/workflows/ci.yml`**（每次 Push / PR 触发）：
   - 运行全部 **59 项单元、集成、安全属性与对抗 Fuzz 测试**；
   - 严格 `cargo clippy --workspace --all-targets -- -D warnings` 及最小化 feature 矩阵（`init`、`init,shell`、`init,apt`、`init,archive,utils`）零警告校验；
   - 使用 RustBox 自身 `bash -n` 与 `sh -n` 校验 `examples/profile` 与 `examples/install-latest-{go,mise}.sh`；
   - **64 MB 极低内存端到端容器冒烟测试**（`--memory=64m --memory-swap=64m`）：验证 `WORKDIR=/root`、`rustbox -v`、`/etc/os-release`、CA 证书、FHS 目录、内置 `free`/`ps`/`which`/`gzip`/`zcat`/`find`/`xargs`/`su`、`apt update && apt install -y jq procps nginx`、`uptime` 保护以及 `systemctl start/status/stop nginx`。
2. **`.github/workflows/docker-publish.yml`**（`main` 分支与 `v*` tag 自动触发）：
   - 自动注入 `RUSTBOX_GIT_SHA=${{ github.sha }}` 构建 `linux/amd64` + `linux/arm64` 双架构镜像（`latest`、`init`、`minimal`），自动推送至 **GHCR**（及配置密钥后的 **Docker Hub**）。

### 本地手动双架构构建与指定平台运行

```bash
# 使用 Make 本地构建（自动注入当前 Git SHA）
make docker-build

# 按指定架构通过 Make + Docker Compose 启动交互式 Shell
DOCKER_DEFAULT_PLATFORM=linux/arm64 make compose-shell
DOCKER_DEFAULT_PLATFORM=linux/amd64 make compose-shell

# 手动通过 buildx 推送双架构
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  --build-arg "RUSTBOX_GIT_SHA=$(git rev-parse --short HEAD)" \
  -t airdb/rustbox:latest \
  --push .
```

## 模块化裁剪矩阵

通过构建参数 `NO_DEFAULT_FEATURES` 与 `FEATURES` 自由裁剪镜像尺寸与攻击面：

| 规格 | Cargo 参数 | Docker 构建参数 | 适用场景 |
| --- | --- | --- | --- |
| **全量沙箱版（默认）** | 默认（**139 applets**） | 默认 | AI Agent 沙箱、排障镜像、通用基础镜像 |
| **极简 Shell + Init** | `--no-default-features --features init,shell` | `NO_DEFAULT_FEATURES=1 FEATURES=init,shell` | 极简脚本镜像、微型 initramfs |
| **纯 PID 1 守护器** | `--no-default-features --features init` | `NO_DEFAULT_FEATURES=1 FEATURES=init` | 替代 `tini` / `dumb-init` 的极简僵尸回收器 |
| **Init + APT 底座** | `--no-default-features --features init,apt` | `NO_DEFAULT_FEATURES=1 FEATURES=init,apt` | 自定义发行版安装器 / 极小装包环境 |
| **Init + Archive + Utils** | `--no-default-features --features init,archive,utils` | `NO_DEFAULT_FEATURES=1 FEATURES=init,archive,utils` | 轻量系统诊断 / 压缩解包专用工具镜像 |

## 打包 Linux RootFS 与 Initramfs

适用于 QEMU、Firecracker MicroVM 或嵌入式 Linux：

```bash
# 组装可启动 Linux rootfs（默认输出到 ./_install，含 /etc/os-release 与 CA 证书）
make rootfs PREFIX=/tmp/rustbox-rootfs

# 打包为 gzip 压缩的 newc cpio 镜像（rustbox-initramfs.cpio.gz）
make initramfs

# 交叉编译静态 musl 二进制
make musl-x86_64
make musl-aarch64
```
