// 계정 전환: list → 계정 줄 목록(TSV), apply <이름> → 터미널 claude · 데스크탑 앱(· 선택: JK Agent OS Slack 서버)을 한 번에 바꾼다.
// 토큰·인증 파일은 읽지 않는다. 계정 판별은 `claude auth status`·`/usage` 출력만 쓴다.
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccounts, DEFAULT_ALIAS } from '../lib/accounts.mjs';
import { createUsage, accountLines } from '../lib/usage.mjs';
import { saveCache, loadCache, ago, loadingLabel, failedLabel, doneLabel } from '../lib/cache.mjs';
import { createAutoregen, parseInterval, launchPath, DEFAULT_MIN } from '../lib/autoregen.mjs';
import { syncDesktopSessions, runningDesktopPid, profileHasSessions, syncDesktopConfig, strayMainPid } from '../lib/desktop.mjs';

const HOME = homedir();
const AGENT = process.env.JK_AGENT_HOME || null;                    // 선택: JK Agent OS 설치 폴더 (Slack 서버 계정도 함께 전환)
const POINTER = join(HOME, '.config', 'claude-account');          // shim/claude 가 읽는다 (비어 있으면 기본 계정)
const DESKTOP_POINTER = join(HOME, '.config', 'claude-desktop-account');   // 마지막으로 연 데스크탑 계정(이메일 앞부분) — 실행 앱 「Claude (cswitch)」 가 읽는다
const SETTINGS = join(HOME, '.config', 'claude-switch.json');     // { claudeBin, desktopMain: 기존 데스크탑 앱에 로그인된 계정 이름, exclude: 전환 대상에서 뺄 계정 이름들 }
const conf = { claudeBin: 'claude', desktopMain: null, exclude: [], ...(existsSync(SETTINGS) ? JSON.parse(readFileSync(SETTINGS, 'utf8')) : {}) };

const accounts = createAccounts({ exclude: conf.exclude });
const usage = createUsage({ claudeBin: conf.claudeBin, cwd: join(HOME, '.cache', 'cswitch'), accounts });
const pointer = () => { try { return readFileSync(POINTER, 'utf8').trim() || DEFAULT_ALIAS; } catch { return DEFAULT_ALIAS; } };
const nameOf = r => (r.account ? r.account.split('@')[0].toLowerCase() : r.alias);
const out = s => process.stdout.write(s + '\n');

