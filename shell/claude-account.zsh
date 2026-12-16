# cswitch 로 고른 계정으로 `claude` 를 실행한다. ~/.zshrc 에서 source 한다.
#   claude                → ~/.config/claude-account 에 적힌 계정(~/.claude-<이름>)으로 실행 (비어 있으면 기본 ~/.claude)
#   CSWITCH_OFF=1 claude  → 고른 계정을 무시하고 기본 ~/.claude 사용
# 계정을 정하는 일은 shim/claude 가 한다. PATH 맨 앞에 두어 스크립트 안의 claude 도 같은 계정을 쓰고,
# 나중에 다른 claude 가 PATH 앞에 끼어도 터미널에서는 shim 을 쓰도록 함수로도 연결한다.
() {
  local shim="${1:A:h:h}/shim"
  path=("$shim" "${(@)path:#$shim}")
  # 열린 셸에서 cswitch 폴더가 옮겨지거나 shim 없는 브랜치로 바뀌어도 claude 는 실행되게 한다
  eval "function claude {
    if [[ -x ${(q)shim}/claude ]]; then ${(q)shim}/claude \"\$@\"
    else print -u2 'cswitch: shim/claude 가 없어 기본 계정으로 실행합니다 (터미널을 새로 여세요)'; command claude \"\$@\"; fi
  }"
} "$0"
