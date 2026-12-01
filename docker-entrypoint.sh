#!/bin/sh
# Our Free Model 容器的入口脚本。
#
# ## 它解决的问题（实测，2026-10-28）
#
# 镜像里的 `/data` 属主是 `node:node`，用**命名卷**时 Docker 会把镜像目录的属主
# 一并复制进新卷，所以非 root 能写。但用 **bind mount**（`-v ./ofm-data:/data`）
# 时，宿主机目录若是 Docker 本次新建的，属主是 `root:root 755` —— 容器以
# uid 1000 启动时连 `/data/service.lock` 都建不了：
#
#   启动失败：EACCES: permission denied, open '/data/service.lock'
#
# 然后 restart 策略让它无限重启，面板永远起不来。
#
# ## 做法
#
# 以 root 启动时先把数据目录交给 `node`，**立刻降权**再执行应用；已经以非 root
# 启动（例如 `docker run --user 1000:1000`）则原样执行，不尝试改属主。
set -e

APP_DIR=/app
DATA_DIR="${OFM_HOME:-/data}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  # 目录里可能只有部分是 root 的（换个卷/换台机器），递归交给 node。
  # 失败不致命：某些网络文件系统不允许改属主，那就让应用自己去报错。
  chown -R node:node "$DATA_DIR" 2>/dev/null || true

# ---- WorkBuddy 任务守护进程（vendored magpie 插件，0.0.0.0:4390）----
#
# 按用户要求「完整抄那个插件：功能 + UI + 同一个端口」：它的 daemon 自带打卡看板，
# 监听 4390。这里在起主服务**之前**先跑一次凭据导出（把本仓库的 buddy 账号写成
# magpie 的 plugin-auth.json），再把 daemon 放到后台。
#
# ⚠️ daemon 是**非关键路径**：它起不来不能让主服务跟着失败（主服务的推理与管理
# 面板才是核心）。故整段用 `|| true` 兜底，失败只写一行日志。
WB_DIR="$APP_DIR/vendor/workbuddy-tasks"
if [ -f "$WB_DIR/daemon.mjs" ]; then
  node "$APP_DIR/packages/standalone/wb-auth-export.mjs" "$DATA_DIR" || echo "wb-auth-export 失败，任务页将没有账号"
  WB_CONFIG_DIR="$DATA_DIR/wb-cfg" WB_STATE_DIR="$DATA_DIR/wb-state" WB_DAEMON_ADDR=0.0.0.0 \
    node "$WB_DIR/daemon.mjs" --cfg "$DATA_DIR/wb-cfg" --state "$DATA_DIR/wb-state" --port 4390 \
    >>"$DATA_DIR/workbuddy-tasks.log" 2>&1 &
fi
  exec su-exec node:node node "$APP_DIR/packages/standalone/cli.mjs" "$@"
fi


if [ -f "$APP_DIR/vendor/workbuddy-tasks/daemon.mjs" ]; then
  node "$APP_DIR/packages/standalone/wb-auth-export.mjs" "$DATA_DIR" || true
  WB_CONFIG_DIR="$DATA_DIR/wb-cfg" WB_STATE_DIR="$DATA_DIR/wb-state" WB_DAEMON_ADDR=0.0.0.0 \
    node "$APP_DIR/vendor/workbuddy-tasks/daemon.mjs" --cfg "$DATA_DIR/wb-cfg" --state "$DATA_DIR/wb-state" --port 4390 \
    >>"$DATA_DIR/workbuddy-tasks.log" 2>&1 &
fi
exec node "$APP_DIR/packages/standalone/cli.mjs" "$@"

