// 계정 1개 = Claude Code 설정 폴더 1개(~/.claude-<별칭>). 기본 계정은 ~/.claude. 토큰·인증 파일은 읽지 않는다.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

export const DEFAULT_ALIAS = '기본';   // ~/.claude (CLAUDE_CONFIG_DIR 없음)

export function discoverAccounts(home = homedir()) {
  let names = [];
  try { names = readdirSync(home); } catch { }
  const extra = names.filter(n => /^\.claude-[A-Za-z0-9_-]+$/.test(n) && statSync(join(home, n)).isDirectory()).sort()
    .map(n => ({ alias: n.slice('.claude-'.length), dir: join(home, n) }));
  return [{ alias: DEFAULT_ALIAS, dir: null }, ...extra];
}

// exclude: 전환 대상에서 뺄 계정 이름 (폴더 별칭 기준, 대소문자 무시)
export const createAccounts = ({ home = homedir(), exclude = [] } = {}) => {
  const ex = new Set(exclude.map(x => String(x).toLowerCase()));
  return { list: () => discoverAccounts(home).filter(a => !ex.has(a.alias.toLowerCase())) };
};
