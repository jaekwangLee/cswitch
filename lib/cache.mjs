// 마지막 사용량 조회 결과(계정 줄)를 저장해 두고, 전환 화면을 열 때 바로 보여준다. 이메일·사용량만 담고 토큰은 담지 않는다.
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

export function saveCache(file, rows, at = Date.now()) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;   // 다 쓴 뒤 바꿔 끼워 읽는 쪽이 반쯤 쓴 파일을 보지 않게
  writeFileSync(tmp, JSON.stringify({ at, rows }), { mode: 0o600 });
  renameSync(tmp, file);
}
export function loadCache(file) {
  try { const c = JSON.parse(readFileSync(file, 'utf8')); return Number.isFinite(c?.at) && Array.isArray(c.rows) ? { at: c.at, rows: c.rows } : null; } catch { return null; }
}
export function ago(at, now = Date.now()) {
  const min = Math.floor((now - at) / 60_000);
  return min < 1 ? '방금' : min < 60 ? `${min}분 전` : min < 48 * 60 ? `${Math.floor(min / 60)}시간 전` : `${Math.floor(min / 1440)}일 전`;
}
