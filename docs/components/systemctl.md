---
title: 容器原生服务管理 (systemctl)
description: 无 systemd PID 1 依赖的纯 Rust systemctl 实现：直接解析 .service 单元、/proc 进程树监控与日志追踪
---

在普通 Docker / Kubernetes 容器里运行标准 Debian `systemctl` 时，通常会直接报错：
`System has not been booted with systemd as init system (PID 1). Can't operate.`

`crates/rustbox-init/src/service.rs` 实现了**无 systemd、无 D-Bus 依赖的纯 Rust `systemctl`**，直接解析标准 systemd `.service` 文件管理后台服务，并将 `/usr/bin/systemctl` 与 `/bin/systemctl` 纳入 `.deb` 路径保护，确保不会被上游软件包覆盖。

## 工作原理

```mermaid title="RustBox systemctl 服务管理机制" caption="优先解析标准 systemd .service 单元，直接通过 /proc 与 POSIX 信号完成全生命周期托管"
flowchart LR
    CMD["systemctl <cmd> <unit>"] --> FIND["按优先级查找 <unit>.service<br/>/etc/systemd/system<br/>/lib/systemd/system<br/>/usr/lib/systemd/system"]
    FIND -->|"找到 .service"| PARSE["纯 Rust INI 解析器<br/>Description / Documentation / Type /<br/>PIDFile / ExecStartPre / ExecStart /<br/>ExecReload / ExecStop / Environment / WantedBy"]
    FIND -->|"未找到 .service"| SYSV["仅作兜底回退<br/>/etc/init.d/<unit>"]

    PARSE -->|"start"| START["1. 顺序执行 ExecStartPre<br/>2. setsid 脱离会话启动 ExecStart<br/>3. Type=forking 等待 PIDFile<br/>4. 写入 /run/rustbox-svc/<unit>.pid<br/>5. 记录 syslog 生命周期日志"]
    PARSE -->|"status"| STATUS["扫描 /proc 进程树<br/>汇总 Tasks(limit) / Memory(peak) /<br/>CPU / 运行时长 / CGroup 树 + 底部日志"]
    PARSE -->|"reload"| RELOAD["注入 MAINPID 执行 ExecReload<br/>或发送 SIGHUP"]
    PARSE -->|"stop"| STOP["跳过缺失的 '-' 前缀辅助命令<br/>SIGTERM -> 等待 -> SIGKILL"]
```

## 支持的命令一览

| 命令 | 说明 | 退出码 |
| --- | --- | --- |
| `systemctl status` | 展示容器总览：主机名、PID 1 进程名、已发现/活跃单元数与 `/etc/inittab` 托管项 | `0` |
| `systemctl status <unit...>` | 展示完整 systemd 风格状态详情、进程树、资源统计与最近 10 行日志 | 运行中 `0`，已停止 `3`，未找到 `4` |
| `systemctl start <unit...>` | 依次执行 `ExecStartPre` 与 `ExecStart`（`setsid` 脱离会话运行） | `0` / `1` / `5` |
| `systemctl stop <unit...>` | 执行 `ExecStop` 并以 `SIGTERM` -> `SIGKILL` 优雅停止主进程 | `0` |
| `systemctl restart <unit...>` | `stop` 后重新 `start` | `0` / 非 `0` |
| `systemctl reload <unit...>` | 注入 `$MAINPID` 执行 `ExecReload`，无配置时发送 `SIGHUP` | `0` / `1` |
| `systemctl is-active <unit>` | 检测服务是否存活（支持 `PIDFile=` 回退识别） | 活跃 `0`，非活跃 `3` |
| `systemctl is-enabled <unit>` | 检查 `multi-user.target.wants/<unit>.service` 软链接 | 已启用 `0`，未启用 `1` |
| `systemctl enable / disable <unit...>` | 创建或移除 `multi-user.target.wants` 软链接 | `0` / `1` |
| `systemctl list-units` | 列出所有已发现的 `.service` 单元及其运行状态 | `0` |
| `systemctl daemon-reload` | 兼容无操作钩子 | `0` |
| `systemctl reboot / poweroff / halt` | 委托 `rustbox-init::power` 执行电源过渡 | — |

## 真实 Debian 单元兼容细节（以 `nginx.service` 为例）

- **`Type=forking` 与 `PIDFile=` 双重识别**：启动后最多等待 3 秒读取 `PIDFile`（如 `/run/nginx.pid`）并记录至 `/run/rustbox-svc/nginx.pid`；即使服务是手动启动而非由 `systemctl` 启动，`status` 与 `is-active` 也会回退检查 `PIDFile` 准确识别存活主进程。
- **静默跳过缺失的 `-` 前缀辅助命令**：例如 Debian `nginx.service` 中的 `ExecStop=-/sbin/start-stop-daemon ...`，若容器未安装 `start-stop-daemon`，`systemctl stop` 会静默跳过该可选命令，直接向主进程发送 `SIGTERM`，不输出多余 `command not found` 报错。
- **不误触 SysV `/etc/init.d` 脚本**：只要存在对应的 `.service` 单元，`stop` 与 `reload` 绝不回退执行 `/etc/init.d/<name>`（避免触发缺失 `/lib/init/vars.sh` 与 `/lib/lsb/init-functions` 的脚本报错）。
- **`$MAINPID` 环境变量注入**：执行 `ExecReload` 与 `ExecStop` 时自动注入 `MAINPID`，原生兼容 `/bin/kill -HUP $MAINPID` 写法。
- **显式 OOM（`SIGKILL` / `137`）诊断**：`ExecStartPre`、`ExecReload`、`ExecStop` 等钩子命令若被内核 OOM Killer 终止，明确检查 `/sys/fs/cgroup/memory.events` 并向 `stderr` 输出 OOM 报错。

## `systemctl status` 输出示例

在 TTY 终端下自动启用绿色高亮，管道输出时自动降级为纯文本：

```text
● nginx.service - A high performance web server and a reverse proxy server
     Loaded: loaded (/lib/systemd/system/nginx.service; enabled; preset: enabled)
     Active: active (running) since Sat 2026-12-05 01:14:10 UTC; 3min 12s ago
       Docs: man:nginx(8)
   Main PID: 197 (nginx)
      Tasks: 5 (limit: 26371)
     Memory: 8.4M (peak: 10.2M)
        CPU: 140ms
     CGroup: /rustbox.slice/nginx.service
             ├─197 "nginx: master process /usr/sbin/nginx -g daemon on; master_process on;"
             ├─198 "nginx: worker process"
             └─199 "nginx: worker process"

Dec 05 01:14:10 96261d78ae97 systemd[1]: Starting nginx.service - A high performance web server and a reverse proxy server...
Dec 05 01:14:10 96261d78ae97 systemd[1]: Started nginx.service - A high performance web server and a reverse proxy server.
```

底部日志区会自动合并 `/run/rustbox-svc/<name>.log`（生命周期事件 + stdout/stderr）以及 `/var/log/<name>/error.log`、`/var/log/<name>.log` 的最新日志行。
