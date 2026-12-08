import { existsSync, readFileSync, readdirSync, lstatSync, statSync, symlinkSync, unlinkSync, readlinkSync, writeFileSync, renameSync, copyFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';

// 데스크탑 앱은 세션 목록을 프로필/계정/조직 폴더별로 따로 둔다 (대화 기록 본문은 ~/.claude/projects 공용).
// 각 프로필의 "로그인된 계정" 폴더끼리 세션 파일(local_*.json)을 서로 연결해 어느 계정 창에서도 같은 목록이 보이게 한다.
// 연결(symlink)만 만들고 지운다 — 실제 파일은 건드리지 않는다. 예약 작업·보관 색인은 공유하지 않는다(이중 실행 방지).
const APP_SUPPORT = join(homedir(), 'Library', 'Application Support');
const ls = d => { try { return readdirSync(d); } catch { return []; } };
export function sessionFolders() {
  const out = [];
  for (const prof of ls(APP_SUPPORT).filter(n => n === 'Claude' || n.startsWith('Claude-acct-'))) {
    const base = join(APP_SUPPORT, prof, 'claude-code-sessions');
    let accts = ls(base);
    if (prof === 'Claude') {   // 주 프로필에는 예전 계정 폴더가 여럿 남아 있다 → 지금 로그인된 계정 것만
      let cur = null; try { cur = JSON.parse(readFileSync(join(APP_SUPPORT, prof, 'config.json'), 'utf8')).lastKnownAccountUuid; } catch { }
      accts = accts.filter(a => a === cur);
    }
    for (const a of accts) for (const org of ls(join(base, a))) { const dir = join(base, a, org); try { if (statSync(dir).isDirectory()) out.push({ org, dir }); } catch { } }
  }
  return out;
}
export function syncDesktopSessions(folders = sessionFolders()) {
  let linked = 0, cleaned = 0;
  for (const org of new Set(folders.map(f => f.org))) {
    const group = folders.filter(f => f.org === org); if (group.length < 2) continue;
    const newest = new Map();   // 파일명 → 가장 최근에 쓰인 실제 파일
    for (const f of group) for (const n of ls(f.dir).filter(n => /^local_.*\.json$/.test(n))) {
      const p = join(f.dir, n); const st = lstatSync(p);
      if (st.isSymbolicLink()) { if (!existsSync(p)) { unlinkSync(p); cleaned++; } continue; }
      if (!newest.has(n) || newest.get(n).mtime < st.mtimeMs) newest.set(n, { path: p, mtime: st.mtimeMs });
    }
    for (const f of group) {
      const gone = new Set(ls(f.dir).filter(n => n.startsWith('deleted_')).map(n => `local_${n.slice(8)}.json`));   // 그 계정에서 지운 세션은 되살리지 않는다
      for (const [n, src] of newest) {
      const p = join(f.dir, n); if (p === src.path || gone.has(n)) continue;
      let st = null; try { st = lstatSync(p); } catch { }
      if (st && !st.isSymbolicLink()) continue;                      // 그 폴더의 실제 파일은 그대로 둔다
      if (st) { if (readlinkSync(p) === src.path) continue; unlinkSync(p); }
      symlinkSync(src.path, p); linked++;
      }
    }
  }
  return { folders: folders.length, linked, cleaned };
}

// 그 프로필에 자기 세션(연결이 아닌 실제 local_*.json)이 하나라도 있는가. 없으면 아직 연결 대상이 아니다.
export function profileHasSessions(profileDir) {
  const base = join(profileDir, 'claude-code-sessions');
  for (const a of ls(base)) for (const org of ls(join(base, a))) for (const n of ls(join(base, a, org))) {
    if (!/^local_.*\.json$/.test(n)) continue;
    try { if (!lstatSync(join(base, a, org, n)).isSymbolicLink()) return true; } catch { }
  }
  return false;
}

// `ps -axo pid=,command=` 출력에서 그 프로필(dir; null = 주 프로필)로 떠 있는 데스크탑 앱 본체의 pid. 없으면 null.
// 같은 프로필을 `open -n` 으로 또 띄우면 창이 하나 더 생기므로(앱이 프로필별 단일 실행을 막지 않음) 먼저 확인한다.
export function runningDesktopPid(psOut, dir) {
  const EXE = 'Claude.app/Contents/MacOS/Claude', FLAG = '--user-data-dir=';
  for (const line of psOut.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/); if (!m) continue;
    const cmd = m[2], i = cmd.indexOf(EXE); if (i < 0 || !/^( |$)/.test(cmd.slice(i + EXE.length))) continue;   // Helper 등은 제외
    const args = cmd.slice(i + EXE.length), j = args.indexOf(FLAG);
    if (dir == null ? j < 0 : j >= 0 && args.startsWith(dir, j + FLAG.length) && /^( |$)/.test(args.slice(j + FLAG.length + dir.length))) return Number(m[1]);
  }
  return null;
}

// 「구성 편집」 파일(claude_desktop_config.json)의 mcpServers 를 기존 앱(정본)에서 그 프로필로 복사한다.
// preferences 등 나머지 키는 계정별 상태가 섞여 있어 그대로 둔다. 처음 덮어쓸 때 원본을 .cswitch-bak 으로 한 번 남긴다.
// 'synced' | 'same' | 'skip'(정본 없음·프로필 없음·파일 깨짐 — 건드리지 않음)
const CONFIG = 'claude_desktop_config.json';
export function syncDesktopConfig(mainDir, profileDir) {
  let src; try { src = JSON.parse(readFileSync(join(mainDir, CONFIG), 'utf8')); } catch { return 'skip'; }
  if (!existsSync(profileDir)) return 'skip';
  const file = join(profileDir, CONFIG); let dst = {};
  if (existsSync(file)) { try { dst = JSON.parse(readFileSync(file, 'utf8')); } catch { return 'skip'; } }
  if (!dst || typeof dst !== 'object' || Array.isArray(dst)) return 'skip';
  if (isDeepStrictEqual(src.mcpServers, dst.mcpServers)) return 'same';
  if (existsSync(file) && !existsSync(file + '.cswitch-bak')) copyFileSync(file, file + '.cswitch-bak');
  if (src.mcpServers === undefined) delete dst.mcpServers; else dst.mcpServers = src.mcpServers;
  const tmp = `${file}.cswitch-tmp`; writeFileSync(tmp, JSON.stringify(dst, null, 2), { mode: 0o600 }); renameSync(tmp, file);
  return 'synced';
}

// 원래 Claude(Dock·Spotlight 등)는 항상 기존 프로필로 뜬다. 마지막으로 전환한 계정(last)이 기존 앱 계정(main)이 아니면
// 감시를 시작한 뒤 새로 뜬 기존 프로필 앱의 pid 를 돌려준다 → 감시기가 그 창을 닫고 마지막 계정 프로필로 다시 연다.
export function strayMainPid(psOut, seen, last, main) {
  if (!last || !main || last.toLowerCase() === main.toLowerCase()) return null;
  const pid = runningDesktopPid(psOut, null);
  return pid && !seen.has(pid) ? pid : null;
}
