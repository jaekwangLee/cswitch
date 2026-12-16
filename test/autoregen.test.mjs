// 백그라운드 사용량 최신화: launchd 예약 작업을 켜고·끄고·상태를 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createAutoregen, parseInterval, plist, launchPath, LABEL } from '../lib/autoregen.mjs';

test('autoregen: 주기는 분·시간으로 받고 5분~24시간 밖은 거절한다', () => {
  assert.equal(parseInterval('10'), 10);
  assert.equal(parseInterval('10m'), 10);
  assert.equal(parseInterval('1h'), 60);
  for (const bad of ['4m', '25h', 'abc', '', undefined, '-10']) assert.equal(parseInterval(bad), null, String(bad));
});

test('autoregen: plist 는 올바른 형식이고 regen 을 낮은 우선순위로 주기마다 부른다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cswitch-ar-'));
  const p = plist({ node: '/opt/node', script: '/a & b/cswitch.mjs', minutes: 10, path: '/usr/bin:/bin', user: 'me', log: '/x/autoregen.log' });
  const f = join(dir, 'x.plist'); writeFileSync(f, p);
  assert.equal(spawnSync('plutil', ['-lint', f]).status, 0);
  const j = JSON.parse(spawnSync('plutil', ['-convert', 'json', '-o', '-', f], { encoding: 'utf8' }).stdout);
  assert.deepEqual(j.ProgramArguments, ['/opt/node', '/a & b/cswitch.mjs', 'regen']);
  assert.equal(j.StartInterval, 600);
  assert.equal(j.Nice, 10); assert.equal(j.ProcessType, undefined);   // Background 는 조회가 시간 제한을 넘긴다
  assert.deepEqual(j.EnvironmentVariables, { PATH: '/usr/bin:/bin', USER: 'me' });   // USER 가 없으면 claude 가 키체인 로그인을 못 찾는다
});

test('autoregen: PATH 는 shim 이 아닌 진짜 claude 폴더 + node 폴더 + 표준 폴더만 — 세션 임시 폴더는 넘기지 않는다', () => {
  const has = new Set(['/repo/shim/claude', '/home/.local/bin/claude']);
  const p = launchPath({ envPath: '/tmp/session-guard:/repo/shim:/home/.local/bin:/usr/bin', shimDir: '/repo/shim', node: '/nvm/v22/bin/node', isExe: f => has.has(f) });
  assert.equal(p, '/home/.local/bin:/nvm/v22/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin');
});

function fake(status = {}) {
  const calls = [];
  return { calls, launchctl: args => { calls.push(args.join(' ')); return { status: status[args[0]] ?? 0, stderr: 'boom' }; } };
}

test('autoregen: 켜면 plist 를 쓰고 기존 것을 내린 뒤 다시 올린다 · 상태에 주기가 보인다 · 끄면 지운다', () => {
  const home = mkdtempSync(join(tmpdir(), 'cswitch-ar-')), f = fake();
  const ar = createAutoregen({ home, uid: 501, launchctl: f.launchctl });
  assert.deepEqual(ar.status(), { on: false });
  const { file } = ar.on({ minutes: 10, node: '/n', script: '/s', path: '/p' });
  assert.ok(readFileSync(file, 'utf8').includes(`<string>${LABEL}</string>`));
  assert.deepEqual(f.calls, [`bootout gui/501/${LABEL}`, `bootstrap gui/501 ${file}`]);
  assert.equal(ar.status().minutes, 10); assert.equal(ar.status().loaded, true);
  assert.equal(ar.off(), true); assert.equal(existsSync(file), false);
  assert.equal(ar.off(), false);
});

test('autoregen: launchd 등록이 실패하면 오류를 낸다', () => {
  const home = mkdtempSync(join(tmpdir(), 'cswitch-ar-')), f = fake({ bootstrap: 5 });
  assert.throws(() => createAutoregen({ home, uid: 501, launchctl: f.launchctl }).on({ minutes: 10, node: '/n', script: '/s', path: '/p' }), /launchctl_bootstrap_failed/);
});
