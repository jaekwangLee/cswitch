#!/usr/bin/env bash
# cswitch 설치: 필요한 프로그램을 점검하고 ~/.zshrc 에 alias 와 셸 설정을 한 번만 추가한다.
# 다시 실행해도 같은 줄을 또 넣지 않는다. 로그인은 하지 않는다 (README 「처음 설정」).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
RC="${ZDOTDIR:-$HOME}/.zshrc"
MARK="# >>> cswitch >>>"
miss=0

ok()   { printf '  ✓ %s\n' "$1"; }
bad()  { printf '  ✗ %s\n      → %s\n' "$1" "$2"; miss=1; }
# shim 이 아닌 진짜 claude 가 PATH 에 있는지
real_claude() { local f; while IFS= read -r f; do [ "$f" -ef "$ROOT/shim/claude" ] || return 0; done < <(type -aP claude); return 1; }

echo "필요한 프로그램 점검"
[ "$(uname)" = "Darwin" ] && ok "macOS" || bad "macOS 가 아님" "데스크탑 앱 전환은 macOS 에서만 동작합니다"
command -v zsh >/dev/null && ok "zsh" || bad "zsh 없음" "macOS 기본 셸입니다. 시스템 설정을 확인하세요"
if command -v node >/dev/null; then
  v="$(node -p 'process.versions.node')"
  node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=5)?0:1)' \
    && ok "node $v" || bad "node $v (22.5 이상 필요)" "brew install node"
else bad "node 없음" "brew install node"; fi
command -v fzf >/dev/null && ok "fzf" || bad "fzf 없음" "brew install fzf"
real_claude && ok "claude (Claude Code CLI)" || bad "claude 없음" "https://docs.claude.com/en/docs/claude-code 의 설치 명령을 실행"

chmod +x "$ROOT/bin/cswitch" "$ROOT/shim/claude"
echo
if grep -qF "$MARK" "$RC" 2>/dev/null; then
  echo "~/.zshrc 에 이미 설정돼 있어 건너뜀 ($RC)"
else
  { printf '\n%s\n' "$MARK"
    printf 'alias cswitch="%s/bin/cswitch"\n' "$ROOT"
    printf 'source "%s/shell/claude-account.zsh"\n' "$ROOT"
    printf '%s\n' "# <<< cswitch <<<"; } >> "$RC"
  echo "~/.zshrc 에 추가함 ($RC)"
fi

# 실행 앱: Dock·Finder 로 원래 Claude 를 열면 항상 기존 프로필로 열린다 → 마지막으로 전환한 계정으로 여는 앱을 만든다 (다시 실행하면 새로 만든다)
APP="$HOME/Applications/Claude (cswitch).app"
NODE_BIN="${CSWITCH_NODE:-$(command -v node || true)}"
echo
if [ "$(uname)" = "Darwin" ] && [ -n "$NODE_BIN" ] && command -v osacompile >/dev/null; then
  mkdir -p "$HOME/Applications"; rm -rf "$APP"
  esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
  osacompile -o "$APP" -e "do shell script quoted form of \"$(esc "$NODE_BIN")\" & \" \" & quoted form of \"$(esc "$ROOT/bin/cswitch.mjs")\" & \" desktop >/dev/null 2>&1\"" \
    && { ICON="/Applications/Claude.app/Contents/Resources/electron.icns"; [ -f "$ICON" ] && cp "$ICON" "$APP/Contents/Resources/applet.icns" && touch "$APP"; ok "실행 앱 $APP"; } \
    || bad "실행 앱을 만들지 못함" "README 「데스크탑 앱」 참고"
  # 감시기: 원래 Claude 를 열어도 마지막으로 전환한 계정 프로필로 바꿔 연다 (로그인 시 자동 시작 · 다시 실행하면 새로 등록)
  LABEL="com.cswitch.desktop-watch"; PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"; mkdir -p "$HOME/Library/LaunchAgents" "$HOME/.cache/cswitch"
  xml() { printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }
  cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$(xml "$NODE_BIN")</string><string>$(xml "$ROOT/bin/cswitch.mjs")</string><string>watch</string></array>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$(xml "$HOME/.cache/cswitch/watch.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$HOME/.cache/cswitch/watch.log")</string>
</dict></plist>
PL
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$PLIST" && ok "감시기 $LABEL" || bad "감시기를 등록하지 못함" "launchctl bootstrap gui/$(id -u) $PLIST"
fi

echo
if [ "$miss" = 1 ]; then echo "✗ 위에 표시된 프로그램을 설치한 뒤 다시 실행하세요: $ROOT/install.sh"; exit 1; fi
echo "✓ 설치 완료 — 터미널을 새로 열면 cswitch 를 쓸 수 있습니다. 다음: README 「처음 설정」"
