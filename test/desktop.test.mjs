// 데스크탑 세션 목록 연결: 같은 조직 폴더끼리 연결만 만들고, 실제 파일·다른 조직·예약 작업은 건드리지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, lstatSync, readFileSync, existsSync, unlinkSync, utimesSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os';
const tempDir = () => mkdtempSync(join(tmpdir(), 'cswitch-'));

import { syncDesktopSessions } from '../lib/desktop.mjs';

test('desktop sync: 없는 세션은 연결하고, 실제 파일은 그대로 두며, 끊어진 연결은 치운다', () => {
  const r = tempDir(); const A = join(r, 'a'), B = join(r, 'b'), C = join(r, 'c');
  for (const d of [A, B, C]) mkdirSync(d);
  writeFileSync(join(A, 'local_1.json'), 'A1'); writeFileSync(join(A, 'local_2.json'), 'A2-old'); writeFileSync(join(A, 'scheduled-tasks.json'), 'S');
  writeFileSync(join(B, 'local_2.json'), 'B2-new'); writeFileSync(join(B, 'local_3.json'), 'B3');
  utimesSync(join(A, 'local_2.json'), 1000, 1000);
  writeFileSync(join(C, 'local_9.json'), 'C9');
  const folders = [{ org: 'o1', dir: A }, { org: 'o1', dir: B }, { org: 'o2', dir: C }];
  assert.deepEqual(syncDesktopSessions(folders), { folders: 3, linked: 2, cleaned: 0 });
  assert.equal(readFileSync(join(B, 'local_1.json'), 'utf8'), 'A1'); assert.ok(lstatSync(join(B, 'local_1.json')).isSymbolicLink());
  assert.equal(readFileSync(join(A, 'local_3.json'), 'utf8'), 'B3');
  assert.equal(readFileSync(join(A, 'local_2.json'), 'utf8'), 'A2-old'); assert.ok(!lstatSync(join(A, 'local_2.json')).isSymbolicLink());   // 실제 파일 유지
  assert.equal(existsSync(join(B, 'scheduled-tasks.json')), false);                  // 예약 작업은 공유하지 않는다
  assert.deepEqual(readdirSync(C), ['local_9.json']);                                // 다른 조직은 섞지 않는다
  assert.deepEqual(syncDesktopSessions(folders), { folders: 3, linked: 0, cleaned: 0 });   // 두 번째는 변화 없음
  unlinkSync(join(A, 'local_1.json'));
  assert.deepEqual(syncDesktopSessions(folders), { folders: 3, linked: 0, cleaned: 1 });   // 원본이 지워지면 연결도 치운다
  assert.equal(existsSync(join(B, 'local_1.json')), false);
});

test('desktop sync: 그 계정에서 지운 세션(deleted_ 표시)은 다시 연결하지 않는다', () => {
  const r = tempDir(); const A = join(r, 'a'), B = join(r, 'b'); for (const d of [A, B]) mkdirSync(d);
  writeFileSync(join(A, 'local_x1.json'), 'A'); writeFileSync(join(A, 'local_x2.json'), 'A'); mkdirSync(join(B, 'deleted_x1'));
  assert.deepEqual(syncDesktopSessions([{ org: 'o', dir: A }, { org: 'o', dir: B }]), { folders: 2, linked: 1, cleaned: 0 });
  assert.equal(existsSync(join(B, 'local_x1.json')), false); assert.equal(existsSync(join(B, 'local_x2.json')), true);
});

import { runningDesktopPid } from '../lib/desktop.mjs';
test('desktop pid: 같은 프로필 앱이 떠 있으면 그 pid, 이름이 앞부분만 같은 프로필·Helper 는 무시', () => {
  const S = '/Users/t/Library/Application Support';
  const ps = [
    `  100 /Applications/Claude.app/Contents/MacOS/Claude`,
    `  200 /Applications/Claude.app/Contents/MacOS/Claude --user-data-dir=${S}/Claude-acct-workshop`,
    `  300 /Applications/Claude.app/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper --user-data-dir=${S}/Claude-acct-work --type=gpu`,
    `  400 /Applications/Claude.app/Contents/MacOS/Claude --user-data-dir=${S}/Claude-acct-personal --foo`,
  ].join('\n');
  assert.equal(runningDesktopPid(ps, `${S}/Claude-acct-workshop`), 200);
  assert.equal(runningDesktopPid(ps, `${S}/Claude-acct-personal`), 400);
  assert.equal(runningDesktopPid(ps, `${S}/Claude-acct-work`), null);   // workshop 의 앞부분 · Helper 만 있음
  assert.equal(runningDesktopPid(ps, null), 100);                          // 주 프로필 = --user-data-dir 없음
  assert.equal(runningDesktopPid('', null), null);
});

