# RustBox Docs

RustBox 是 AIRDB 开源的纯 Rust 单静态二进制用户态底座（`FROM scratch` + 128 个工具 + Bash + PID 1 `init` + 无 systemd 依赖的 `systemctl` + 原生 Debian APT 生态），适用于 AI Agent / 云端代码沙箱、K8s 调试镜像、非特权服务容器与 MicroVM。

本仓库仅维护纯 Markdown 文档，在线站点由共享文档引擎 [`airdb-wiki.github.io`](https://github.com/airdb-wiki/airdb-wiki.github.io) 自动构建并发布至 <https://airdb.wiki/rustbox/>。

## 本地预览与构建

在主站引擎目录执行：

```bash
cd /opt/src/github.com/airdb-wiki/airdb-wiki.github.io

# 本地实时预览
make subsite-dev SOURCE=../rustbox

# 构建并校验全站内链
make subsite-build SOURCE=../rustbox
```

MIT Licensed | Copyright © airdb.team