// 전환 화면: 마지막 조회 결과(캐시)를 바로 띄우고, 새 값은 뒤에서 받아 fzf 가 목록·머리글·도움말을 바꿔 끼운다.
const CACHE = join(HOME, '.cache', 'cswitch', 'usage.json');
async function fresh() {
  const rows = await Promise.all(accounts.list().map(a => usage.probe(a.alias)));
  saveCache(CACHE, rows); return { at: Date.now(), rows };
}
const view = c => accountLines(c.rows, pointer(), { exclude: conf.exclude });
const printRows = c => { for (const l of view(c).lines) out(`${l.alias}\t${l.text}`); };
// list: 새로 조회해 머리글(#)과 줄을 낸다. --cached: 캐시만 (없으면 종료코드 1). rows: 캐시의 줄만 (fzf reload 용).
async function list(flags) {
  const c = flags.has('--cached') ? loadCache(CACHE) : await fresh();
  if (!c) { process.exitCode = 1; return; }
  out(`#\t${view(c).header}`); printRows(c);
}
// 전환 화면을 연 뒤 뒤에서 새로 조회한다. 그동안 그 fzf(--listen) 맨 위 테두리에서 로더를 돌리고,
// 끝나면 캐시 다시 읽기와 「몇 시 기준 최신화 완료」를 보낸다. fzf 가 이미 닫혔으면 캐시만 남는다.
const SPIN_MS = 120;
async function refresh() {
  const port = process.env.FZF_PORT;
  const post = body => fetch(`http://127.0.0.1:${port}`, { method: 'POST', headers: { 'x-api-key': process.env.FZF_API_KEY || '' }, body }).then(r => r.ok, () => false);
  let done = false, failed = false;
  const shown = loadCache(CACHE)?.at;   // 새 값을 받기 전까지 화면에 떠 있는 값의 갱신 시각
  const job = fresh().catch(() => { failed = true; }).finally(() => { done = true; });
  for (let i = 1; port && !done; i++) { if (!await post(`change-border-label[${loadingLabel(i, shown)}]`)) break; await sleep(SPIN_MS); }
  await job;
  if (!port) return;
  const me = (...a) => [process.execPath, fileURLToPath(import.meta.url), ...a].map(x => `'${x.replaceAll("'", "'\\''")}'`).join(' ');
  const label = failed ? failedLabel(shown) : doneLabel(loadCache(CACHE)?.at ?? Date.now());
  // reload 를 맨 뒤에: --track 과 함께면 reload 뒤에 이은 동작은 실행되지 않는다
  await post(`change-border-label[${label}]+transform-header(${me('header')})+transform-footer(${me('footer')})+reload(${me('rows')})`);
}
// launchd 가 주기마다 부르는 갱신. 모든 계정이 실패하면(잠자기 직후 네트워크 끊김 등) 캐시를 덮지 않는다 — 이전 값이 「확인 불가」로 바뀌지 않게.
async function regen() {
  const rows = await Promise.all(accounts.list().map(a => usage.probe(a.alias).catch(() => null)));
  if (!rows.some(r => r?.ok)) { out(`${new Date().toISOString()} 모든 계정 조회 실패 — 캐시 유지 (${[...new Set(rows.map(r => r?.failed || (r?.account ? 'parse' : 'auth')))].join(',')})`); return; }
  saveCache(CACHE, rows.filter(Boolean));
}
function autoregen(rest) {
  const ar = createAutoregen({ home: HOME });
  const op = rest.find(x => !x.startsWith('--')) || 'on';
  const opt = rest.find(x => x.startsWith('--autoregen='));
  if (op === 'off') { out(ar.off() ? '✓ 백그라운드 최신화 끔' : '이미 꺼져 있음'); return; }
  if (op === 'status') {
    const s = ar.status(), c = loadCache(CACHE);
    out(s.on ? `켜짐 · ${s.minutes}분마다${s.loaded ? '' : ' (launchd 에 올라가 있지 않음 — cswitch --autoregen 으로 다시 켜기)'}` : '꺼짐');
    if (c) out(`마지막 갱신 ${ago(c.at)}`);
    return;
  }
  if (op !== 'on') { out('usage: cswitch --autoregen[=10m] [on|off|status]'); process.exitCode = 2; return; }
  const minutes = opt ? parseInterval(opt.slice('--autoregen='.length)) : DEFAULT_MIN;
  if (minutes == null) { out('주기는 5분~24시간 사이로 적습니다 (예: --autoregen=10m, --autoregen=1h)'); process.exitCode = 2; return; }
  try {
    const node = process.env.CSWITCH_NODE || process.execPath;   // 래퍼가 찾은 경로 그대로 (brew 의 버전 폴더 경로는 업그레이드하면 사라진다)
    const script = fileURLToPath(import.meta.url), path = launchPath({ envPath: process.env.PATH, shimDir: join(dirname(dirname(script)), 'shim'), node });
    const r = ar.on({ minutes, node, script, path, user: userInfo().username });   // USER 가 없으면 claude 가 키체인 로그인을 못 찾는다
    out(`✓ ${minutes}분마다 백그라운드에서 사용량 최신화 (지금 한 번 바로 실행)\n  끄기: cswitch --autoregen off · 상태: cswitch --autoregen status\n  기록: ${r.log}`);
  } catch (e) { out(`✗ launchd 등록 실패${e.detail ? ` — ${e.detail}` : ''}`); process.exitCode = 1; }
}
// 도움말 2줄. --stale: 캐시 값을 보여주는 중 (갱신 중 표시는 맨 위 테두리가 맡는다).
function footer(flags) {
  const c = loadCache(CACHE); const best = c && view(c).best;
  const note = !c ? '' : flags.has('--stale') ? ` · ${ago(c.at)} 값` : ` · ${ago(c.at)} 갱신`;
  out(`▶ 지금 계정 · 여유 많은 순${best ? ` · 추천 ${best.alias}` : ''}${note}\n↑↓ 이동 · Enter 전환 · Esc 취소`);
}

