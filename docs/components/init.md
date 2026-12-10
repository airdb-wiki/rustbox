---
title: PID 1 初始化与电源管理
description: rustbox-init 的单线程异步信号安全设计、BusyBox 兼容 /etc/inittab 状态机、信号协议与本地安全测试
---

`crates/rustbox-init` 是 RustBox 原生实现的 BusyBox 兼容 PID 1 初始化与电源管理套件，提供 `init`、`linuxrc`、`halt`、`poweroff`、`reboot` 五个经典入口（以及容器原生 `systemctl`，见[独立章节](/rustbox/components/systemctl/)）。

## 设计不变量：单线程 + 异步信号安全

- **仅依赖 `libc`**：绝对不启动 Tokio 运行时或后台线程，避免多线程进程在 `fork`/`pre_exec` 时发生死锁。
- **POSIX Self-Pipe 信号监视器（`signals.rs`）**：信号处理函数 `handle_signal` 仅写入 `AtomicBool` 标志位并向 self-pipe 写入 1 字节唤醒主循环，严格只调用异步信号安全系统调用。
- **`pre_exec` 子进程准备（`process.rs`）**：子进程 `exec` 前仅调用 `setsid`、`open`、`dup2`、`close`、`ioctl(TIOCSCTTY)`、`_exit` 并重置默认信号掩码。
- **非 PID 1 安全护栏**：使用 `--no-pid1-check` 本地测试时，**绝不调用 `kill(-1, ...)` 或内核 `reboot(2)`**，仅终止自身追踪的子进程并正常返回 `0`。

## PID 1 启动与守护状态机

```mermaid title="rustbox-init 严格阶段状态机" caption="完整复刻 BusyBox init/init.c 的启动阶段顺序、僵尸进程回收与优雅关机链路"
stateDiagram-v2
    [*] --> ParseInittab: 加载 /etc/inittab (缺失则用内置默认表)
    ParseInittab --> Sysinit: 1. sysinit (阻塞顺序执行)
    Sysinit --> Wait: 2. wait (阻塞顺序执行)
    Wait --> Once: 3. once (异步启动不阻塞)
    Once --> Supervise: 4. 启动 respawn / askfirst 守护循环

    state Supervise {
        [*] --> PollPipe: poll(self-pipe) + waitpid(-1, WNOHANG)
        PollPipe --> ReapZombie: 收到 SIGCHLD / 回收任意孤儿僵尸进程
        ReapZombie --> BackoffRespawn: 若为托管进程则按崩溃退避重启
        BackoffRespawn --> PollPipe
        PollPipe --> ReloadInittab: 收到 SIGHUP 热重载 /etc/inittab
        ReloadInittab --> PollPipe
        PollPipe --> CtrlAltDel: 收到 SIGINT 执行 ctrlaltdel
        CtrlAltDel --> PollPipe
    }

    Supervise --> Shutdown: SIGUSR1 (halt) / SIGUSR2 (poweroff) / SIGTERM (reboot)
    Supervise --> ExecRestart: SIGQUIT (exec restart 条目替换 PID 1)

    Shutdown --> RunShutdownHooks: 执行 shutdown 清理条目
    RunShutdownHooks --> TerminateChildren: SIGTERM -> 宽限等待 -> SIGKILL
    TerminateChildren --> KernelReboot: PID 1 调用 sync() + reboot(2) / 非 PID 1 返回 0
    KernelReboot --> [*]
```

## `/etc/inittab` 语法与 8 种 Action

每行格式为 `<id>:<runlevels>:<action>:<process>`（`runlevels` 字段按 BusyBox 惯例忽略；`id` 为控制台 TTY 路径如 `tty1` 或留空）：

| Action | 阶段与行为说明 |
| --- | --- |
| `sysinit` | 开机最先同步顺序执行，全部完成后进入 `wait` |
| `wait` | 在 `sysinit` 之后同步顺序执行，等待退出 |
| `once` | 在 `wait` 之后异步拉起，不等待退出 |
| `respawn` | 常驻托管，子进程退出后自动重启（带快速崩溃退避防风暴） |
| `askfirst` | 同 `respawn`，拉起前打印 `Please press Enter to activate this console.` 等待回车 |
| `ctrlaltdel` | 收到 `SIGINT` 时同步执行 |
| `shutdown` | 停机/重启前同步执行的清理命令（如 `umount`、`swapoff`） |
| `restart` | 收到 `SIGQUIT` 时 `exec` 替换当前 PID 1 进程 |

若 `/etc/inittab` 不存在，自动回退到与 BusyBox 一致的内置默认表（`::sysinit:/etc/init.d/rcS`、`::askfirst:-/bin/sh`、`::ctrlaltdel:/sbin/reboot`、`::shutdown:/bin/umount -a -r`、`::restart:/sbin/init`）。

## 信号协议与电源命令

| 信号 | 触发动作 | 对应命令 |
| --- | --- | --- |
| `SIGINT` | 执行 `ctrlaltdel` 条目 | Ctrl+Alt+Del |
| `SIGUSR1` | 优雅停机（Halt） | `halt` |
| `SIGUSR2` | 优雅断电（PowerOff） | `poweroff` |
| `SIGTERM` | 优雅重启（Reboot） | `reboot` |
| `SIGHUP` | 热重载 `/etc/inittab`（保留未变进程、停止已删项、启动新增项） | `kill -HUP 1` |
| `SIGQUIT` | 执行 `restart` 替换 PID 1 | `kill -QUIT 1` |
| `SIGTSTP` / `SIGCONT` | 暂停 / 恢复 `respawn` 托管 | — |

`halt` / `poweroff` / `reboot` 支持 `-f`（强制直接触发内核 `reboot(2)`）、`-n`（跳过 `sync()`）、`-d <secs>`（延迟执行），并支持通过 `RUSTBOX_INIT_PID` 在本地非 PID 1 环境下向指定 `init` 进程发信号。

> **非 `init` 容器环境友好提示**：在 Linux 下不带 `-f` 执行 `reboot`/`poweroff`/`halt` 时，若 `/proc/1/comm` 不是 `init` / `rustbox` / `linuxrc` / `systemd`（例如 Fly.io 的 `/fly/init` 或以 `/bin/bash` 启动的容器），会明确提示 PID 1 可能忽略 `SIGTERM`，并给出 `reboot -f` / `poweroff -f` 或停止主进程的建议。

## 在容器与本地运行

```bash
# 容器内作为真实 PID 1 运行（docker-compose.yaml 已显式设置 init: false 禁用 tini）
docker compose up rustbox-init
docker compose kill -s HUP rustbox-init   # 热重载 /etc/inittab

# 本地安全演练（macOS / Linux 非 PID 1）
cargo run -- init --dry-run -f examples/inittab.local
cargo run -- init --no-pid1-check --verbose -f examples/inittab.local
RUSTBOX_INIT_PID=<pid> cargo run -- reboot -n
```
