# K-Snake X11 鼠标详情

一个本地运行、只读的 WebHID 页面，用于查看 K-Snake X11 鼠标通过 USB 有线或 2.4 GHz 接收器返回的部分状态信息。**本 README 为中文版本**；英文说明见 [README_EN.md](README_EN.md)。

> **只读设计：**项目仅查询电量、配置和固件版本，不修改 DPI、灯光、按键、配对或固件，也不会读取鼠标移动或按键输入。

## 功能

- 查询设备报告的电量百分比和充电标志。
- 查询当前 DPI 档位、各档 DPI 和设备报告的回报率。
- 解析已知的三位 ASCII 格式固件版本。
- 支持 USB 有线（`A8A4:2255`）和无线接收器（`A8A5:2255`）的厂商接口（`FF01:0010`）；两种设备均已授权时优先使用有线连接。
- 显示连接类型、读取时间、过期读数和原始通信诊断信息。
- 不依赖外部库、CDN、后端或浏览器存储。设备查询在浏览器与 HID 设备之间本地完成。

## 支持的平台

页面使用标准 WebHID API，适用于提供 WebHID 的桌面版 Chrome 或 Edge，可在 **Linux、Windows 和 macOS** 上使用。**当前未在本项目中逐个平台进行实机验证**；实际能否打开设备取决于浏览器版本、系统设备权限、驱动和鼠标固件。

本项目分别提供 Linux `start.sh`、macOS `start-macos.command` 和 Windows `start-windows.bat` 启动脚本；udev 权限规则仅适用于 Linux。Windows 和 macOS 的启动脚本使用 Python 自带的静态文件服务器。不同操作系统都需要在 Chrome/Edge 中手动授权 HID 设备。

## 环境要求

- 桌面版 Chrome 或 Edge，且浏览器支持 WebHID。
- Python 3，用于在本机提供网页文件。
- K-Snake X11 鼠标及支持的 USB 有线连接或无线接收器。
- 安全上下文：本机 `http://127.0.0.1` 可用于此用途；不需要部署到公网或 HTTPS 网站。

## 启动

先克隆仓库并进入项目目录：

```sh
git clone https://github.com/godKaris/k-snake-x11-webhid.git
cd k-snake-x11-webhid
```

### Linux

```sh
./start.sh
```

在 Chrome 或 Edge 打开 <http://127.0.0.1:8765/>，点击“手动连接”，选择 **USB MOUSE**（有线）或 **USB Receiver**（无线），并在浏览器弹窗中授权。

默认启动命令会通过 systemd 用户级临时服务在后台运行，只绑定 `127.0.0.1`，不启用登录或开机自启。常用命令：

```sh
./start.sh status
./start.sh logs
./start.sh restart
./start.sh stop
```

不使用 systemd 时，可在前台启动（按 `Ctrl+C` 停止）：

```sh
./start.sh foreground
```

也可以在项目目录直接运行 Python 服务器：

```sh
python3 -I -m http.server 8765 --bind 127.0.0.1 --directory .
```

### macOS

先安装 Python 3。在 Finder 中双击 `start-macos.command`，或在终端进入项目目录后运行：

```sh
./start-macos.command
```

如果从源码归档解压后脚本没有执行权限，先运行 `chmod +x start-macos.command`。也可以直接运行服务器命令：

```sh
python3 -I -m http.server 8765 --bind 127.0.0.1 --directory .
```

保持终端窗口运行，在 Chrome 或 Edge 打开 <http://127.0.0.1:8765/>。停止服务时在终端按 `Control+C`。

### Windows

先安装 Python 3，然后在文件资源管理器中双击 `start-windows.bat`。脚本会优先使用 `py -3` 启动 Python；如果没有 Python 启动器，则尝试 `python`。

也可以在 PowerShell 中进入项目目录并直接运行：

```powershell
py -3 -m http.server 8765 --bind 127.0.0.1 --directory .
```

