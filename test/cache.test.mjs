// 사용량 캐시: 마지막 결과를 바로 띄우고, 새 값은 뒤에서 받아 바꾼다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveCache, loadCache, ago, loadingLabel, failedLabel, doneLabel, stamp } from '../lib/cache.mjs';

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

test('label: 불러오는 중엔 프레임마다 로더가 돌고, 끝나면 몇 시 기준 최신인지 남긴다', () => {
  const frames = new Set(Array.from({ length: 10 }, (_, i) => loadingLabel(i)));
  assert.equal(frames.size, 10);
  assert.equal(loadingLabel(0), loadingLabel(10));
  for (const f of frames) assert.match(f, /불러오는 중/);
  assert.equal(doneLabel(new Date(2026, 11, 15, 9, 5).getTime()), ' ✓ 09:05 기준 최신 정보 · 최신화 완료 ');
  for (const t of [...frames, doneLabel(0), loadingLabel(0, 0), failedLabel(0)]) assert.doesNotMatch(t, /[[\]]/);   // fzf 동작 인자를 [] 로 감싸 보낸다
});

test('label: 「이전 값」 대신 지금 보이는 값이 언제 갱신된 것인지 보여준다 — 오늘이면 시각, 아니면 날짜까지', () => {
  const now = new Date(2026, 11, 17, 8, 30).getTime();
  assert.equal(stamp(new Date(2026, 11, 17, 8, 5).getTime(), now), '08:05');
  assert.equal(stamp(new Date(2026, 11, 16, 23, 50).getTime(), now), '12/16 23:50');
  assert.equal(loadingLabel(0, new Date(2026, 11, 17, 8, 5).getTime(), now), ' ⠋ 최신 사용량 불러오는 중… (08:05 기준 값) ');
  assert.equal(loadingLabel(0), ' ⠋ 최신 사용량 불러오는 중… ');   // 캐시가 없으면 시각을 지어내지 않는다
  assert.equal(failedLabel(new Date(2026, 11, 17, 8, 5).getTime(), now), ' ⚠️ 최신화 실패 — 08:05 기준 값 그대로 ');
  for (const t of [loadingLabel(3, 0, now), failedLabel(0, now)]) assert.doesNotMatch(t, /이전 값/);
});
