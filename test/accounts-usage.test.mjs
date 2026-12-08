// 계정 발견 · 사용량 읽기 · 전환 화면 줄 목록
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { discoverAccounts, createAccounts, DEFAULT_ALIAS } from '../lib/accounts.mjs';
import { createUsage, parseUsage, accountLines } from '../lib/usage.mjs';

function home() {
  const h = mkdtempSync(join(tmpdir(), 'cswitch-'));
  for (const d of ['.claude', '.claude-work', '.claude-alt']) mkdirSync(join(h, d));
  writeFileSync(join(h, '.claude-file'), 'x'); writeFileSync(join(h, '.claude.json'), '{}');
  return h;
}
const USAGE = n => JSON.stringify({ result: `Current session: ${n}% used\nCurrent week (all models): ${n + 1}% used\nCurrent week (Fable): ${n + 2}% used` });
// 폴더별로 다른 계정·사용량을 돌려주는 가짜 CLI. alt 는 로그인 만료(사용량 못 읽음).
const fakeExec = async (b, a, cwd, opt) => {
  const dir = opt?.configDir; const key = dir === null ? 'base' : dir.endsWith('work') ? 'work' : 'alt';
  if (a[0] === 'auth') return JSON.stringify({ loggedIn: true, email: `${key}@x.y` });
  if (key === 'alt') return JSON.stringify({ result: 'Usage:' });
  return USAGE(key === 'work' ? 10 : 50);
};

test('accounts: ~/.claude-<별칭> 폴더만 계정으로 잡고 기본 계정을 맨 앞에 둔다', () => {
  const h = home();
  assert.deepEqual(discoverAccounts(h), [{ alias: DEFAULT_ALIAS, dir: null }, { alias: 'alt', dir: join(h, '.claude-alt') }, { alias: 'work', dir: join(h, '.claude-work') }]);
});

test('usage: /usage 출력에서 퍼센트만 뽑고, 없으면 null', () => {
  assert.deepEqual(parseUsage(JSON.parse(USAGE(5)).result), { session: 5, week: 6, models: [{ model: 'Fable', pct: 7 }] });
  assert.deepEqual(parseUsage('nothing'), { session: null, week: null, models: [] });
});

test('probe: 계정 폴더별로 읽고, 못 읽은 계정은 ok=false (수치를 지어내지 않는다)', async () => {
  const h = home(); const accounts = createAccounts({ home: h });
  const u = createUsage({ claudeBin: 'claude', cwd: join(h, 'cache'), exec: fakeExec, accounts });
  const work = await u.probe('WORK'), alt = await u.probe('alt');
  assert.equal(work.ok, true); assert.equal(work.account, 'work@x.y'); assert.equal(work.usage.week, 11);
  assert.equal(alt.ok, false); assert.equal(alt.usage.week, null);
  assert.equal(await u.probe('none'), null);
});

test('lines: 주간 여유 많은 순, 한도 소진 ⛔·임박 ⚠️, 소진 계정은 추천하지 않는다', () => {
  const r = (alias, week, session = 0, ok = true) => ({ alias, account: `${alias}@x.y`, ok, usage: { week, session, models: [] } });
  const { best, lines } = accountLines([r('a', 100), r('b', 96), r('c', 20), r('d', null, null, false)], 'b');
  assert.deepEqual(lines.map(l => l.alias), ['c', 'b', 'a', 'd']);
  assert.equal(best.alias, 'c');
  assert.match(lines[1].text, /^▶ b .* ⚠️$/); assert.match(lines[2].text, /⛔$/); assert.match(lines[3].text, /확인 불가/);
});
