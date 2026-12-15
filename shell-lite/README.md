# Shell Lite

单台 VPS 上的 Pi 移动开发客户端。手机浏览器访问，原有 Pi 负责开发。
Node.js HTTP/SSE + 私有 Unix Socket + 官方 Material Color Utilities。
无 Docker、Tailscale、第三方中继、独立数据库或前端框架。

## 快速部署（Linux，已有 Pi）

以平时运行 Pi 的非 root 用户执行。需要 Node.js 22.19+、npm、systemd 用户服务。

    git clone -b shell-m3 https://github.com/May5921/shell.git
    cd shell/shell-lite
    SHELL_ROOT="$HOME/projects" SHELL_ORIGIN="https://pi.example.com" SHELL_INSTALL_START=1 sh install.sh

安装脚本先执行语法检查、模拟 Pi 集成测试和本机真实 Pi RPC 握手，再安装两个独立的用户服务。首次安装需指定实际存在的项目目录及 HTTPS 域名；SHELL_INSTALL_START=1 会启动服务。不会发送模型请求或改写原有 Pi 配置。
配置保存在 ~/.config/shell-lite/env（权限 600）。重复安装不覆盖原配置。
安装生成的随机密码保存在该文件。浏览器用户名 shell。

    systemctl --user enable --now shell-sessiond.service shell-web.service
    systemctl --user status shell-sessiond.service shell-web.service

如需 SSH 退出后仍持续运行，请为该用户启用 systemd lingering：

    loginctl enable-linger "$USER"

可能需要管理员权限。服务默认只监听 127.0.0.1:8765。
用户服务的 Node 与 Pi 路径沿用安装时的可执行文件。
如 Pi 是通过自定义 PATH 安装的，确保其解释器和 Git 等工具也在服务 PATH 中。

## HTTPS

复用已有的 Nginx 或 Caddy，勿把裸 HTTP 端口开放到公网。
Nginx 的 HTTPS server 中设置：

    location / {
        proxy_pass http://127.0.0.1:8765;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Authorization $http_authorization;
        proxy_buffering off;
        proxy_read_timeout 3600s;
    }

证书和域名需自行配置。建议在入口代理配置认证请求限速。
必须使用 HTTPS 和独立强密码。该工具是单用户远程开发界面，不是沙箱；
Pi 具有服务账户的文件和命令执行权限。不要用 root，不要共享访问密码。
项目根目录限制仅用于网页文件浏览，并不限制 Pi 的命令权限。

## 本地运行

    npm install
    npm run check
    npm test
    export SHELL_ROOT="$HOME/projects"
    export SHELL_PASSWORD="$(openssl rand -hex 24)"
    export SHELL_ORIGIN="http://127.0.0.1:8765"
    npm start

打开 http://127.0.0.1:8765。npm start 为本地调试统一启动两个进程。
生产使用 systemd 的独立服务。

## 架构与功能

浏览器 → HTTPS → loopback HTTP gateway → 私有 Unix Socket → session daemon → Pi RPC

- M3 语义颜色：默认 Monochrome、任意 HCT 主题色、浅色/深色/跟随系统。
- 会话、开发、文件三页导航；模型选择、创建会话、停止任务、扩展确认。
- SSE 首次完整快照、后续状态增量；断线重连恢复当前会话。
- 独立会话守护进程：网页进程重启不停止 Pi。守护进程本身重启会中断运行中的任务。
- 原生 Pi 历史导入（独立副本，不同步仍在终端写入的原会话）。
- 安全 Markdown 子集（段落、标题、列表、引用、链接、代码复制），不解析模型 HTML。
- 按 Pi 消息块顺序展示工具；折叠真实参数、输出及 edit 工具返回的 Diff，按实际 Diff 统计增删行数。其他没有返回 Diff 的工具不伪造差异。
- 在对话内响应 Pi 扩展的确认、选择和输入请求；不人为拦截 Pi 的普通工具调用。
- 只读文件预览，限制项目范围、隐藏目录和文件大小。
- 默认最多 4 个运行中的 Pi 子进程，安装配置设为 3 个；闲置且无连接的会话可回收。

可选环境变量：PI_BIN、SHELL_DATA、SHELL_SOCKET、SHELL_PI_SESSIONS、
SHELL_MAX_SESSIONS、PORT。

## 运维

    npm run doctor

在 Pi 用户下运行 doctor 可检查真实 Pi RPC 是否可用，不消耗模型额度；不验证模型凭据。

    systemctl --user restart shell-web.service
    journalctl --user -u shell-sessiond.service -f
    journalctl --user -u shell-web.service -f

只重启 web 服务可保留会话。升级 sessiond 前先结束开发任务。
会话文件默认位于 ~/.local/state/shell-lite，建议备份。
已有终端会话导入使用 Pi 默认会话目录，或设置 SHELL_PI_SESSIONS；
导入后继续的会话属于 Shell，原文件不修改。请先结束终端里的任务。

## 验证与边界

npm test 使用模拟 Pi，不调用模型，不消耗 API 额度；测试认证、主题、文件、
断线和网页进程重启。CI 额外运行 Chromium 手机尺寸测试（真实 RPC 形状的模拟数据）与公开发行的 Pi RPC 握手检查。
尚需实际 VPS 上的原生 Pi 和真实模型联调，确认当前安装版本、扩展及网络配置。
不支持实时接管现有 TUI 进程、全部终端扩展 UI、完整 Markdown 规范或多用户隔离。
前端为自行实现的 M3 风格组件，非 Google 官方组件库，也未完成完整视觉/无障碍审计。

参考：上游 PI WEB docs/architecture.md、Pi 官方 RPC 与 session-format 文档。
原仓库上游源代码与 MIT 许可保持不变；本目录为独立实现。
