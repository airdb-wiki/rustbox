# RustBox Docs

RustBox 是 AIRDB 开源的纯 Rust 单静态二进制用户态底座（`FROM scratch` + 128 个工具 + Bash + PID 1 `init` + 无 systemd 依赖的 `systemctl` + 原生 Debian APT 生态），适用于 AI Agent / 云端代码沙箱、K8s 调试镜像、非特权服务容器与 MicroVM。

本 Wiki 记录 RustBox 的架构设计、子系统实现、使用指南与配置参考，基于 Astro Starlight 与 Mermaid。

## 本地开发与构建

```bash
pnpm install
pnpm dev

# 构建并校验全站内链
CHECK_LINKS=1 pnpm build
```

MIT Licensed | Copyright © airdb.team
