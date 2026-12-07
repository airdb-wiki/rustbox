---
title: 按需装包与维护脚本链路
description: 交互式 command-not-found 自动检索装包时序，以及 .deb 维护脚本执行与排障流程
---

RustBox 在保持基础镜像极简的同时，通过两条核心交互链路让用户和 AI Agent 在容器内无缝获得完整的 Debian 体验。

## 1. 交互式 `command-not-found` 按需装包链路

由于 `brush-core 0.6.0` 尚未内置 Bash 的 `command_not_found_handle`，`examples/profile` 利用 `trap ... ERR` 捕获交互式终端中的 `127` 退出码，并与 `apt command-not-found` 协同完成自动检索与安装。

```mermaid title="command-not-found 按需装包时序图" caption="仅在交互式 TTY 触发；命令不存在于源中时静默返回 127，不干扰拼写错误提示"
sequenceDiagram
    actor User as 用户 / AI Agent
    participant Shell as brush (/bin/bash)
    participant Hook as _rustbox_cnf_hook (ERR trap)
    participant APT as apt command-not-found
    participant Mirror as Debian APT Mirror

    User->>Shell: 输入未安装命令（如 jq --version）
    Shell-->>Hook: 退出码 127，触发 ERR trap
    Hook->>Hook: 校验 TTY / 防递归锁 / RUSTBOX_AUTO_INSTALL != 0
    Hook->>APT: apt command-not-found jq（yes 模式附加 -y）

    alt Contents-<arch>.gz 尚未缓存
        APT->>Mirror: 首次按需拉取 Contents-<arch>.gz
        Mirror-->>APT: 返回压缩文件索引
    end

    APT->>APT: 流式检索 bin/sbin 路径并按优先级排序<br/>（优先同名包，过滤 -dbg/-gtk/-tiny 等变体）

    alt 源中不存在该命令（如拼写错误 ipco）
        APT-->>Hook: 静默退出 127
        Hook-->>User: 保持原生 command not found
    else 命中候选包（如 jq）
        APT->>User: 展示候选包、传递依赖与下载大小，询问 [Y/n]
        User-->>APT: 确认 y（或 RUSTBOX_AUTO_INSTALL=yes 自动确认）
        APT->>Mirror: 下载 .deb 并校验 SHA256
        APT->>APT: unpack_deb -> ldconfig -> postinst configure
        APT-->>User: 安装完成，可立即执行命令
    end
```

### 控制参数 `RUSTBOX_AUTO_INSTALL`
| 取值 | 行为 | 推荐场景 |
| --- | --- | --- |
| `prompt`（默认） | 展示包名与依赖体积并询问 `[Y/n]` | 人工交互终端、排障容器 |
| `yes` | 自动附带 `-y` 免确认安装 | AI Agent 沙箱、自动化演示环境 |
| `0` / `off` / `false` | 完全禁用自动查源 | 离线或只读受限容器 |

---

## 2. 维护脚本执行与 `-v` 排障链路

当 `apt install`、`apt reinstall` 或 `dpkg --configure` 执行 Debian 软件包维护脚本（`postinst` / `prerm`）时，RustBox 采用宽容继续 + 明确诊断策略：

1. **标准环境变量注入**：
   - `PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`
   - `DEBIAN_FRONTEND=noninteractive`
   - `DPKG_MAINTSCRIPT_PACKAGE=<pkg>`
   - `DPKG_MAINTSCRIPT_NAME=<script_kind>`
   - `DPKG_RUNNING_VERSION=1.22.0`
2. **失败不再静默**：
   - 若某包 `postinst` 返回非零状态码，立即打印脚本路径与退出码（例如 `W: ca-certificates.postinst (/var/lib/dpkg/info/ca-certificates.postinst) exited with exit status: 1`），`dpkg --configure` 同步返回非零退出码 `1`。
3. **一键开启全量追踪（`-v` / `--verbose`）**：
   - 传入 `-v` 时自动以 `/bin/sh -x` 启动脚本并设置 `DEBCONF_DEBUG=developer`，完整打印每一条执行的 Shell 命令及 debconf 协议交互：
   ```bash
   # 追踪单个已安装包的配置脚本
   dpkg -v --configure ca-certificates

   # 或在重装时直接开启全量追踪
   apt -v reinstall debconf ca-certificates
   ```