保持弹出的命令行窗口运行，在 Chrome 或 Edge 打开 <http://127.0.0.1:8765/>。停止服务时在窗口按 `Ctrl+C`。

### 所有平台：连接设备

在页面点击“手动连接”，选择 **USB MOUSE**（USB 有线）或 **USB Receiver**（无线接收器），并确认浏览器授权。页面不会自动弹出设备选择框。浏览器设备授权和操作系统设备访问权限是两回事。

## Linux 设备权限（可选）

如果 Linux 上浏览器无法打开 HID 接口，可以安装 udev 规则，为当前本地桌面用户授权支持的厂商接口。规则不会开放无关的键盘或鼠标输入接口。安装后，重新插拔 USB 线和接收器：

```sh
sudo install -m 0644 udev/70-ksnake-x11.rules /etc/udev/rules.d/70-ksnake-x11.rules
sudo udevadm control --reload-rules
```

Linux 系统权限不会代替 Chrome 或 Edge 的设备授权。卸载规则时，删除 `/etc/udev/rules.d/70-ksnake-x11.rules`、重新加载 udev 规则并重新插拔设备。

## 连接与读数说明

- 两种连接均获授权时，页面优先选择 USB 有线；若有线接口无法打开，可能切换到接收器。
- 由于有线接口没有 USB 序列号，Chromium 可能在拔出后撤销浏览器对该设备的授权。重新插入后需再次点击“手动连接”授权。接收器的授权可能会保留在同一浏览器配置中。
- 页面默认在可见状态下每 60 秒刷新。拔出设备后，旧读数会标为过期；无效回复或没有回复不会被显示成有效参数。
- 接收器可能返回鼠标切换连接方式或休眠前缓存的电量数据。页面显示的是收到报告的时间，不代表设备测量数据的时间。
- 充电状态仅反映设备报告的标志；USB 已连接不代表实际存在充电电流。
- 不同 OEM 或固件版本可能存在差异，且未保证所有固件均兼容。

## 协议范围

项目依据公开的 K-Snake X11 格式独立实现三个状态查询。报告使用不含 report ID 前缀的 64 字节 body，并通过 `sendReport(0, body)` 发送。程序校验回复头、命令、长度和支持的字段范围；未知或无效回复会被忽略。项目不会猜测额外命令，也不会写入设备设置。

协议参考：

- [OpenMouse K-Snake 格式](https://github.com/OpenMouse-Project/mouse-protocol/blob/main/src/ksnake/index.ts)
- [OpenMouse K-Snake HID 驱动](https://github.com/OpenMouse-Project/mouse-protocol/blob/main/src/drivers/ksnake/hid.ts)

## 测试

测试使用合成 HID 设备和伪造回复，不需要连接鼠标，也不代表真实硬件测试结果。运行测试需要 Node.js：

```sh
node --test tests/*.test.mjs
```

## 项目文件

- `index.html`：本地页面界面和 WebHID 设备生命周期管理。
- `protocol.mjs`：设备筛选、查询报文构造、回复解析和只读 HID 通信。
- `start.sh`：Linux 本地服务器启动脚本。
- `start-macos.command`：macOS 本地服务器启动脚本。
- `start-windows.bat`：Windows 本地服务器启动脚本。
- `udev/70-ksnake-x11.rules`：可选的 Linux 设备权限规则。
- `tests/`：协议和模拟浏览器逻辑测试。
- `scripts/browser-check.mjs`：面向专用 Chrome DevTools Protocol 测试浏览器的本地诊断脚本；不会授权设备。

## 隐私与安全

页面不包含遥测、后端、网络上传或浏览器持久化存储。默认本地 HTTP 服务器只绑定回环地址 `127.0.0.1`。诊断信息保留在页面中，除非你主动复制到其他位置。使用前请检查源代码和 Linux udev 规则。

## 许可证

本项目采用 MIT 许可证，详见 [LICENSE](LICENSE)。
