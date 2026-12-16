# cswitch

Claude Code 계정 여러 개를 사용량을 보며 골라 전환합니다. 터미널 `claude`와 Claude 데스크탑 앱이 함께 바뀝니다 (macOS).

```
계정 ❯
    계정          주간             5시간
  ▶ alice       ██░░░░░░░░  18%  █░░░░  12%
    alice-kim   ██████░░░░  61%  ███░░  55%
    alice-side  ██████████ 100%  █████ 100% ⛔
```

## 셋업

순서대로 붙여넣습니다. 고칠 곳은 **3단계 첫 줄**뿐입니다.

**1. 프로그램 설치**

```bash
brew install node fzf
```

`claude` 명령이 없으면 [Claude Code 설치](https://docs.claude.com/en/docs/claude-code)부터 합니다.

**2. cswitch 설치**

```bash
git clone https://github.com/jaekwangLee/cswitch.git ~/cswitch && ~/cswitch/install.sh
```

`✓ 설치 완료` → **터미널을 새로 엽니다.** `✗` → 안내대로 설치하고 다시 실행합니다.

**3. 계정 폴더 만들기** — 첫 줄을 내 계정 이름으로 고칩니다 ([이름 정하는 법](#계정-이름))

```bash
ACCOUNTS=(alice alice-kim alice-side)
for n in $ACCOUNTS; do mkdir -p ~/.claude-$n; done; ls -d ~/.claude-*
```

**4. 터미널 로그인** — 3단계와 같은 터미널에서

```bash
for n in $ACCOUNTS; do
  echo "▶ $n — 승인 화면의 계정이 $n 계정인지 확인 후 승인"
  CLAUDE_CONFIG_DIR=~/.claude-$n claude auth login
done
```

계정마다 브라우저 승인 화면이 열립니다. **승인 전에 화면의 계정을 확인합니다** ([왜?](#로그인-주의)).

**5. 확인**

```bash
cswitch
```

모든 계정에 막대가 나오고 이름이 폴더 이름과 같으면 끝입니다 (Esc). 아니면 → [문제 해결](#문제-해결)

**6. 데스크탑 기본 계정 지정** — 지금 쓰는 데스크탑 앱의 계정 이메일 앞부분으로 `alice`를 고칩니다

```bash
mkdir -p ~/.config && echo '{ "desktopMain": "alice" }' > ~/.config/claude-switch.json
```

## 사용

```bash
cswitch                         # 골라서 전환
cswitch alice-side              # 바로 전환
cswitch alice-side --no-desktop # 터미널만 전환
claude                          # 고른 계정으로 실행
```

- 전환 후 **새로 실행하는** `claude`부터 적용됩니다.
- 앱을 완전히 닫았다가 다시 열면 **마지막으로 전환한 계정**으로 열립니다. 원래 Claude 를 열면 잠깐 기존 계정 창이 떴다가 닫히고 마지막 계정 창으로 바뀝니다 (`~/Applications/Claude (cswitch)` 로 열면 바로 열림).
- 데스크탑이 처음인 계정은 새 창이 열립니다 → 그 창에서 **로그인** → **Code 탭에서 세션 하나 만들기**. 다음부터는 그 창이 앞으로 옵니다.
- macOS가 "System Events 제어"를 물으면 **허용**합니다.

## 업데이트

```bash
git -C ~/cswitch pull && ~/cswitch/install.sh
```

업데이트한 뒤에는 터미널을 새로 엽니다.

***

## 자세한 설명

### 계정 이름

- 계정 목록 설정 파일은 없습니다. **`~/.claude-<이름>` 폴더 하나 = 계정 하나**이고, 3단계가 이 폴더를 만듭니다.
- **이름은 그 계정의 이메일 앞부분과 같게** 정하세요. 선택 화면에는 이메일 앞부분이 보이기 때문에, 같게 정해야 폴더와 계정이 맞는지 바로 확인됩니다.
- 영문·숫자·`-`·`_`만 됩니다. `.`은 `-`로 바꿉니다.

| 계정 이메일 | 폴더 이름 |
|---|---|
| `alice@company.com` | `alice` |
| `alice.kim@gmail.com` | `alice-kim` |
| `alice-side@gmail.com` | `alice-side` |

→ 3단계 첫 줄: `ACCOUNTS=(alice alice-kim alice-side)`

- 이름 없는 기본 폴더 `~/.claude`는 목록에 `기본`으로 나옵니다. 쓰려면 `CSWITCH_OFF=1 claude auth login`으로 로그인합니다.
- 이메일 앞부분이 같은 계정 두 개(`me@a.com`, `me@b.com`)는 데스크탑 프로필이 겹치므로 함께 쓰지 않습니다.

cswitch 안에서 쓰이는 이름은 두 가지입니다.

| 이름 | 쓰이는 곳 |
|---|---|
| 폴더 이름 | `~/.config/claude-account` 기록 · 터미널 `claude` 실행 |
| 이메일 앞부분 | 선택 화면 표시 · 데스크탑 프로필(`Claude-acct-<이메일 앞부분>`) · `desktopMain` |

`cswitch <이름>`은 둘 다 받습니다.

### 로그인 주의

- 승인은 **그 브라우저에 로그인된 claude.ai 계정**으로 됩니다. 확인하지 않고 연달아 승인하면 모든 폴더가 같은 계정이 되거나 한 칸씩 어긋납니다. 계정이 다르면 승인하기 전에 claude.ai에서 계정을 바꿉니다.
- 터미널과 데스크탑은 로그인이 따로입니다. 터미널은 셋업 4단계에서 한 번에, 데스크탑은 그 계정을 처음 쓸 때 하나씩 합니다.

### 문제 해결

| `cswitch` 화면 | 원인 | 조치 |
|---|---|---|
| `확인 불가 — 재로그인이 필요할 수 있음` | 로그인 안 됨·만료 | 아래 명령으로 그 폴더만 다시 로그인 |
| 막대는 나오는데 이름이 폴더와 다름, 같은 이름이 두 줄 | 다른 계정으로 승인됨 | 같은 명령으로 다시 로그인 (승인 계정 확인) |
| `cswitch: command not found` | 터미널을 새로 열지 않음 | 새 터미널 또는 `source ~/.zshrc` |
| 데스크탑 창이 앞으로 오지 않음 | System Events 제어 거부 | 시스템 설정 → 개인정보 보호 및 보안 → 자동화에서 터미널의 System Events 허용 |

```bash
CLAUDE_CONFIG_DIR=~/.claude-alice-side claude auth login
```

만료된 계정을 고르면 cswitch가 전환하지 않고 이 명령을 알려 줍니다.

### 데스크탑 앱

- 계정마다 별도 프로필(`~/Library/Application Support/Claude-acct-<이메일 앞부분>`)로 앱을 띄웁니다. 이미 떠 있으면 새로 띄우지 않고 그 창을 앞으로 가져옵니다.
- 계정 프로필은 cswitch 가 `--user-data-dir` 로 띄울 때만 쓰입니다. Dock·Finder 로 원래 Claude 를 열면 이 값 없이 떠서 항상 기존 프로필로 열립니다. 그래서 `install.sh` 가 `~/Applications/Claude (cswitch).app` 을 만듭니다 — 마지막으로 전환한 계정(`~/.config/claude-desktop-account`)의 프로필로 열고, 이미 떠 있으면 그 창을 앞으로 가져옵니다. 처음 누를 때 macOS 가 System Events 제어를 물으면 허용합니다.
- 원래 Claude(Dock·Spotlight 등)로 열어도 되도록 `install.sh` 가 감시기(LaunchAgent `com.cswitch.desktop-watch`)를 등록합니다. 마지막 계정이 `desktopMain` 이 아닌데 기존 프로필 앱이 새로 뜨면, 그 창을 닫고 마지막 계정 프로필로 엽니다. 데이터는 건드리지 않습니다. 기록: `~/.cache/cswitch/watch.log`. 끄기: `launchctl bootout gui/$(id -u)/com.cswitch.desktop-watch` 후 `~/Library/LaunchAgents/com.cswitch.desktop-watch.plist` 삭제.
- `desktopMain`(셋업 6단계)에 지정한 계정은 별도 프로필 대신 기존 앱을 씁니다. 지정하지 않으면 그 계정도 새 창이 생겨 로그인을 한 번 더 해야 합니다.
- 프로필끼리 Code 탭 세션 목록을 심볼릭 링크로 연결해, 어느 계정 창에서도 같은 목록이 보입니다. 실제 세션 파일은 건드리지 않습니다. 새 프로필에서 세션을 하나 만들어야 연결 대상이 됩니다.
- 설정 → 개발자 → **구성 편집**의 MCP 서버 설정(`claude_desktop_config.json`의 `mcpServers`)은 `desktopMain` 앱 것을 정본으로, 전환할 때 그 계정 프로필에 복사합니다. 다른 설정(`preferences` 등)은 계정마다 그대로 둡니다. 처음 덮어쓸 때 원래 파일을 `claude_desktop_config.json.cswitch-bak`으로 남깁니다. MCP 서버는 **기존 앱에서 고칩니다** — 다른 계정 창에서 고친 내용은 다음 전환 때 덮어써집니다. 앱은 시작할 때 이 파일을 읽으므로 이미 열린 창은 종료 후 다시 열어야 적용됩니다. `desktopMain`을 지정하지 않으면 맞추지 않습니다.

### 동작 원리

- 터미널: 고른 폴더 이름을 `~/.config/claude-account`에 적고, PATH 맨 앞의 `shim/claude`가 `CLAUDE_CONFIG_DIR=~/.claude-<폴더 이름>`으로 실행합니다. 스크립트·Python 안에서 부르는 `claude`도 같은 계정을 씁니다. `기본`을 고르면 파일이 비워져 `~/.claude`로 실행됩니다. 고른 계정을 무시하고 기본 `~/.claude`로 실행하려면 `CSWITCH_OFF=1 claude`를 씁니다 (`command claude`도 고른 계정을 따릅니다). `CLAUDE_CONFIG_DIR`를 직접 지정하면 그 값을 씁니다.
- `~/.zshrc`에서 cswitch 블록보다 뒤에 다른 `claude` 폴더를 PATH 앞에 추가하면 스크립트에는 적용되지 않습니다. cswitch 블록을 파일 맨 끝에 둡니다.
- `~/.zshrc`를 읽지 않는 launchd·cron 작업에는 적용되지 않습니다. 그 작업의 PATH 맨 앞에 `<cswitch 폴더>/shim`을 넣으면 적용됩니다.
- 이미 실행 중인 `claude`는 시작한 계정 그대로 갑니다.
- 토큰·인증 파일은 읽지 않습니다. 계정·사용량은 `claude auth status`와 `claude -p /usage` 출력만 씁니다 (모델 호출 없음). 계정마다 조회하므로 선택 화면이 뜨기까지 몇 초에서 십수 초 걸립니다.
- `install.sh`는 node·fzf·claude를 점검하고 `~/.zshrc`에 `# >>> cswitch >>>` 블록을 추가합니다. 다시 실행해도 한 번만 들어갑니다. 실행 앱 `Claude (cswitch)`와 감시기는 다시 실행할 때마다 새로 만듭니다 (cswitch 폴더·node 경로가 바뀌었을 때도 다시 실행).

### 설정 (선택)

`~/.config/claude-switch.json`

| 키 | 뜻 |
|---|---|
| `desktopMain` | 기존 데스크탑 앱에 로그인된 계정의 이메일 앞부분 (소문자) |
| `claudeBin` | `claude` 실행 파일 경로 (기본 `claude`) |

| 환경변수 | 뜻 |
|---|---|
| `CSWITCH_NODE` | 사용할 node 경로 (기본: PATH의 `node`) |
| `JK_AGENT_HOME` | 작성자 개인 연동(JK Agent OS Slack 서버 계정 동시 전환). 일반 사용자는 필요 없음. `--no-slack`으로 건너뜀 |

### 요구 환경

macOS · zsh · Node.js 22.5 이상 · fzf · Claude Code CLI. macOS에서만 확인했습니다.

### 구조 · 테스트

```
install.sh                 프로그램 점검 · ~/.zshrc 등록
bin/cswitch                선택 화면 (bash + fzf)
bin/cswitch.mjs            list / apply / sync
lib/accounts.mjs           ~/.claude-<이름> 폴더 발견
lib/usage.mjs              /usage 파싱 · 계정 줄 목록
lib/desktop.mjs            세션 목록 연결 · 구성 편집(MCP) 설정 맞춤 · 실행 중인 프로필 감지
shell/claude-account.zsh   PATH 에 shim 등록 · claude() 셸 함수
shim/claude                고른 계정으로 진짜 claude 실행
test/                      node --test
```

```bash
npm test
```
