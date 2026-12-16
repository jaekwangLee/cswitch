// shim/claude: 셸 함수를 거치지 않는 호출(스크립트·Python 안의 claude)도 고른 계정으로 실행한다
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createAccounts } from '../lib/accounts.mjs';
import { createUsage } from '../lib/usage.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SHIM = join(ROOT, 'shim');
const exe = (p, s) => { writeFileSync(p, s); chmodSync(p, 0o755); };
// 가짜 홈 + 받은 설정 폴더와 인자를 그대로 찍는 가짜 claude
function setup(pointer) {
  const home = mkdtempSync(join(tmpdir(), 'cswitch shim-')), bin = join(home, 'bin');
  for (const d of ['bin', '.config', '.claude', '.claude-work', '.claude-alt']) mkdirSync(join(home, d));
  if (pointer !== undefined) writeFileSync(join(home, '.config', 'claude-account'), pointer);
  exe(join(bin, 'claude'), '#!/bin/bash\nprintf "dir=%s" "${CLAUDE_CONFIG_DIR-unset}"; for a in "$@"; do printf "|%s" "$a"; done\nexit 7\n');
  exe(join(home, 'job.sh'), '#!/bin/bash\nclaude "$@"\n');
  return { home, bin, env: { HOME: home, PATH: `${SHIM}:${bin}:/usr/bin:/bin` } };
}
const job = (s, env = {}, args = []) => spawnSync(join(s.home, 'job.sh'), args, { env: { ...s.env, ...env }, encoding: 'utf8', timeout: 10_000 });

test('shim: 스크립트 안의 claude 가 고른 계정으로 실행되고 인자·종료코드를 그대로 넘긴다', () => {
  const s = setup('work\n'), r = job(s, {}, ['-p', 'a b', '']);
  assert.equal(r.stdout, `dir=${join(s.home, '.claude-work')}|-p|a b|`); assert.equal(r.status, 7);
});

test('shim: 기본 계정·기록 없음·없는 폴더면 설정 폴더를 지정하지 않는다', () => {
  for (const p of ['', undefined, 'gone']) assert.equal(job(setup(p)).stdout, 'dir=unset');
});

test('shim: 직접 지정한 CLAUDE_CONFIG_DIR 와 CSWITCH_OFF 를 존중한다', () => {
  const s = setup('work');
  assert.equal(job(s, { CLAUDE_CONFIG_DIR: '/x/alt' }).stdout, 'dir=/x/alt');
  assert.equal(job(s, { CSWITCH_OFF: '1' }).stdout, 'dir=unset');
});

test('shim: 자기 자신(링크 포함)은 건너뛰고, 진짜 claude 가 없으면 127', () => {
  const s = setup('work'), link = join(s.home, 'link'); symlinkSync(SHIM, link);
  assert.match(job(s, { PATH: `${link}:${SHIM}:${s.bin}:/usr/bin:/bin` }).stdout, /\.claude-work$/);
  assert.equal(job(s, { PATH: `${link}:${SHIM}:/usr/bin:/bin` }).status, 127);
});

test('셸 파일: source 하면 터미널 claude 와 스크립트 안의 claude 가 같은 계정을 쓴다', () => {
  const s = setup('work'), rc = join(ROOT, 'shell', 'claude-account.zsh'), want = `dir=${join(s.home, '.claude-work')}`;
  const zsh = c => spawnSync('zsh', ['-fc', `source '${rc}'; source '${rc}'; ${c}`], { env: { HOME: s.home, PATH: `${s.bin}:/usr/bin:/bin` }, encoding: 'utf8' }).stdout;
  assert.equal(zsh('claude'), want);
  assert.equal(zsh('"$HOME/job.sh"'), want);
  assert.equal(zsh('CLAUDE_CONFIG_DIR=/x/alt claude'), 'dir=/x/alt');
  assert.equal(zsh('CSWITCH_OFF=1 claude'), 'dir=unset');
  assert.equal(zsh('path=("$HOME/bin" $path); claude'), want);   // 다른 claude 가 PATH 앞에 끼어도 터미널은 shim 을 쓴다
  assert.equal(zsh(`print -rn -- \${#\${(M)path:#${SHIM}}}`), '1');   // 두 번 읽어도 PATH 에 한 번만
});

test('셸 파일: 열린 셸에서 shim 을 쓸 수 없게 돼도 claude 는 실행되고, 기본 계정으로 실행됨을 알린다', () => {
  const s = setup('work'), repo = join(s.home, '한글 repo');
  for (const d of ['shell', 'shim']) cpSync(join(ROOT, d), join(repo, d), { recursive: true });
  const r = spawnSync('zsh', ['-fc', 'source "$HOME/한글 repo/shell/claude-account.zsh"; claude; print; chmod -x "$HOME/한글 repo/shim/claude"; claude -p'], { env: { HOME: s.home, PATH: `${s.bin}:/usr/bin:/bin` }, encoding: 'utf8' });
  assert.equal(r.stdout, `dir=${join(s.home, '.claude-work')}\ndir=unset|-p`); assert.equal(r.status, 7); assert.match(r.stderr, /기본 계정/);
});

test('shim: PATH 의 빈 항목은 건너뛴다 (현재 폴더의 claude 를 실행하지 않는다)', () => {
  const s = setup('work'), cwd = join(s.home, 'evil'); mkdirSync(cwd); exe(join(cwd, 'claude'), '#!/bin/bash\nprintf evil\n');
  const r = spawnSync(join(SHIM, 'claude'), [], { cwd, env: { HOME: s.home, PATH: `:${s.bin}:/usr/bin:/bin` }, encoding: 'utf8' });
  assert.equal(r.stdout, `dir=${join(s.home, '.claude-work')}`);
});

test('probe: shim 이 PATH 에 있어도 기본 계정 칸은 기본 폴더를 읽는다', async () => {
  const s = setup('work');
  exe(join(s.bin, 'claude'), '#!/bin/bash\nif [ "$1" = auth ]; then echo "{\\"loggedIn\\":true,\\"email\\":\\"${CLAUDE_CONFIG_DIR:-base}\\"}"; else echo "{\\"result\\":\\"Current session: 1% used\\"}"; fi\n');
  const old = { HOME: process.env.HOME, PATH: process.env.PATH, DIR: process.env.CLAUDE_CONFIG_DIR };
  Object.assign(process.env, s.env); delete process.env.CLAUDE_CONFIG_DIR;
  try {
    const u = createUsage({ claudeBin: 'claude', cwd: join(s.home, 'cache'), accounts: createAccounts({ home: s.home }) });
    assert.equal((await u.probe('기본')).account, 'base');
    assert.equal((await u.probe('alt')).account, join(s.home, '.claude-alt'));
  } finally { process.env.HOME = old.HOME; process.env.PATH = old.PATH; if (old.DIR !== undefined) process.env.CLAUDE_CONFIG_DIR = old.DIR; }
});