function serverPid(root) {
  let pid; try { pid = Number(readFileSync(resolve(root, 'state/worker.pid'), 'utf8')); } catch { return null; }
  if (!Number.isInteger(pid) || pid < 2) return null;
  try { process.kill(pid, 0); return pid; } catch (e) { return e.code === 'EPERM' ? pid : null; }
}
async function applyServer(alias) {
  if (!AGENT) return null;
  const dbPath = resolve(AGENT, 'state/tasks.sqlite'); if (!existsSync(dbPath)) return 'JK Agent OS 설치를 찾지 못함 — 건너뜀';
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath); db.exec('PRAGMA busy_timeout=3000');
  db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('account', alias); db.close();
  const pid = serverPid(AGENT); if (!pid) return '저장됨 (서버가 꺼져 있어 다음 시작 때 적용)';
  process.kill(pid, 'SIGUSR2'); return '✓ 전환 (지금부터 시작하는 실행에 적용)';
}

const APPSUP = join(HOME, 'Library', 'Application Support');
// 새 프로필은 첫 세션이 생기기 전엔 연결할 폴더가 없다 → 백그라운드에서 첫 세션을 기다렸다가 한 번 연결한다 (프로필당 하나만).
const WAIT_MIN = 30, WAIT_STEP_MS = 5000;
const waitPidFile = dir => join(HOME, '.cache', 'cswitch', `wait-${dir.split('/').pop()}.pid`);
function watchFirstSession(dir) {
  const pf = waitPidFile(dir);
  try { process.kill(Number(readFileSync(pf, 'utf8')), 0); return true; } catch { }   // 이미 기다리는 중
  mkdirSync(join(HOME, '.cache', 'cswitch'), { recursive: true });
  const c = spawn(process.execPath, [new URL(import.meta.url).pathname, 'wait-sync', dir], { stdio: 'ignore', detached: true });
  writeFileSync(pf, String(c.pid)); c.unref(); return true;
}
async function waitSync(dir) {
  const pf = waitPidFile(dir), end = Date.now() + WAIT_MIN * 60000;
  try {
    while (Date.now() < end) {
      if (profileHasSessions(dir)) { await new Promise(r => setTimeout(r, WAIT_STEP_MS)); syncDesktopSessions(); return; }   // 파일이 다 쓰이도록 한 박자 쉬고 연결
      await new Promise(r => setTimeout(r, WAIT_STEP_MS));
    }
  } finally { try { if (readFileSync(pf, 'utf8') === String(process.pid)) unlinkSync(pf); } catch { } }
}
function applyDesktop(name) {
  if (process.platform !== 'darwin') return '이 OS 는 지원하지 않음 — 건너뜀';
  const main = conf.desktopMain && conf.desktopMain.toLowerCase() === name;
  const dir = join(APPSUP, main ? 'Claude' : `Claude-acct-${name}`);
  const first = !main && !existsSync(dir);
  let note = ''; try { const r = syncDesktopSessions(); if (r.linked || r.cleaned) note = `\n                 세션 목록 연결 +${r.linked}${r.cleaned ? ` · 정리 ${r.cleaned}` : ''} (이미 열려 있던 창은 닫았다 열어야 보임)`; } catch (e) { note = `\n                 세션 목록 연결 실패 (${e.code || 'error'})`; }
  const waiting = !main && !profileHasSessions(dir) && watchFirstSession(dir);
  if (waiting) note += `\n                 이 창에서 Code 탭 세션을 처음 만들면 기존 세션 목록이 자동으로 연결됩니다 (${WAIT_MIN}분 동안 대기 · 연결 후 창을 닫았다 열면 보임)`;
  const pid = runningDesktopPid(spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).stdout || '', main ? null : dir);
  if (!main && conf.desktopMain) {   // 「구성 편집」의 MCP 서버 설정은 기존 앱 것을 정본으로 맞춘다 (앱은 시작할 때 읽는다)
    let r; try { r = syncDesktopConfig(join(APPSUP, 'Claude'), dir); } catch (e) { r = `fail:${e.code || 'error'}`; }
    if (r === 'synced') note += `\n                 구성 편집(MCP 서버) 설정을 기존 앱과 맞춤${pid ? ' (이미 열린 창은 종료 후 다시 열어야 적용)' : ''}`;
    else if (r.startsWith('fail:')) note += `\n                 구성 편집 설정 맞추기 실패 (${r.slice(5)})`;
  }
  if (pid) {   // 이미 떠 있으면 새로 띄우지 않고 그 창을 앞으로 (open -n 은 같은 프로필이라도 창을 하나 더 만든다)
    spawnSync('osascript', ['-e', `tell application "System Events" to set frontmost of (first process whose unix id is ${pid}) to true`], { stdio: 'ignore' });
    return `✓ 이미 열려 있는 ${main ? '기존' : `${name} 전용`} 앱 창을 앞으로` + note;
  }
  spawn('open', main ? ['-a', 'Claude'] : ['-n', '-a', 'Claude', '--args', `--user-data-dir=${dir}`], { stdio: 'ignore', detached: true }).unref();
  return (main ? '✓ 기존 앱 창을 앞으로' : first ? `✓ ${name} 전용 앱을 열었습니다 — 처음이라 그 창에서 ${name} 계정으로 로그인합니다` : `✓ ${name} 전용 앱 창을 열었습니다`) + note;
}

