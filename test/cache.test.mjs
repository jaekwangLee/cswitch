// 사용량 캐시: 마지막 결과를 바로 띄우고, 새 값은 뒤에서 받아 바꾼다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveCache, loadCache, ago } from '../lib/cache.mjs';

const file = () => join(mkdtempSync(join(tmpdir(), 'cswitch-cache-')), 'usage.json');

test('cache: 저장한 계정 줄을 그대로 읽고, 파일은 본인만 읽을 수 있다', () => {
  const f = file(), rows = [{ alias: 'a', dir: '/x/.claude-a', account: 'a@x.y', ok: true, usage: { week: 10, session: 1, models: [] } }];
  saveCache(f, rows, 1000);
  assert.deepEqual(loadCache(f), { at: 1000, rows });
  assert.equal(statSync(f).mode & 0o777, 0o600);
});

test('cache: 없거나 깨진 캐시는 null — 지어낸 값을 보여주지 않는다', () => {
  const f = file();
  assert.equal(loadCache(f), null);
  writeFileSync(f, '{oops'); assert.equal(loadCache(f), null);
  writeFileSync(f, JSON.stringify({ at: 1 })); assert.equal(loadCache(f), null);
});

test('ago: 몇 분 전 값인지 짧게', () => {
  const m = 60_000;
  assert.equal(ago(0, 30_000), '방금');
  assert.equal(ago(0, 5 * m), '5분 전');
  assert.equal(ago(0, 125 * m), '2시간 전');
  assert.equal(ago(0, 50 * 60 * m), '2일 전');
});
