---
title: AI Agent 沙箱与排障实战
description: 将 RustBox 用作 64 MB 极低内存 AI Agent 沙箱、Kubernetes Debug 容器、非特权服务环境与开发机底座的实战指南
---

本页提供 RustBox 在四个高频生产与开发场景下的最佳实践配置。

## 场景 1：64 MB 极低内存 AI Agent / 云端代码执行沙箱

AI Coding Agent 与云端 Code Interpreter 容器需要：**极速冷启动、极低内存占用、最小初始攻击面、按需装包，以及不依赖特权模式启动 Web/数据库服务**。

### 推荐容器启动配置
```bash
docker run --rm -it \
  --memory=64m --memory-swap=64m \
  -e RUSTBOX_AUTO_INSTALL=yes \
  -v "$(pwd)":/workspace \
  -w /workspace \
  airdb/rustbox:latest
```

### 典型 Agent 沙箱工作流
```bash
# 1. 开箱确认版本指纹与系统状态（零装包即可用 ps/free/find/tar/gzip/su）
rustbox -v
free -h
ps -aux

# 2. 按需拉取运行时与 Web 服务（全流式 APT 峰值内存 < 2 MB，64 MB 容器稳定通过）
apt update
apt install -y jq nginx

# 3. 在普通非特权容器内启动并验证服务
systemctl start nginx
systemctl is-active nginx        # 返回 0 (active)
systemctl status nginx           # 查看进程树、内存(peak)、CPU 与日志

# 4. 零 PAM 直接切换到普通用户执行隔离任务
su -s /bin/sh nobody -c 'id'
```

### 一键装好 Go / mise 工具链
镜像默认在 `/usr/local/bin` 内置了适配 RustBox 的安装脚本（自动幂等写入 `~/.bashrc`，且开箱预置 `/etc/ssl/certs/ca-certificates.crt` 走 HTTPS）：
```bash
apt install -y curl
install-latest-go.sh             # 自动下载校验最新稳定版 Go 到 /usr/local/go
install-latest-mise.sh           # 自动安装 mise 到 /usr/local/bin/mise 并激活 bash
source ~/.bashrc
```

---

## 场景 2：Kubernetes 现场排障（`kubectl debug`）

线上 `distroless` 或精简 Go/Rust Pod 缺少 Shell 和诊断工具时，可直接用 `airdb/rustbox` 挂载临时调试容器：

```bash
kubectl debug -it <target-pod> \
  --image=airdb/rustbox:latest \
  --target=<target-container>
```

进入临时调试容器后：
```bash
# 无需装包即可先看进程、内存、容器精确运行时长与文件
ps -aux
free -h
uptime
find /var/log -name '*.log' -maxdepth 2

# 需要网络抓包/诊断工具时一键装齐（nc / ip / ifconfig / dig / ping）
apt update && apt bootstrap --network -y

# 或直接敲缺的命令（如 ifconfig / dig / lsof / strace / tcpdump），毫秒级触发安装提示
```

---

## 场景 3：以 `rustbox-init` 作为真实 PID 1 的多进程容器

当容器需要同时托管多个常驻进程、自动回收孤儿僵尸进程、并支持 `SIGHUP` 热重载配置时，使用 `init` 目标镜像：

```bash
# 构建并启动 PID 1 容器
docker build --target init -t rustbox:init .
docker run --rm -it \
  -v "$(pwd)/examples/inittab.docker:/etc/inittab:ro" \
  rustbox:init
```

在 `docker-compose.yaml` 中务必设置 `init: false`，防止 Docker 自动注入 `tini` 抢占 PID 1：

```yaml
services:
  app:
    image: airdb/rustbox:init
    init: false
    stop_signal: SIGTERM
    stop_grace_period: 5s
    volumes:
      - ./my-inittab:/etc/inittab:ro
```

修改 `my-inittab` 后热重载：
```bash
docker compose kill -s HUP app
```

---

## 场景 4：基于 RustBox 派生极简业务镜像

利用多阶段构建与 Cargo feature 裁剪，仅打包业务所需的最小子集：

```dockerfile
# 示例：仅包含 init + shell 的极简自定义镜像
FROM rust:1-alpine AS builder
RUN apk add --no-cache build-base
WORKDIR /src
COPY . .
RUN HOST_TRIPLE="$(rustc -vV | sed -n 's/^host: //p')" && \
    RUSTFLAGS="-C target-feature=+crt-static" \
    cargo build --release --locked --target "${HOST_TRIPLE}" \
      -p rustbox --no-default-features --features init,shell && \
    cp "/src/target/${HOST_TRIPLE}/release/rustbox" /rustbox

FROM scratch
COPY --from=builder /rustbox /bin/rustbox
# 仅放业务二进制与最小链接，零多余工具
ENTRYPOINT ["/bin/rustbox", "init"]
```