async function apply(input, flags) {
  const all = await Promise.all(accounts.list().map(a => ({ ...a })));
  let a = all.find(x => x.alias.toLowerCase() === input.toLowerCase());
  let p = a ? await usage.probe(a.alias) : null;
  if (!p) { const rows = await Promise.all(all.map(x => usage.probe(x.alias))); p = rows.find(r => nameOf(r) === input.toLowerCase()) || null; }   // 로그인 이메일 앞부분으로도 받는다
  if (!p) { out(`등록되지 않은 계정: ${input}`); process.exitCode = 2; return; }
  if (conf.exclude.some(x => [p.alias, nameOf(p)].includes(String(x).toLowerCase()))) { out(`제외된 계정: ${input} (~/.config/claude-switch.json 의 exclude)`); process.exitCode = 2; return; }
  if (!p.ok) { out(`⚠️ ${p.alias} 계정은 지금 쓸 수 없어 전환하지 않았습니다 (사용량 확인 불가 — 로그인 만료일 수 있음)\n   재로그인: ${p.dir ? `CLAUDE_CONFIG_DIR=${p.dir} ` : ''}claude auth login`); process.exitCode = 1; return; }
  const name = nameOf(p);
  mkdirSync(join(HOME, '.config'), { recursive: true });
  writeFileSync(POINTER, p.dir ? p.alias : '', { mode: 0o600 });
  out(`→ ${name} 로 전환`);
  out(`  터미널 claude  ✓ 새로 여는 claude 부터 적용 (이미 열린 창은 그대로)`);
  const srv = flags.has('--no-slack') ? (AGENT ? '건너뜀' : null) : await applyServer(p.alias);
  if (srv) out(`  Slack 서버     ${srv}`);
  if (!flags.has('--no-desktop')) writeFileSync(DESKTOP_POINTER, name, { mode: 0o600 });
  out(`  데스크탑 앱    ${flags.has('--no-desktop') ? '건너뜀' : applyDesktop(name)}`);
}

