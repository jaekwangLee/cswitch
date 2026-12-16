// 백그라운드 사용량 최신화: launchd 가 주기마다 `cswitch.mjs regen` 을 불러 캐시를 미리 채워 둔다 → 전환 화면을 열면 이미 최신값.
// 상주 프로세스 대신 launchd 에 맡긴다: 재부팅·터미널 종료 뒤에도 이어지고, 같은 작업이 겹쳐 돌지 않으며, 낮은 우선순위(Nice)로 돈다.
// ProcessType=Background 는 쓰지 않는다: CPU 가 묶여 계정 14개 동시 조회가 60초 제한을 넘긴다 (usage_timeout).
import { accessSync, constants, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';

export const LABEL = 'com.cswitch.autoregen';
export const DEFAULT_MIN = 10;

// "10", "10m", "1h" → 분. 범위(5분~24시간) 밖이거나 못 읽으면 null.
export function parseInterval(v) {
  const m = String(v ?? '').trim().match(/^(\d+)\s*(m|h)?$/i);
  if (!m) return null;
  const min = Number(m[1]) * (m[2]?.toLowerCase() === 'h' ? 60 : 1);
  return min >= 5 && min <= 1440 ? min : null;
}

// launchd 에 넘길 PATH: 지금 셸 PATH 를 통째로 넘기지 않는다 (세션마다 바뀌는 임시 폴더가 섞인다).
// 진짜 claude(shim 제외)·node 가 있는 폴더 + 표준 폴더만.
export function launchPath({ envPath = '', shimDir, node, isExe = canExec }) {
  const shim = shimDir && resolve(shimDir);
  const claudeDir = envPath.split(':').find(d => d && resolve(d) !== shim && isExe(join(d, 'claude')));
  return [...new Set([claudeDir, dirname(node), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].filter(Boolean))].join(':');
}
const canExec = f => { try { accessSync(f, constants.X_OK); return true; } catch { return false; } };

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function plist({ node, script, minutes, path, user, log }) {
  const str = s => `<string>${esc(s)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${str(LABEL)}
  <key>ProgramArguments</key><array>${str(node)}${str(script)}${str('regen')}</array>
  <key>EnvironmentVariables</key><dict><key>PATH</key>${str(path)}<key>USER</key>${str(user)}</dict>
  <key>StartInterval</key><integer>${minutes * 60}</integer>
  <key>RunAtLoad</key><true/>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key>${str(log)}
  <key>StandardErrorPath</key>${str(log)}
</dict>
</plist>
`;
}

const runLaunchctl = args => spawnSync('launchctl', args, { encoding: 'utf8' });
export function createAutoregen({ home, uid = process.getuid(), launchctl = runLaunchctl }) {
  const file = join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`);
  const log = join(home, '.cache', 'cswitch', 'autoregen.log');
  const domain = `gui/${uid}`, service = `${domain}/${LABEL}`;
  function on({ minutes, node, script, path, user }) {
    mkdirSync(dirname(file), { recursive: true }); mkdirSync(dirname(log), { recursive: true });
    writeFileSync(file, plist({ node, script, minutes, path, user, log }), { mode: 0o644 });
    launchctl(['bootout', service]);                            // 이미 켜져 있으면 새 주기로 다시 올린다
    const r = launchctl(['bootstrap', domain, file]);
    if (r.status !== 0) throw Object.assign(Error('launchctl_bootstrap_failed'), { detail: (r.stderr || '').trim() });
    return { file, log };
  }
  function off() {
    const had = existsSync(file);
    launchctl(['bootout', service]);
    if (had) unlinkSync(file);
    return had;
  }
  function status() {
    if (!existsSync(file)) return { on: false };
    const sec = Number(readFileSync(file, 'utf8').match(/<key>StartInterval<\/key><integer>(\d+)</)?.[1]);
    return { on: true, loaded: launchctl(['print', service]).status === 0, minutes: sec ? sec / 60 : null, file, log };
  }
  return { on, off, status };
}
