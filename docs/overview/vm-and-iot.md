---
title: 独立 Linux OS（VM 与 IoT 规划）
description: 将 RustBox 从容器用户态底座演进为可独立启动的 VM 云主机与 IoT / 嵌入式 Linux 操作系统镜像的架构蓝图
---

RustBox 已经具备独立 Linux 操作系统的核心用户态骨架：静态 musl 单文件 **139 个 applets** + 原生 PID 1 `init` + `systemctl` + `< 2 MB` 峰值内存的纯 Rust `apt`/`dpkg` + `make rootfs/initramfs`。

本页梳理将 RustBox 制作成**既可在本地 VM（QEMU / UTM / Proxmox / 云主机）启动，又可部署到 IoT / 边缘 / 移动嵌入式设备**的独立 Linux OS 镜像规划。

## 容器态 vs 独立 Linux OS 的 4 块缺口

| 模块 | 容器为什么不需要 | 独立 OS / IoT 必需方案 |
| --- | --- | --- |
| **1. Linux 内核** | 共享宿主机内核 | VM 用 `linux-image-cloud-{arm64,amd64}` 或 Alpine `linux-virt`（自带 `virtio-blk`/`virtio-net`/`ext4`）；IoT 板卡替换为板级内核 + DTB |
| **2. 分区与引导** | Docker 直接挂载目录 | GPT + FAT32 ESP（UEFI GRUB / EFI stub）+ `ext4` 根分区；Firecracker / 开发调试可直启 `vmlinuz` + `initramfs` + `rootfs.ext4` |
| **3. 开机挂载工具** | 宿主机挂载 `/proc`/`/sys`/`/dev` | 在 `rustbox-init` 中以纯 Rust 调用 `libc::mount` / `umount2` 实现原生 `mount`/`umount`（约 150 行、零外部依赖） |
| **4. 联网与远程登录** | 容器由运行时注入网卡与 `exec` | `ip`（`iproute2`）+ DHCP 客户端（`udhcpc`/`dhcpcd`）+ 轻量 SSH（IoT 推荐 `dropbear` ~200 KB，云主机可选 `openssh-server`） |

## 目标整盘镜像架构（~45–65 MB）

```mermaid title="RustBox OS 可启动整盘镜像结构" caption="同一套纯 Rust RootFS 通吃本地 VM、云主机与 IoT 嵌入式硬件，仅按目标设备替换内核/DTB"
flowchart TB
    IMG["可启动整盘镜像: rustbox-<arch>.img / .qcow2 (GPT)"]

    subgraph P1["分区 1: EFI System Partition (FAT32 · ~32 MB)"]
        EFI["/EFI/BOOT/BOOTAA64.EFI (或 BOOTX64.EFI)"]
        KERN["/boot/vmlinuz (Linux 内核)"]
        INITRD["/boot/initramfs.cpio.gz (最小引导盘)"]
    end

    subgraph P2["分区 2: RootFS (ext4 或 SquashFS + OverlayFS)"]
        RB["/bin/rustbox (139+ applets · /sbin/init PID 1)"]
        BOOT["/etc/inittab + /etc/init.d/rcS + /etc/fstab"]
        NET["最小开机栈: mount/umount + ip/DHCP + dropbear SSH"]
        APT["/etc/apt (HTTPS + OpenPGP) + /etc/ssl/certs"]
    end

    IMG --> P1 & P2
```

## 多平台运行方式对比

| 运行形态 | 机制与产物 | 适用场景 |
| --- | --- | --- |
| **OrbStack Machine（`.tar.zst`）** | 共享 OrbStack 内核的轻量 Linux 主机（~5–10 MB） | macOS 本机日常开发、`orb import -n rustbox`、`/mnt/mac` 文件互通 |
| **QEMU / UTM / KVM / 云主机（`.qcow2` / `.img`）** | 独立 Linux 内核 + UEFI 完整开机 | 验证真实内核启动、磁盘挂载、DHCP/SSH，或直接上传 Proxmox / 云平台 |
| **IoT / SBC 嵌入式设备（`.img`）** | 复用同一套 RustBox RootFS + 替换板级内核/DTB | 树莓派 / RK3588 / 全志 / RISC-V / 工控网关，直接 `dd` 写卡启动 |

## 分阶段实施路线

### Phase 1：可启动 VM / OS 最小闭环（MVP）
- 在 `crates/rustbox-init` 新增纯 Rust 原生 `mount` / `umount` applet（Linux `mount(2)` / `umount2(2)`，非 Linux 平台零告警）。
- 新增真实 OS 开机配置：`examples/inittab.os`、`examples/rcS.os`、`examples/fstab.os`（挂载 `devtmpfs`/`proc`/`sysfs`/`devpts`/`tmpfs`、重挂 `/` rw、自动 DHCP 联网、启动 `dropbear` SSH、拉起 `ttyAMA0`/`ttyS0`/`tty1` 控制台）。
- 新增 `Dockerfile.vm`、`scripts/build-vm-image.sh` 与 `Makefile` 的 `make vm-image`，在 Docker 容器内自动产出 `dist/rustbox-<arch>.img`、`dist/rustbox-<arch>.qcow2` 以及无 bootloader 直启包（`vmlinuz` + `initramfs` + `rootfs.ext4`）。
- 在 GitHub Actions 中增加 QEMU 无头开机冒烟测试。

### Phase 2：云主机与本机开发体验
- 支持 `make orb-image` 生成兼容 `orb import -n rustbox` 的 `.tar.zst` 归档包。
- 支持轻量 `NoCloud` / `cloud-init` 元数据注入（SSH 公钥、主机名、静态 IP）与首次开机根分区自动扩容。

### Phase 3：面向真实 IoT / 移动嵌入式设备加固
- **防断电根文件系统**：只读 `SquashFS` 根分区 + `OverlayFS` 可写数据层，异常掉电不损坏系统。
- **A/B 双分区 OTA 升级**：双根分区 + 启动计数自动回滚。
- **硬件看门狗（Watchdog）**：在 `rustbox-init` 主事件循环内原生支持 `/dev/watchdog` 定期喂狗。
- **板级 BSP 与无线外设**：针对树莓派 / RK3588 / RISC-V 提供内核/DTB 打包脚本，并按需集成 Wi-Fi（`wpa_supplicant`/`iwd`）、蓝牙与 GPIO/I2C/SPI 工具。
