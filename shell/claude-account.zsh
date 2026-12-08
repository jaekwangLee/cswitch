# cswitch 로 고른 계정으로 `claude` 를 실행한다. ~/.zshrc 에서 source 한다.
#   claude          → ~/.config/claude-account 에 적힌 계정(~/.claude-<이름>)으로 실행 (비어 있으면 기본 ~/.claude)
#   command claude  → 함수 우회 (기본 ~/.claude 사용)
claude() {
  local a; a=$(cat "$HOME/.config/claude-account" 2>/dev/null)
  if [[ -n "$a" && -d "$HOME/.claude-$a" ]]; then
    CLAUDE_CONFIG_DIR="$HOME/.claude-$a" command claude "$@"
  else
    command claude "$@"
  fi
}