import { profileHasSessions } from '../lib/desktop.mjs';
test('profileHasSessions: 프로필에 실제 세션 파일이 생겨야 true (연결·빈 폴더·없는 프로필은 false)', () => {
  const r = tempDir(); const P = join(r, 'Claude-acct-x'); const org = join(P, 'claude-code-sessions', 'acct', 'org');
  assert.equal(profileHasSessions(P), false);                                   // 프로필 없음
  mkdirSync(org, { recursive: true }); assert.equal(profileHasSessions(P), false);   // 로그인만 하고 세션 없음
  writeFileSync(join(r, 'src.json'), '{}'); symlinkSync(join(r, 'src.json'), join(org, 'local_a.json'));
  assert.equal(profileHasSessions(P), false);                                   // 연결만 있으면 아직 자기 세션 아님
  writeFileSync(join(org, 'local_b.json'), '{}'); assert.equal(profileHasSessions(P), true);
});

import { syncDesktopConfig } from '../lib/desktop.mjs';
test('desktop config: 기존 앱의 mcpServers 를 그 프로필에 복사하고, 나머지 키는 그대로 둔다', () => {
  const r = tempDir(); const M = join(r, 'Claude'), P = join(r, 'Claude-acct-x'); for (const d of [M, P]) mkdirSync(d);
  const F = 'claude_desktop_config.json', read = d => JSON.parse(readFileSync(join(d, F), 'utf8'));
  writeFileSync(join(M, F), JSON.stringify({ mcpServers: { a: { command: 'x' } }, preferences: { k: 'main' } }));
  writeFileSync(join(P, F), JSON.stringify({ mcpServers: { old: {} }, preferences: { k: 'mine' }, coworkUserFilesPath: '/p' }));
  assert.equal(syncDesktopConfig(M, P), 'synced');
  assert.deepEqual(read(P), { mcpServers: { a: { command: 'x' } }, preferences: { k: 'mine' }, coworkUserFilesPath: '/p' });
  assert.deepEqual(JSON.parse(readFileSync(join(P, F + '.cswitch-bak'), 'utf8')).mcpServers, { old: {} });   // 처음 덮어쓸 때 원본 백업
  assert.equal(lstatSync(join(P, F)).mode & 0o777, 0o600);
  assert.equal(syncDesktopConfig(M, P), 'same');                                       // 같으면 쓰지 않는다
  writeFileSync(join(M, F), JSON.stringify({ preferences: {} }));
  assert.equal(syncDesktopConfig(M, P), 'synced'); assert.equal('mcpServers' in read(P), false);   // 기존 앱에서 지우면 따라 지운다
  assert.equal(JSON.parse(readFileSync(join(P, F + '.cswitch-bak'), 'utf8')).mcpServers.old !== undefined, true);   // 백업은 첫 원본 유지
});

test('desktop config: 프로필이 없거나 파일이 깨졌으면 건드리지 않는다', () => {
  const r = tempDir(); const M = join(r, 'Claude'), P = join(r, 'Claude-acct-x'), F = 'claude_desktop_config.json';
  assert.equal(syncDesktopConfig(M, P), 'skip');                                       // 기존 앱 설정 없음
  mkdirSync(M); writeFileSync(join(M, F), JSON.stringify({ mcpServers: { a: {} } }));
  assert.equal(syncDesktopConfig(M, P), 'skip'); assert.equal(existsSync(P), false);   // 처음 여는 프로필은 만들지 않는다
  mkdirSync(P); writeFileSync(join(P, F), '{ broken');
  assert.equal(syncDesktopConfig(M, P), 'skip'); assert.equal(readFileSync(join(P, F), 'utf8'), '{ broken');
  unlinkSync(join(P, F)); assert.equal(syncDesktopConfig(M, P), 'synced');            // 폴더는 있는데 파일이 없으면 새로 만든다
  assert.deepEqual(JSON.parse(readFileSync(join(P, F), 'utf8')), { mcpServers: { a: {} } });
});

import { strayMainPid } from '../lib/desktop.mjs';
test('strayMainPid: 마지막 계정이 기존 앱 계정이 아닐 때 새로 뜬 기존 프로필 앱만 골라낸다', () => {
  const S = '/Users/t/Library/Application Support', EXE = '/Applications/Claude.app/Contents/MacOS/Claude';
  const ps = `  100 ${EXE}\n  200 ${EXE} --user-data-dir=${S}/Claude-acct-b\n`;
  assert.equal(strayMainPid(ps, new Set(), 'b', 'a'), 100);          // 마지막 계정 b, 기존 앱 a → 교체 대상
  assert.equal(strayMainPid(ps, new Set([100]), 'b', 'a'), null);    // 감시 시작 전부터 떠 있던 것은 그대로
  assert.equal(strayMainPid(ps, new Set(), 'a', 'a'), null);         // 마지막 계정이 기존 앱 계정이면 그대로
  assert.equal(strayMainPid(ps, new Set(), null, 'a'), null);        // 기록 없음
  assert.equal(strayMainPid(ps, new Set(), 'b', null), null);        // desktopMain 미지정 → 기존 앱이 누구인지 모름
  assert.equal(strayMainPid(`  200 ${EXE} --user-data-dir=${S}/Claude-acct-b\n`, new Set(), 'b', 'a'), null);
});
