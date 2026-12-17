# K-Snake X11 Mouse Inspector

A local, read-only WebHID page for inspecting selected status information from the K-Snake X11 mouse over wired USB or its 2.4 GHz receiver. The default [README](README.md) is in Chinese.

> **Read-only by design:** this project implements only battery, configuration, and firmware-version queries. It does not change DPI, lighting, buttons, pairing, or firmware, and does not read mouse movement or button events.

## Features

- Reads battery percentage and the charging flag reported by the device.
- Reads the active DPI stage, configured DPI stages, and reported polling rate.
- Reads firmware versions in the known three-digit ASCII format.
- Supports USB (`A8A4:2255`) and wireless receiver (`A8A5:2255`) vendor interfaces (`FF01:0010`); prefers USB when both authorized devices are available.
- Shows the connection type, reading timestamps, stale readings, and raw communication diagnostics.
- Uses no external libraries, CDN, backend, or browser storage. Device queries run directly between the browser and the HID device.

## Platform support

The page uses the standard WebHID API and is intended for desktop Chrome or Edge versions that provide WebHID on **Linux, Windows, and macOS**. **This project has not been hardware-tested on every platform**; actual device access depends on the browser version, operating-system permissions, drivers, and mouse firmware.

This project provides separate launchers: `start.sh` for Linux, `start-macos.command` for macOS, and `start-windows.bat` for Windows. The udev permission rule is Linux-only. The macOS and Windows launchers use Python's built-in static file server. All platforms require you to manually grant HID access in Chrome or Edge.

## Requirements

- Desktop Chrome or Edge with WebHID support.
- Python 3 to serve the local page.
- A K-Snake X11 mouse with a supported wired USB connection or wireless receiver.
- A secure browser context. `http://127.0.0.1` is suitable; no public hosting or HTTPS deployment is required.

## Start

Clone the repository and enter its directory:

```sh
git clone https://github.com/godKaris/k-snake-x11-webhid.git
cd k-snake-x11-webhid
```

### Linux

```sh
./start.sh
```

Open <http://127.0.0.1:8765/> in Chrome or Edge. Click **手动连接** (Manual connect), choose **USB MOUSE** (wired) or **USB Receiver** (wireless), and grant browser permission.

The default command starts a transient systemd **user** service in the background, bound only to `127.0.0.1`. It does not enable login or boot autostart. Common commands:

```sh
./start.sh status
./start.sh logs
./start.sh restart
./start.sh stop
```

To run in the foreground without systemd (stop with `Ctrl+C`):

```sh
./start.sh foreground
```

You can also run Python's server directly from the project directory:

```sh
python3 -I -m http.server 8765 --bind 127.0.0.1 --directory .
```

### macOS

Install Python 3, then double-click `start-macos.command` in Finder, or open Terminal, change to the project directory, and run:

```sh
./start-macos.command
```

If the script is not executable after extracting a source archive, first run `chmod +x start-macos.command`. You can also start the server directly:

```sh
python3 -I -m http.server 8765 --bind 127.0.0.1 --directory .
```

Keep Terminal open and visit <http://127.0.0.1:8765/> in Chrome or Edge. Press `Control+C` in Terminal to stop the server.

### Windows

Install Python 3, then double-click `start-windows.bat` in File Explorer. The script tries the `py -3` launcher first and falls back to `python` if the launcher is unavailable.

Alternatively, open PowerShell, change to the project directory, and start the server directly:

```powershell
py -3 -m http.server 8765 --bind 127.0.0.1 --directory .
```

Keep the command window open and visit <http://127.0.0.1:8765/> in Chrome or Edge. Press `Ctrl+C` in that window to stop the server.

### Connect the device (all platforms)

Click **手动连接** (Manual connect) in the page, select **USB MOUSE** (wired) or **USB Receiver** (wireless), and grant permission in the browser. The page does not open the chooser automatically. Browser permission is separate from operating-system device access permission.

## Linux device permissions (optional)

If the browser cannot open the HID interface on Linux, install the udev rule to grant the active local desktop user access to the supported vendor interface. It does not grant access to unrelated keyboard or mouse-input interfaces. Reconnect the USB cable and receiver after installing:

```sh
sudo install -m 0644 udev/70-ksnake-x11.rules /etc/udev/rules.d/70-ksnake-x11.rules
sudo udevadm control --reload-rules
```

Linux permissions do not grant browser permission: authorize the device in Chrome or Edge as well. To remove the rule, delete `/etc/udev/rules.d/70-ksnake-x11.rules`, reload udev rules, and reconnect the device.

## Connection and reading notes

- When both devices are authorized, the page prefers wired USB. It may fall back to the receiver if the wired interface cannot be opened.
- Chromium may revoke authorization for the wired device when it is unplugged because that interface does not expose a USB serial number. After reconnecting, authorize it again with **手动连接**. The receiver's authorization may persist in the same browser profile.
- The page refreshes readings every 60 seconds by default while visible. Unplugging a device marks its previous readings stale; an invalid or missing reply is not shown as a valid value.
- A receiver may return cached battery telemetry from before the mouse changed connection mode or went to sleep. A reply timestamp indicates when the page received the report; it does not prove when the device measured the value.
- The charging indicator reflects the device's reported flag only. USB being connected does not prove that charging current is flowing.
- Device support and protocol details may vary by OEM or firmware.

## Protocol scope

The implementation follows the publicly documented K-Snake X11 format for three status queries. Reports use a 64-byte body without a report-ID prefix and are sent with `sendReport(0, body)`. Replies are checked for the expected header, command, length, and supported field ranges; unrecognized or invalid responses are ignored. The project does not guess additional commands or write settings.

Protocol references:

- [OpenMouse K-Snake format](https://github.com/OpenMouse-Project/mouse-protocol/blob/main/src/ksnake/index.ts)
- [OpenMouse K-Snake HID driver](https://github.com/OpenMouse-Project/mouse-protocol/blob/main/src/drivers/ksnake/hid.ts)

## Tests

Tests use synthetic HID devices and fabricated responses. They do not require a mouse and do not verify real hardware behavior. Node.js is required to run them:

```sh
node --test tests/*.test.mjs
```

## Project files

- `index.html` — local user interface and WebHID device lifecycle.
- `protocol.mjs` — supported-device filtering, query construction, response parsing, and read-only HID transport.
- `start.sh` — Linux local server launcher.
- `start-macos.command` — macOS local server launcher.
- `start-windows.bat` — Windows local server launcher.
- `udev/70-ksnake-x11.rules` — optional Linux permission rule.
- `tests/` — protocol and synthetic browser-logic tests.
- `scripts/browser-check.mjs` — local diagnostics for a dedicated Chrome DevTools Protocol browser; it does not grant device permission.

## Privacy and safety

The page has no telemetry, backend, network upload, or browser persistence. Its local HTTP server binds to loopback (`127.0.0.1`) by default. Diagnostic data stays in the page unless you explicitly copy it elsewhere. Review the code and the Linux udev rule before using them.

## License

MIT. See [LICENSE](LICENSE).
