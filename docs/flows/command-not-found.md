---
title: 按需装包、OOM 诊断与维护脚本
description: 毫秒级 command-not-found 三级查表时序、显式 OOM (SIGKILL/137) 诊断以及 .deb 维护脚本追踪流程
---

RustBox 在保持基础镜像极简的同时，通过三条核心运行时链路让用户和 AI Agent 在极低内存容器内也能获得丝滑、可诊断的完整 Debian 体验。

## 1. 毫秒级 `command-not-found` 按需装包链路

由于 `brush-core 0.6.0` 尚未内置 Bash 的 `command_not_found_handle`，`examples/profile` 利用 `trap ... ERR` 捕获交互式终端中的 `127` 退出码，并与 `apt command-not-found` 协同完成按需查找与安装。

为避免敲错命令或首次查询时静默下载 43 MB Debian `Contents`，`apt command-not-found` 采用**三级零网络阻塞查找策略**：

```mermaid title="毫秒级 command-not-found 按需装包时序图" caption="绝不因交互式拼写错误静默下载 43 MB Contents；高频命令 0 ms 直达"
sequenceDiagram
    actor User as 用户 / AI Agent
    participant Shell as brush (/bin/bash)
    participant Hook as _rustbox_cnf_hook (ERR trap)
    participant APT as apt command-not-found
    participant Mirror as Debian HTTPS Mirror

    User->>Shell: 输入未安装命令（如 ifconfig）
    Shell-->>Hook: 退出码 127，触发 ERR trap
    Hook->>Hook: 校验 TTY / 防递归锁 / RUSTBOX_AUTO_INSTALL != 0
    Hook->>APT: apt command-not-found ifconfig（yes 模式附加 -y）

    APT->>APT: 1. 查内置 ~100 个常用命令表（0 ms，如 ifconfig -> net-tools）
    APT->>APT: 2. 若未命中且本地有 .binindex，扫 ~200 KB 旁路缓存（< 5 ms）
    APT->>APT: 3. 若未命中且本地有 *_Packages，查精确同名包（< 30 ms）

    alt 三级均未命中（如拼写错误）
        APT-->>Hook: 立即静默退出 127（不阻塞下载）
        Hook-->>User: 保持原生 command not found
    else 命中候选包（如 net-tools）
        APT->>User: 展示候选包、传递依赖与下载大小，询问 [Y/n]
        User-->>APT: 确认 y（或 RUSTBOX_AUTO_INSTALL=yes 自动确认）
        opt 本地尚无 *_Packages 缓存
            APT->>Mirror: 自动执行 apt update（Acquire-By-Hash + OpenPGP 验签）
        end
        APT->>Mirror: 64 KB 流式下载 .deb 并校验 SHA256
        APT->>APT: 流式 unpack_deb -> ldconfig -> postinst configure
        APT-->>User: 安装完成，可立即执行命令
    end
```

### 控制参数 `RUSTBOX_AUTO_INSTALL`
| 取值 | 行为 | 推荐场景 |
| --- | --- | --- |
| `prompt`（默认） | 展示包名与依赖体积并询问 `[Y/n]` | 人工交互终端、排障容器 |
| `yes` | 自动附带 `-y` 免确认安装 | AI Agent 沙箱、自动化演示环境 |
| `0` | 完全禁用自动查源 | 离线或只读受限容器 |

> 如需检索冷门命令所属的 Debian 包，可主动执行 `apt search --bin <cmd>`——它会仅下载架构专属 `Contents-<arch>.gz`（自动跳过 32.4 MB 的 `Contents-all.gz`）并生成 ~200 KB 的 `.binindex` 旁路索引，之后所有 `--bin` 与 `command-not-found` 查询都在 `< 5 ms` 内完成。

---

## 2. 显式 OOM（`SIGKILL` / 退出码 `137`）诊断链路

在 64–256 MB 小内存容器或 MicroVM 中，一旦子进程触发内核 OOM Killer（`SIGKILL`），传统 Shell 往往只静默退回提示符。RustBox 在三个关键位置统一增加了 OOM 显式诊断：

1. **交互式 Shell & `command-not-found`（`examples/profile`）**：`_rustbox_report_oom` 检测到退出码 `137` 时，自动读取 `/sys/fs/cgroup/memory.events` 中的 `oom_kill` 计数，并向 `stderr` 输出清晰提示：
   `E: '<cmd>' was killed by the OOM Killer (SIGKILL / exit 137; cgroup oom_kill=1). Increase container memory limit.`
2. **Debian 维护脚本执行器（`crates/rustbox-apt/src/deb.rs`）**：`run_maint_script` 检测到 `signal() == Some(9)` 或 `code() == Some(137)` 时，输出带 cgroup `oom_kill` 计数的明确报错。
3. **`systemctl` 钩子命令（`crates/rustbox-init/src/service.rs`）**：`ExecStartPre` / `ExecReload` / `ExecStop` 遭遇 `SIGKILL` / `137` 时明确向 `stderr` 报告 OOM。

---

## 3. 维护脚本执行与 `-v` 排障链路

当 `apt install`、`apt reinstall`、`apt upgrade` 或 `dpkg --configure` 执行 Debian 软件包维护脚本（`postinst` / `prerm`）时：

1. **标准环境变量注入**：
   - `PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`
   - `DEBIAN_FRONTEND=noninteractive`
   - `DPKG_MAINTSCRIPT_PACKAGE=<pkg>`、`DPKG_MAINTSCRIPT_NAME=<script_kind>`、`DPKG_RUNNING_VERSION=1.22.0`
2. **失败不再静默**：
   - 若某包 `postinst` 返回非零状态码，立即打印脚本路径与退出码，`dpkg --configure` 同步返回非零退出码 `1`。
   - 对 `ca-certificates` 等常见包，若因缺 `debconf` 导致未生成 `/etc/ca-certificates.conf` 或 `/etc/ssl/certs/ca-certificates.crt`，`deb.rs` 会自动纯 Rust 兜底生成。
3. **一键开启全量追踪（`-v` / `--verbose`）**：
   - 传入 `-v` 时自动以 `/bin/sh -x` 启动脚本并设置 `DEBCONF_DEBUG=developer`，完整打印每一条执行的 Shell 命令及 debconf 协议交互：
   ```bash
   # 追踪单个已安装包的配置脚本
   dpkg -v --configure ca-certificates

   # 或在重装时直接开启全量追踪
   apt -v reinstall debconf ca-certificates
   ```
