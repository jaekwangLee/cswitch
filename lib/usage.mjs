// 계정별 사용량: Claude Code CLI 가 직접 보고하는 값만 옮긴다 (모델 호출 0회, 토큰·인증정보를 읽지 않는다).
import { execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const ENV_KEYS = ['HOME', 'PATH', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'CLAUDE_CONFIG_DIR'];
const run = (bin, args, cwd, { configDir, timeout = 60_000 } = {}) => new Promise((ok, fail) => {
  const env = Object.fromEntries(ENV_KEYS.filter(k => process.env[k]).map(k => [k, process.env[k]]));
  if (configDir === null) delete env.CLAUDE_CONFIG_DIR; else if (configDir) env.CLAUDE_CONFIG_DIR = configDir;   // undefined = 현재 계정
  execFile(bin, args, { cwd, env, timeout, maxBuffer: 2_000_000 }, (e, out) => e ? fail(Object.assign(Error('usage_cli_failed'), { code: e.killed ? 'usage_timeout' : 'usage_cli_failed' })) : ok(out));
});

// "/usage" 출력에서 퍼센트만 뽑는다. 못 찾으면 null — 추측하지 않는다.
export function parseUsage(text) {
  const s = String(text || '');
  const pct = re => { const m = s.match(re); return m ? Number(m[1]) : null; };
  const models = [...s.matchAll(/Current week \((?!all models)([^)]+)\):\s*(\d+)% used/g)].map(m => ({ model: m[1], pct: Number(m[2]) }));
  return { session: pct(/Current session:\s*(\d+)% used/), week: pct(/Current week \(all models\):\s*(\d+)% used/), models };
}

// 계정 현황 막대. 주간 여유가 많은 순, 못 읽은 계정은 맨 아래 — 수치를 지어내지 않는다.
const bar = (pct, n) => { const f = Math.max(0, Math.min(n, Math.round(pct / 100 * n))); return '█'.repeat(f) + '░'.repeat(n - f); };
const cell = (pct, n) => pct == null ? `${'?'.repeat(n)}    ?` : `${bar(pct, n)} ${String(pct).padStart(3)}%`;
const full = u => (u.week ?? 0) >= 100 || (u.session ?? 0) >= 100;
const label = r => (r.account ? r.account.split('@')[0].toLowerCase() : r.alias);
// 정렬된 계정 줄 목록 (전환 화면용).
export function accountLines(rows, cur) {
  const ok = rows.filter(r => r.ok).sort((x, y) => (x.usage.week ?? 101) - (y.usage.week ?? 101)), bad = rows.filter(r => !r.ok);
  const w = Math.max(4, ...rows.map(r => label(r).length));
  const line = r => `${r.alias === cur ? '▶' : ' '} ${label(r).padEnd(w)}  ${r.ok ? `${cell(r.usage.week, 10)}  ${cell(r.usage.session, 5)}${full(r.usage) ? ' ⛔' : r.usage.week >= 95 ? ' ⚠️' : ''}` : '확인 불가 — 재로그인이 필요할 수 있음'}`;
  return { header: `  ${'계정'.padEnd(w - 2)}  주간             5시간`, best: ok.find(r => !full(r.usage)) || null, lines: [...ok, ...bad].map(r => ({ alias: r.alias, name: label(r), ok: r.ok, text: line(r) })) };
}
// probe(alias): 그 계정 폴더로 CLI 를 불러 로그인 계정·사용량을 읽는다. 전환 전 사용 가능 여부 확인용.
export function createUsage({ claudeBin, cwd, exec = run, accounts }) {
  async function read(configDir) {
    mkdirSync(cwd, { recursive: true });
    const opt = configDir === undefined ? undefined : { configDir };
    const [auth, out] = await Promise.all([
      exec(claudeBin, ['auth', 'status'], cwd, opt).then(JSON.parse).catch(() => null),
      exec(claudeBin, ['-p', '/usage', '--output-format', 'json', '--safe-mode'], cwd, opt).then(JSON.parse).catch(e => ({ failed: e.code || 'usage_cli_failed' })),
    ]);
    const u = parseUsage(out?.result);
    return { account: auth?.loggedIn ? auth.email : null, usage: u, ok: u.session != null || u.week != null, failed: out?.failed || null };
  }
  const probe = async alias => { const a = accounts.list().find(x => x.alias.toLowerCase() === String(alias).toLowerCase()); return a ? { ...a, ...await read(a.dir) } : null; };
  return { probe };
}