// 실행 앱 「Claude (cswitch)」: 마지막으로 전환한 계정의 데스크탑 프로필로 연다 (Dock 의 원래 Claude 는 항상 기존 프로필로 열린다)
const lastDesktop = () => { try { return readFileSync(DESKTOP_POINTER, 'utf8').trim().toLowerCase() || null; } catch { return null; } };
function openDesktop() {
  let name = lastDesktop();
  name ||= conf.desktopMain ? conf.desktopMain.toLowerCase() : null;
  if (!name || !/^[a-z0-9._-]+$/.test(name)) { spawn('open', ['-a', 'Claude'], { stdio: 'ignore', detached: true }).unref(); return '✓ 기존 앱을 열었습니다'; }
  return applyDesktop(name);
}

// 감시기(LaunchAgent): 원래 Claude 가 기존 프로필로 새로 뜨면, 마지막 계정이 기존 앱 계정이 아닐 때 그 창을 닫고 마지막 계정 프로필로 다시 연다.
// 감시 시작 전부터 떠 있었거나 마지막 계정이 기존 앱 계정일 때 뜬 기존 앱은 그대로 둔다. 데이터는 건드리지 않는다.
const WATCH_MS = 1500, sleep = ms => new Promise(r => setTimeout(r, ms));
const psOut = () => spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).stdout || '';
async function watchDesktop() {
  const seen = new Set(); const log = m => out(`${new Date().toISOString()} ${m}`);
  log(`감시 시작 (기존 앱 계정: ${conf.desktopMain || '미지정'})`);
  for (;;) {
    const ps = psOut(), last = lastDesktop(), pid = strayMainPid(ps, seen, last, conf.desktopMain);
    if (!pid) { const cur = runningDesktopPid(ps, null); if (cur) seen.add(cur); await sleep(WATCH_MS); continue; }
    log(`기존 프로필 앱(pid ${pid})이 떠서 닫고 ${last} 로 다시 엽니다`);
    try { process.kill(pid, 'SIGTERM'); } catch { }
    for (let i = 0; i < 40 && runningDesktopPid(psOut(), null) === pid; i++) await sleep(250);
    if (runningDesktopPid(psOut(), null) === pid) { log(`pid ${pid} 가 닫히지 않아 그대로 둠`); seen.add(pid); continue; }
    try { log(openDesktop().split('\n')[0]); } catch (e) { log(`다시 열기 실패 (${e.code || e.message})`); }
    await sleep(WATCH_MS);
  }
}

if (import.meta.url !== `file://${process.argv[1]}`) { /* imported for tests */ } else {
const [cmd, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter(x => x.startsWith('--'))); const arg = rest.find(x => !x.startsWith('--'));
if (cmd === 'list') await list(flags);
else if (cmd === 'rows') { const c = loadCache(CACHE); if (c) printRows(c); }
else if (cmd === 'refresh') spawn(process.execPath, [fileURLToPath(import.meta.url), 'refresh-run'], { stdio: 'ignore', detached: true }).unref();   // fzf 가 실행 셸을 정리해도 살아남게 분리
else if (cmd === 'refresh-run') await refresh();
else if (cmd === 'regen') await regen();
else if (cmd === 'autoregen') autoregen(rest);
else if (cmd === 'header') { const c = loadCache(CACHE); if (c) out(view(c).header); }
else if (cmd === 'footer') footer(flags);
else if (cmd === 'loading-label') out(loadingLabel(0, loadCache(CACHE)?.at));   // 전환 화면 첫 테두리 문구
else if (cmd === 'desktop') out(openDesktop());
else if (cmd === 'watch') await watchDesktop();
else if (cmd === 'sync') out(JSON.stringify(syncDesktopSessions()));
else if (cmd === 'wait-sync' && arg) await waitSync(arg);
else if (cmd === 'apply' && arg) await apply(arg, flags);
else { out('usage: cswitch [이름] [--no-slack] [--no-desktop]'); process.exitCode = 2; }
}
