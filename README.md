# K-Snake X11 Mouse Inspector

A local, read-only WebHID page for inspecting selected status information from the K-Snake X11 mouse over USB or its 2.4 GHz receiver. The interface is available in Chinese.

> **Read-only by design:** this project implements only battery, configuration, and firmware-version queries. It does not change DPI, lighting, buttons, pairing, or firmware, and does not read mouse movement or button events.

## Features

- Reads battery percentage and the charging flag reported by the device.
- Reads the active DPI stage, configured DPI stages, and reported polling rate.
- Reads firmware versions in the known three-digit ASCII format.
- Supports USB (`A8A4:2255`) and wireless receiver (`A8A5:2255`) vendor interfaces (`FF01:0010`); prefers USB when both authorized devices are available.
- Shows the connection type, reading timestamps, stale readings, and raw communication diagnostics.
- Uses no external libraries, CDN, backend, or browser storage. Device queries run directly between the browser and the HID device.

## Requirements

- Linux for the included `start.sh` and optional udev rule.
- Python 3 for serving the local page.
- Chrome or Edge with WebHID support.
- A K-Snake X11 device and a secure browser context. `http://127.0.0.1` is treated as a secure context by supported browsers.

## Quick start

Clone the repository and start the local server:

```sh
git clone https://github.com/<OWNER>/<REPOSITORY>.git
cd <REPOSITORY>
./start.sh
```

Open <http://127.0.0.1:8765/> in Chrome or Edge, then select **USB MOUSE** (wired) or **USB Receiver** (wireless) with **手动连接**. The browser asks for permission; the page will not open a device chooser automatically. Browser permission is separate from Linux device permissions.

The default start command runs a transient systemd **user** service in the background, bound only to `127.0.0.1`. It does not enable login or boot autostart. Common commands:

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

To use a different port, pass the same `PORT` for later status/stop commands:

```sh
PORT=8766 ./start.sh
PORT=8766 ./start.sh stop
```

Alternatively, serve the files directly with Python:

```sh
python3 -I -m http.server 8765 --bind 127.0.0.1 --directory .
```

## Linux device permissions (optional)

If the browser cannot open the HID interface, install the udev rule to grant the active local desktop user access to the supported vendor interface. It does not grant access to unrelated keyboard or mouse-input interfaces. After installing, reconnect the USB cable and receiver:

```sh
sudo install -m 0644 udev/70-ksnake-x11.rules /etc/udev/rules.d/70-ksnake-x11.rules
sudo udevadm control --reload-rules
```

Linux permissions do not grant browser permission: authorize the device in Chrome or Edge as well. To remove the rule, delete `/etc/udev/rules.d/70-ksnake-x11.rules`, reload the udev rules, and reconnect the device.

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

Tests use synthetic HID devices and fabricated responses. They do not require a mouse and do not verify real hardware behavior.

```sh
node --test tests/*.test.mjs
```

## Project files

- `index.html` — local user interface and WebHID device lifecycle.
- `protocol.mjs` — supported-device filtering, query construction, response parsing, and read-only HID transport.
- `start.sh` — local server launcher.
- `udev/70-ksnake-x11.rules` — optional Linux permission rule.
- `tests/` — protocol and synthetic browser-logic tests.
- `scripts/browser-check.mjs` — local diagnostics for a dedicated Chrome DevTools Protocol browser; it does not grant device permission.

## Privacy and safety

The page has no telemetry, backend, network upload, or browser persistence. Its local HTTP server serves static project files and binds to loopback (`127.0.0.1`) by default. Diagnostic data stays in the page unless you explicitly copy it elsewhere. Review the code and the Linux udev rule before using them.

## License

MIT. See [LICENSE](LICENSE).
