#!/usr/bin/env bash
# cswitch 설치: 필요한 프로그램을 점검하고 ~/.zshrc 에 alias 와 셸 함수를 한 번만 추가한다.
# 다시 실행해도 같은 줄을 또 넣지 않는다. 로그인은 하지 않는다 (README 「처음 설정」).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
RC="${ZDOTDIR:-$HOME}/.zshrc"
MARK="# >>> cswitch >>>"
miss=0

ok()   { printf '  ✓ %s\n' "$1"; }
bad()  { printf '  ✗ %s\n      → %s\n' "$1" "$2"; miss=1; }

echo "필요한 프로그램 점검"
[ "$(uname)" = "Darwin" ] && ok "macOS" || bad "macOS 가 아님" "데스크탑 앱 전환은 macOS 에서만 동작합니다"
command -v zsh >/dev/null && ok "zsh" || bad "zsh 없음" "macOS 기본 셸입니다. 시스템 설정을 확인하세요"
if command -v node >/dev/null; then
  v="$(node -p 'process.versions.node')"
  node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=5)?0:1)' \
    && ok "node $v" || bad "node $v (22.5 이상 필요)" "brew install node"
else bad "node 없음" "brew install node"; fi
command -v fzf >/dev/null && ok "fzf" || bad "fzf 없음" "brew install fzf"
command -v claude >/dev/null && ok "claude (Claude Code CLI)" || bad "claude 없음" "https://docs.claude.com/en/docs/claude-code 의 설치 명령을 실행"

chmod +x "$ROOT/bin/cswitch"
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

echo
if [ "$miss" = 1 ]; then echo "✗ 위에 표시된 프로그램을 설치한 뒤 다시 실행하세요: $ROOT/install.sh"; exit 1; fi
echo "✓ 설치 완료 — 터미널을 새로 열면 cswitch 를 쓸 수 있습니다. 다음: README 「처음 설정」"
