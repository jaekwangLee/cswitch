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
  assert.deepEqual(parseUsage(JSON.parse(USAGE(5)).result), { session: 5, week: 6, models: [{ model: 'Fable', pct: 7, reset: null }], sessionReset: null, weekReset: null });
  assert.deepEqual(parseUsage('nothing'), { session: null, week: null, models: [], sessionReset: null, weekReset: null });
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

const REAL = `Current session: 41% used · resets Dec 8 at 5pm (Asia/Seoul)
Current week (all models): 78% used · resets Dec 14 at 8am (Asia/Seoul)
Current week (Fable): 5% used · resets Dec 14 at 8:30am (Asia/Seoul)`;

test('usage: 리셋 시점을 CLI 가 보고한 그대로 읽고, 형식을 모르면 null', () => {
  const u = parseUsage(REAL);
  assert.deepEqual(u.sessionReset, { month: 12, day: 8, hour: 17, minute: 0 });
  assert.deepEqual(u.weekReset, { month: 12, day: 14, hour: 8, minute: 0 });
  assert.deepEqual(u.models, [{ model: 'Fable', pct: 5, reset: { month: 12, day: 14, hour: 8, minute: 30 } }]);
  assert.deepEqual(parseUsage('Current session: 3% used · resets 12am (Asia/Seoul)').sessionReset, { month: null, day: null, hour: 0, minute: 0 });
  assert.equal(parseUsage('Current session: 3% used · resets soon').sessionReset, null);
});

test('lines: 한 줄에 주간·리셋·5시간·리셋·모델별 주간 (시안 A)', () => {
  const at = (month, day, hour, minute = 0) => ({ month, day, hour, minute });
  const r = (alias, week, wr, session, sr, models) => ({ alias, account: `${alias}@x.y`, ok: true, usage: { week, weekReset: wr, session, sessionReset: sr, models } });
  const { header, lines } = accountLines([
    r('claudius', 78, at(12, 14, 8), 41, at(12, 8, 17), [{ model: 'Fable', pct: 5 }]),
    r('claribel', 60, at(12, 14, 8), 0, null, []),
  ], 'claudius');
  assert.equal(lines[0].text, '  claribel    ██████░░░░  60%    12/14 08:00    ░░░░░   0%    -            -');
  assert.equal(lines[1].text, '▶ claudius    ████████░░  78%    12/14 08:00    ██░░░  41%    17:00       5%');
  assert.match(header, /주간 +리셋 +5시간 +리셋 +Fable$/);
});

test('lines: 기본 폴더가 개별 계정 폴더와 같은 계정이면 기본 줄은 빼고 개별 폴더 값만 보여준다', () => {
  const r = (alias, account, week) => ({ alias, account, ok: true, usage: { week, session: 0, models: [] } });
  const rows = [r(DEFAULT_ALIAS, 'Clarence@x.y', 54), r('clarence', 'clarence@x.y', 93), r('claribel', 'claribel@x.y', 30)];
  const { best, lines } = accountLines(rows, 'clarence');
  assert.deepEqual(lines.map(l => l.alias), ['claribel', 'clarence']);
  assert.equal(best.alias, 'claribel');
  assert.match(lines[1].text, /^▶ clarence .* 93%/);
  assert.match(accountLines(rows, DEFAULT_ALIAS).lines[1].text, /^▶ clarence/);   // 기본을 쓰는 중이면 같은 계정 줄에 ▶
  assert.deepEqual(accountLines([r(DEFAULT_ALIAS, 'solo@x.y', 10), r('claribel', 'claribel@x.y', 30)], 'claribel').lines.map(l => l.alias), [DEFAULT_ALIAS, 'claribel']);   // 겹치지 않으면 그대로
});

test('exclude: 설정의 제외 목록에 든 계정은 폴더 별칭·로그인 이름 어느 쪽으로든 빠진다', () => {
  const h = home();
  assert.deepEqual(createAccounts({ home: h, exclude: ['WORK'] }).list().map(a => a.alias), [DEFAULT_ALIAS, 'alt']);
  const r = (alias, account, week) => ({ alias, account, ok: true, usage: { week, session: 0, models: [] } });
  const rows = [r('a', 'Clotho@x.y', 10), r('b', 'b@x.y', 20), r('clarimond', 'clarimond@x.y', 5)];
  assert.deepEqual(accountLines(rows, 'b', { exclude: ['clotho', 'Clarimond'] }).lines.map(l => l.alias), ['b']);
  assert.equal(accountLines(rows, 'b', { exclude: ['clarimond'] }).best.alias, 'a');
});
