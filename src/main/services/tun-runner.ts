/**
 * TUN 模式守护脚本（以 root 身份由 osascript 管理员授权启动）：
 *  - 持续以 root 运行 sing-box；内核意外退出会被自动拉起
 *  - 收到 reload 文件时重启内核以应用新配置（切换节点 / 路由模式免重复授权）
 *  - 收到 stop 文件或应用进程（PARENT）退出时结束内核并清理文件；内核退出后 utun 与路由由系统回收
 * 参数：$1 父进程 pid  $2 sing-box 路径  $3 配置文件  $4 运行目录  $5 内核日志  $6 工作目录
 */
export const TUN_RUNNER_SCRIPT = `#!/bin/bash
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
PARENT="$1"; BIN="$2"; CFG="$3"; DIR="$4"; LOG="$5"; WORKDIR="$6"
PIDF="$DIR/child.pid"; STOP="$DIR/stop"; RELOAD="$DIR/reload"
rm -f "$STOP" "$RELOAD"
echo $$ > "$DIR/wrapper.pid"
cleanup() { rm -f "$PIDF" "$RELOAD" "$STOP" "$DIR/wrapper.pid"; }
trap cleanup EXIT
while kill -0 "$PARENT" 2>/dev/null && [ ! -f "$STOP" ]; do
  rm -f "$RELOAD"
  "$BIN" run -c "$CFG" -D "$WORKDIR" >>"$LOG" 2>&1 &
  CHILD=$!
  echo "$CHILD" > "$PIDF"
  while kill -0 "$CHILD" 2>/dev/null; do
    if [ -f "$STOP" ] || [ -f "$RELOAD" ] || ! kill -0 "$PARENT" 2>/dev/null; then break; fi
    sleep 0.4
  done
  kill "$CHILD" 2>/dev/null
  i=0
  while kill -0 "$CHILD" 2>/dev/null && [ "$i" -lt 12 ]; do sleep 0.25; i=$((i+1)); done
  kill -9 "$CHILD" 2>/dev/null
  wait "$CHILD" 2>/dev/null
  if [ -f "$STOP" ] || ! kill -0 "$PARENT" 2>/dev/null; then break; fi
done
`
