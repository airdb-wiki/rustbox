---
title: AI Agent 沙箱与排障实战
description: 将 RustBox 用作 AI Agent 云端代码沙箱底座、Kubernetes Debug 临时容器与非特权服务运行环境的实战指南
---

本页提供 RustBox 在四个高频生产与开发场景下的最佳实践配置。

## 场景 1：AI Agent / 云端代码执行沙箱底座

AI Coding Agent 与云端 Code Interpreter 容器通常需要：**极速冷启动、最小初始攻击面、按需安装工具链、以及不依赖特权模式启动 Web/数据库服务**。

### 推荐容器启动配置
```bash
docker run --rm -it \
  -e RUSTBOX_AUTO_INSTALL=yes \
  -w /workspace \
  -v "$(pwd)":/workspace \
  airdb/rustbox:latest
```

### 典型 Agent 沙箱工作流
```bash
# 1. 初始化源并按需补齐开发基础包
apt update
apt bootstrap --min --basic -y   # sed/grep/awk/find/tar/file + curl/git/vim/ca-certificates/procps

# 2. 按需拉取运行时与 Web 服务
apt install -y python3 jq nginx

# 3. 在普通非特权容器内启动并验证服务
systemctl start nginx
systemctl is-active nginx        # 返回 0 (active)
systemctl status nginx           # 查看进程树、内存、CPU 与错误日志
curl -I http://127.0.0.1:80
```

---

## 场景 2：Kubernetes 现场排障（`kubectl debug`）

线上 `distroless` 或精简 Go/Rust Pod 缺少 Shell 和网络诊断工具时，可直接用 `airdb/rustbox` 挂载临时调试容器：

```bash
kubectl debug -it <target-pod> \
  --image=airdb/rustbox:latest \
  --target=<target-container>
```

进入临时调试容器后：
```bash
# 查看容器自身精确运行时间与宿主机负载
uptime

# 一键装齐网络排障全家桶（nc / ip / ifconfig / dig / ping）
apt update && apt bootstrap --network -y

# 或直接敲缺的命令（如 strace / tcpdump / lsof），触发 command-not-found 现场安装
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
