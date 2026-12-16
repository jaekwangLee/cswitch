// 계정별 사용량: Claude Code CLI 가 직접 보고하는 값만 옮긴다 (모델 호출 0회, 토큰·인증정보를 읽지 않는다).
import { execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { DEFAULT_ALIAS } from './accounts.mjs';

const ENV_KEYS = ['HOME', 'PATH', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'CLAUDE_CONFIG_DIR'];
const run = (bin, args, cwd, { configDir, timeout = 60_000 } = {}) => new Promise((ok, fail) => {
  const env = Object.fromEntries(ENV_KEYS.filter(k => process.env[k]).map(k => [k, process.env[k]]));
  env.CSWITCH_OFF = '1';   // PATH 의 shim/claude 가 고른 계정으로 바꾸지 않게 — 기본 계정 칸에 다른 계정 값이 나온다
  if (configDir === null) delete env.CLAUDE_CONFIG_DIR; else if (configDir) env.CLAUDE_CONFIG_DIR = configDir;   // undefined = 현재 계정
  execFile(bin, args, { cwd, env, timeout, maxBuffer: 2_000_000 }, (e, out) => e ? fail(Object.assign(Error('usage_cli_failed'), { code: e.killed ? 'usage_timeout' : 'usage_cli_failed' })) : ok(out));
});

// "/usage" 출력에서 퍼센트와 리셋 시점을 뽑는다. 못 찾으면 null — 추측하지 않는다.
// 리셋 시점은 CLI 가 이미 로컬 시간대로 보고한 값을 그대로 옮긴다 (예: "resets Dec 14 at 8am (Asia/Seoul)").
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function parseReset(text) {
  const m = String(text || '').match(/^(?:([A-Z][a-z]{2}) (\d{1,2}) at )?(\d{1,2})(?::(\d{2}))?(am|pm)\b/);
  if (!m) return null;
  const month = m[1] ? MONTHS.indexOf(m[1]) + 1 : null; if (month === 0) return null;
  const h = Number(m[3]) % 12 + (m[5] === 'pm' ? 12 : 0);
  return { month, day: m[2] ? Number(m[2]) : null, hour: h, minute: m[4] ? Number(m[4]) : 0 };
}
export function parseUsage(text) {
  const s = String(text || '');
  const row = re => { const m = s.match(re); return m ? { pct: Number(m[1]), reset: m[2] ? parseReset(m[2]) : null } : { pct: null, reset: null }; };
  const TAIL = '(\\d+)% used(?: · resets ([^\\n]+))?';
  const models = [...s.matchAll(new RegExp(`Current week \\((?!all models)([^)]+)\\):\\s*${TAIL}`, 'g'))].map(m => ({ model: m[1], pct: Number(m[2]), reset: m[3] ? parseReset(m[3]) : null }));
  const session = row(new RegExp(`Current session:\\s*${TAIL}`)), week = row(new RegExp(`Current week \\(all models\\):\\s*${TAIL}`));
  return { session: session.pct, week: week.pct, models, sessionReset: session.reset, weekReset: week.reset };
}

// 계정 현황 막대. 주간 여유가 많은 순, 못 읽은 계정은 맨 아래 — 수치를 지어내지 않는다.
const bar = (pct, n) => { const f = Math.max(0, Math.min(n, Math.round(pct / 100 * n))); return '█'.repeat(f) + '░'.repeat(n - f); };
const cell = (pct, n) => pct == null ? `${'?'.repeat(n)}    ?` : `${bar(pct, n)} ${String(pct).padStart(3)}%`;
const full = u => (u.week ?? 0) >= 100 || (u.session ?? 0) >= 100;
const label = r => (r.account ? r.account.split('@')[0].toLowerCase() : r.alias);
// 화면 폭: 한글은 두 칸.
const GAP = '    ';   // 열 사이 간격 — 어느 값이 어느 머리글 것인지 구분되게
const width = t => [...t].reduce((n, c) => n + (/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(c) ? 2 : 1), 0);
const padEnd = (t, n) => t + ' '.repeat(Math.max(0, n - width(t))), padStart = (t, n) => ' '.repeat(Math.max(0, n - width(t))) + t;
const two = n => String(n).padStart(2, '0');
const clock = r => `${two(r.hour)}:${two(r.minute)}`;
const when = r => r == null ? '-' : r.month == null ? clock(r) : `${r.month}/${r.day} ${clock(r)}`;   // 주간: 12/14 08:00
// 정렬된 계정 줄 목록 (전환 화면용). 한 줄에 주간·리셋·5시간·리셋·모델별 주간.
// 기본 폴더(~/.claude)가 개별 폴더(~/.claude-<별칭>)와 같은 계정이면 기본 줄은 뺀다 — 같은 이름이 두 줄로 보이지 않게, 개별 폴더 값을 쓴다.
// exclude: 전환 대상에서 뺄 계정 — 폴더 별칭이나 로그인 이메일 앞부분이 같으면 뺀다 (대소문자 무시).
export function accountLines(all, cur, { exclude = [] } = {}) {
  const ex = new Set(exclude.map(x => String(x).toLowerCase()));
  all = all.filter(r => !ex.has(r.alias.toLowerCase()) && !ex.has(label(r)));
  const key = r => r.account?.toLowerCase();
  const dup = r => r.alias === DEFAULT_ALIAS && key(r) && all.some(x => x.alias !== DEFAULT_ALIAS && key(x) === key(r));
  const gone = all.find(r => r.alias === cur && dup(r));
  if (gone) cur = all.find(x => x.alias !== DEFAULT_ALIAS && key(x) === key(gone)).alias;
  const rows = all.filter(r => !dup(r));
  const ok = rows.filter(r => r.ok).sort((x, y) => (x.usage.week ?? 101) - (y.usage.week ?? 101)), bad = rows.filter(r => !r.ok);
  const w = Math.max(4, ...rows.map(r => label(r).length));
  const models = [...new Set(ok.flatMap(r => (r.usage.models || []).map(m => m.model)))].map(name => ({ name, w: Math.max(4, width(name)) }));
  const pctOf = (r, name) => { const m = (r.usage.models || []).find(x => x.model === name); return m ? `${m.pct}%` : '-'; };
  const cols = r => [`${cell(r.usage.week, 10)}`, padEnd(when(r.usage.weekReset), 11), cell(r.usage.session, 5), padEnd(r.usage.sessionReset ? clock(r.usage.sessionReset) : '-', 5), ...models.map(m => padStart(pctOf(r, m.name), m.w))];
  const line = r => `${r.alias === cur ? '▶' : ' '} ${label(r).padEnd(w)}${GAP}${r.ok ? `${cols(r).join(GAP)}${full(r.usage) ? ' ⛔' : r.usage.week >= 95 ? ' ⚠️' : ''}` : '확인 불가 — 재로그인이 필요할 수 있음'}`;
  const header = `  ${padEnd('계정', w)}${GAP}${[padEnd('주간', 15), padEnd('리셋', 11), padEnd('5시간', 10), padEnd('리셋', 5), ...models.map(m => padStart(m.name, m.w))].join(GAP)}`.trimEnd();
  return { header, best: ok.find(r => !full(r.usage)) || null, lines: [...ok, ...bad].map(r => ({ alias: r.alias, name: label(r), ok: r.ok, text: line(r) })) };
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
