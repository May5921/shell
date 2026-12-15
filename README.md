<div align="center">

# Shell Lite

**Your Pi. Your server. Your phone.**

A lightweight, self-hosted mobile web client for Pi Coding Agent.

[English quick start](#quick-start) · [中文部署文档](shell-lite/README.md) · [Security](shell-lite/SECURITY.md)

[![Shell Lite CI](https://github.com/May5921/shell/actions/workflows/shell-lite.yml/badge.svg?branch=shell-m3)](https://github.com/May5921/shell/actions/workflows/shell-lite.yml)
![License](https://img.shields.io/badge/license-MIT-lightgrey)
![Status](https://img.shields.io/badge/status-preview-lightgrey)

</div>

Shell Lite lets you work with the Pi installation you already have, from a phone browser. The agent runs on your server, not in the browser. Close the tab or lose your connection, and the task can keep running.

## What it does

- Mobile-first interface: sessions, chat and project files.
- Material Design 3 inspired components with official HCT color generation, monochrome default, and light/dark/system modes.
- Native Pi RPC, live text and ordered tool events, model selection, stop and inline extension confirmations.
- Actual edit diffs and line counts when provided by Pi; no fabricated diffs.
- Independent session daemon, incremental SSE updates and reconnect snapshots.
- Import copies of native Pi session histories and preview project files.
- One additional runtime npm dependency. No frontend framework, database, Docker, VPN or hosted relay required.

## Quick start

Requires Linux, Node.js 22.19+, npm, a configured Pi installation, and systemd user services for persistent deployment. Run as the same unprivileged account that normally runs Pi.

~~~sh
git clone -b shell-m3 https://github.com/May5921/shell.git
cd shell/shell-lite
SHELL_ROOT="$HOME/projects" SHELL_ORIGIN="https://pi.example.com" SHELL_INSTALL_START=1 sh install.sh
~~~

Use your existing project directory and exact public HTTPS origin. The installer checks the local Pi RPC interface and generates a random password on first install; configuration is stored in ~/.config/shell-lite/env. The HTTP basic-auth username is shell.

~~~sh
systemctl --user enable --now shell-sessiond.service shell-web.service
~~~

Use an HTTPS reverse proxy to the loopback gateway at 127.0.0.1:8765. See the [full installation guide](shell-lite/README.md) for setup, local development and troubleshooting.

**Never expose the plain HTTP port directly to the internet.** Pi can run commands with your server account's permissions. Shell Lite is not a multi-user sandbox.

## Architecture

~~~text
Phone browser
    │ HTTPS
Reverse proxy
    │ HTTP (loopback)
Web gateway
    │ private Unix socket
Session daemon
    │ JSONL RPC
Your existing Pi
~~~

Restarting the web gateway does not interrupt a running Pi task. Restarting the daemon does.

## Preview status

The automated suite checks authentication, theme generation, file access, session import, reconnect and gateway restart using a simulated Pi. Chromium tests exercise the mobile UI with simulated RPC events; CI also checks a published native Pi binary without model credentials. Native Pi integration on an actual VPS, independent security review and full M3 conformance are not yet verified.

## License and acknowledgements

Shell Lite lives in [shell-lite/](shell-lite/) and is licensed under [MIT](shell-lite/LICENSE).

Inspired by [PI WEB](https://github.com/jmfederico/pi-web) and built on the official [Pi RPC protocol](https://github.com/earendil-works/pi). This repository also retains upstream reference source. Its original [MIT license](LICENSE), copyright notices and [project documentation](UPSTREAM.md) remain intact.

Color generation uses Google's [Material Color Utilities](https://github.com/material-foundation/material-color-utilities). Shell Lite is independent and is not an official Google or Pi product.
