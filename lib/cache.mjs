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
// 전환 화면 맨 위 테두리 문구: 불러오는 동안은 프레임마다 로더를 돌리고, 끝나면 몇 시 기준 값인지 남긴다.
const SPIN = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
// 지금 보이는 값이 언제 갱신된 것인지: 오늘이면 시각만, 아니면 날짜까지 (12/16 09:05).
export function stamp(at, now = Date.now()) {
  const d = new Date(at), n = new Date(now), two = x => String(x).padStart(2, '0');
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return d.toDateString() === n.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
export const loadingLabel = (i, at, now) => ` ${SPIN[i % SPIN.length]} 최신 사용량 불러오는 중…${at == null ? '' : ` (${stamp(at, now)} 기준 값)`} `;
export const failedLabel = (at, now) => ` ⚠️ 최신화 실패 — ${at == null ? '이전' : `${stamp(at, now)} 기준`} 값 그대로 `;
export function doneLabel(at) {
  const d = new Date(at), two = n => String(n).padStart(2, '0');
  return ` ✓ ${two(d.getHours())}:${two(d.getMinutes())} 기준 최신 정보 · 최신화 완료 `;
}
