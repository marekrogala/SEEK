// Publish modes (docs/adr/0001): the researcher's own, per-machine choice of how a publish is
// consented to, and the automatic publish after every reported stage, done by the product (a real
// host process here) while the loop command that reported waits.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { fork, spawn, spawnSync } = require('node:child_process');
const esbuild = require('esbuild');
const matter = require('gray-matter');

function load(file) {
  const built = esbuild.buildSync({ entryPoints: [path.resolve(__dirname, file)], bundle: true, write: false, platform: 'node', format: 'cjs', mainFields: ['module', 'main'] });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

const ROOT = path.resolve(__dirname, '..');
const { researchDigest, statementDigest } = load('../kernel/src/protocol/digests.ts');
const { publishMode, validateSyncPatch } = load('../capabilities/sync/src/settings.ts');
const { candidate, roundRecord } = require('./search-fixtures.cjs');
const cli = path.join(ROOT, 'apps/vscode/out/research-loop.cjs');
const HOST = path.join(ROOT, 'apps/antigravity/out/host.cjs');
const built = fs.existsSync(cli) && fs.existsSync(HOST);
const SETTING = 'researchAssistant.sync.publish';

const config = { version: 1, layout: 'overleaf-shared', latex: { projectRoot: '.', main: 'main.tex', bibliography: 'references.bib', macros: [], notations: null, sections: 'sections' }, research: { root: 'research', project: 'research/project.md', paperIndex: 'research/papers.md', assets: 'research/assets', definitions: 'research/definitions', ideas: 'research/ideas', plans: 'research/plans', papers: 'research/papers', localSourcePdfs: 'research-local/raw_papers' } };
const project = '# Project\n\n## Main Problem\n\nProve A.\n\n## Current Goals\n\nFind a proof.\n\n## Required Results\n\n- main_theorem: the central claim\n';
const theorem = (statement = 'For every weak solution u, u = u.') => matter.stringify(`\n## Statement\n\n${statement}\n`, { type: 'theorem', title: 'Main theorem', status: 'draft', source: { kind: 'self_proved' }, depends_on: [], uses_definitions: ['weak_solution'], tags: [] });
const definition = matter.stringify('\nA weak solution is a distribution satisfying the equation.\n', { type: 'definition', title: 'Weak solution', status: 'approved', depends_on: [], tags: [] });
const idea = matter.stringify('\nTry a compactness argument.\n', { type: 'idea', title: 'Compactness', status: 'draft', origin: 'researcher', related_assets: [] });
const SEARCH_FILES = { 'research/candidates/cand_main_theorem_r1_s1_constants.md': candidate(), 'research/checks/search_main_theorem_r1_constants.md': roundRecord('main_theorem', 'Constant solutions satisfy the equation trivially.') };
const approval = (kind, target, raw) => JSON.stringify({ kind, target, digest: researchDigest(raw, kind), approvedAt: '2026-09-01T00:00:00Z', source: 'test', ...(kind === 'project' ? {} : { statement: statementDigest(raw) }) }, null, 2) + '\n';

function git(dir, ...args) {
  const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

/** Two researchers' clones of one shared repository. */
function team() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'research-publish-')));
  const origin = path.join(base, 'origin.git');
  git(base, 'init', '-q', '--bare', '-b', 'main', origin);
  const clone = (name) => {
    const dir = path.join(base, name);
    git(base, 'clone', '-q', origin, dir);
    git(dir, 'config', 'user.email', `${name}@example.edu`);
    git(dir, 'config', 'user.name', name);
    git(dir, 'config', 'commit.gpgsign', 'false');
    git(dir, 'checkout', '-q', '-B', 'main');
    const write = (relative, content) => { fs.mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true }); fs.writeFileSync(path.join(dir, relative), content); };
    const read = (relative) => fs.readFileSync(path.join(dir, relative), 'utf8');
    const commit = (message) => { git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', message); };
    write('.research-assistant-loop/settings.json', JSON.stringify({ version: 1, routeWidth: 0, autonomy: { enabled: false } }));
    return { dir, write, read, commit, git: (...args) => git(dir, ...args), state: () => JSON.parse(read('.research-assistant-loop/state.json')) };
  };
  const alice = clone('alice');
  alice.write('.research-assistant.json', JSON.stringify(config, null, 2));
  // What a set-up project keeps out of Git: the loop's state and each agent's generated files.
  alice.write('.gitignore', '/.research-assistant-loop/\n/research-local/\n/.vscode/\n/.agents/\n/.claude/\n/.codex/\n/.mcp.json\n/AGENTS.md\n/CLAUDE.md\n');
  alice.write('research/project.md', project);
  alice.write('research/papers.md', '# Papers\n');
  alice.write('references.bib', '% refs\n');
  alice.write('research/definitions/weak_solution.md', definition);
  alice.write('research/assets/main_theorem.md', theorem());
  alice.write('research/approvals/project.json', approval('project', 'project', project));
  alice.write('research/approvals/definitions/weak_solution.json', approval('definition', 'weak_solution', definition));
  alice.commit('initial research');
  alice.git('push', '-q', '-u', 'origin', 'main');
  const bob = clone('bob');
  return { base, origin, alice, bob, cleanup: () => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }) };
}

function runCli(dir, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd: dir });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The product for one project: the plugin's host process, with its own machine settings folder. */
async function startHost(t, dir, data) {
  const bridgeFile = path.join(dir, '.research-assistant-loop/bridge.json');
  const child = fork(HOST, [], { env: { ...process.env, SEEK_PROJECT_ROOT: dir, SEEK_EXTENSION_ROOT: path.join(ROOT, 'apps/vscode'), SEEK_HOST_DATA: data, SEEK_SIDECAR_TOKEN: '' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  // The host's own log, for a failing assertion to show.
  const log = () => { try { return fs.readdirSync(path.join(data, 'logs')).map((file) => fs.readFileSync(path.join(data, 'logs', file), 'utf8')).join(''); } catch { return ''; } };
  child.on('message', () => undefined);
  t.after(() => { if (child.connected) child.disconnect(); child.kill('SIGKILL'); });
  const started = Date.now();
  for (;;) {
    try { if (JSON.parse(fs.readFileSync(bridgeFile, 'utf8')).pid === child.pid) break; } catch { /* not yet */ }
    if (Date.now() - started > 30_000) throw new Error(`the host did not open its bridge:\n${log()}`);
    await wait(50);
  }
  // Setting a project up rewrites its .gitignore: the researcher commits that once.
  for (let quiet = 0, last = ''; quiet < 10; await wait(100)) {
    const now = /\[agents\] Wrote/.test(log()) ? fs.readFileSync(path.join(dir, '.gitignore'), 'utf8') : '';
    quiet = now && now === last ? quiet + 1 : 0;
    last = now;
    if (Date.now() - started > 30_000) throw new Error(`the host did not finish setting the project up:\n${log()}`);
  }
  if (git(dir, 'status', '--porcelain', '--', '.gitignore')) { git(dir, 'add', '.gitignore'); git(dir, 'commit', '-q', '-m', 'project setup'); }
  const tool = async (name, args = {}) => {
    const bridge = JSON.parse(fs.readFileSync(bridgeFile, 'utf8'));
    const response = await fetch(`http://127.0.0.1:${bridge.port}/tool`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${bridge.token}` }, body: JSON.stringify({ name, arguments: args }) });
    return response.json();
  };
  return { tool, log };
}

const machineSettings = (data, mode) => { fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify(mode ? { [SETTING]: mode } : {})); };
const commits = (t) => Number(git(t.origin, 'rev-list', '--count', 'main'));
const shipped = (t) => git(t.origin, 'show', '--name-only', '--format=', 'main').split('\n');

test('a publish mode is one of ask, onSync, auto; anything else asks', () => {
  assert.deepEqual(['ask', 'onSync', 'auto'].map(publishMode), ['ask', 'onSync', 'auto']);
  assert.deepEqual([undefined, '', 'AUTO', 'always', true, 1].map(publishMode), Array(6).fill('ask'));
  assert.deepEqual(validateSyncPatch({ publish: 'auto' }), {});
  assert.match(validateSyncPatch({ publish: 'always' })['sync.publish'], /ask, onSync, auto/);
});

test('VS Code takes the publish mode from the user\'s settings only', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/vscode/package.json'), 'utf8'));
  const declared = Object.assign({}, ...[manifest.contributes.configuration].flat().map((section) => section.properties))[SETTING];
  assert.equal(declared.scope, 'application', 'a workspace cannot set an application-scoped setting');
  assert.equal(declared.default, 'ask');
  assert.deepEqual(declared.enum, ['ask', 'onSync', 'auto']);
});

test('after a report the loop command asks the product to publish, with the state lock released, and tells the agent the outcome', { skip: !built && 'run pnpm run build first' }, async () => {
  const t = team();
  try {
    const { bob } = t;
    const answer = { status: 'published', message: 'Published 1234abcd to origin main.' };
    const calls = [];
    const server = http.createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => { body += chunk; });
      request.on('end', () => {
        // The product takes the state lock to publish: this command must not be holding it.
        const status = spawnSync(process.execPath, [cli, 'sync', 'status', '--no-fetch'], { cwd: bob.dir, encoding: 'utf8', timeout: 20_000 });
        calls.push({ name: JSON.parse(body).name, lockFree: status.status === 0 });
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(answer));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      assert.equal((await runCli(bob.dir, ['start', '--provider', 'claude'])).status, 0);
      bob.write('.research-assistant-loop/bridge.json', JSON.stringify({ port: server.address().port, token: 'test-token', pid: process.pid }));
      for (const [file, content] of Object.entries(SEARCH_FILES)) bob.write(file, content);
      const report = await runCli(bob.dir, ['report', 'searched', '--summary', 'No counterexample', '--json']);
      assert.equal(report.status, 0, report.stderr);
      assert.deepEqual(calls, [{ name: 'publish_after_report', lockFree: true }]);
      assert.equal(JSON.parse(report.stdout).stage, 'plan', 'the report\'s own output is unchanged');
      assert.match(report.stderr, /Shared with collaborators automatically: Published 1234abcd to origin main\./);

      // A refused report leaves nothing to publish.
      const refused = await runCli(bob.dir, ['report', 'searched', '--summary', 'Again']);
      assert.notEqual(refused.status, 0);
      assert.equal(calls.length, 1);

      // Only a report publishes.
      assert.equal((await runCli(bob.dir, ['next'])).status, 0);
      assert.equal(calls.length, 1);
    } finally { await new Promise((done) => server.close(done)); }
  } finally { t.cleanup(); }
});

test('publish mode auto: the product publishes each reported stage, bringing in collaborators\' work, without a handoff; the project cannot switch it on', { skip: !built && 'run pnpm run build first', timeout: 120_000 }, async (t) => {
  const repo = team();
  const { alice, bob } = repo;
  const data = path.join(repo.base, 'bob-machine');
  machineSettings(data, undefined);
  // The project's own settings ask for automatic publish: that is not the researcher's consent.
  bob.write('.vscode/settings.json', JSON.stringify({ [SETTING]: 'auto' }));
  const host = await startHost(t, bob.dir, data);
  t.after(repo.cleanup);

  assert.equal((await runCli(bob.dir, ['start', '--provider', 'claude'])).status, 0);
  assert.equal(bob.state().stage, 'search');
  assert.deepEqual(await host.tool('publish_after_report'), { status: 'off' });
  assert.equal(commits(repo), 1);

  // A collaborator shares an idea meanwhile.
  alice.write('research/ideas/idea_alice.md', idea);
  alice.commit('alice idea');
  alice.git('push', '-q');

  machineSettings(data, 'auto');
  for (const [file, content] of Object.entries(SEARCH_FILES)) bob.write(file, content);
  const report = await runCli(bob.dir, ['report', 'searched', '--summary', 'No counterexample']);
  assert.equal(report.status, 0, report.stderr + host.log());
  assert.match(report.stderr, /Shared with collaborators automatically: Published [0-9a-f]{8} to origin main\./, host.log());

  assert.equal(commits(repo), 4, 'the initial research, the collaborator\'s idea, the project setup, and this stage');
  for (const file of Object.keys(SEARCH_FILES)) assert.ok(shipped(repo).includes(file), file);
  assert.ok(fs.existsSync(path.join(bob.dir, 'research/ideas/idea_alice.md')), 'the collaborator\'s work came in before the push');
  assert.equal(fs.existsSync(path.join(bob.dir, 'research/handoffs')), false, 'an automatic publish hands nothing over');
  assert.doesNotMatch(git(repo.origin, 'log', '-1', '--format=%B', 'main'), /Research-Handoff/);
  assert.equal(git(bob.dir, 'status', '--porcelain', '--', 'research'), '');
  assert.deepEqual([bob.state().status, bob.state().stage], ['running', 'plan'], 'the loop goes on from the shared state');

  // Nothing new to share: nothing happens.
  assert.deepEqual(await host.tool('publish_after_report'), { status: 'nothing' });

  // Edits of a stage not yet reported are never published; the next report tries again.
  bob.write('research/assets/main_theorem.md', theorem('For every weak solution u with finite energy, u = u.'));
  const skipped = await host.tool('publish_after_report');
  assert.equal(skipped.status, 'skipped');
  assert.match(skipped.message, /middle of a research step/);
  assert.equal(commits(repo), 4);
});

test('publish mode auto: a conflict with a collaborator pauses the loop and pushes nothing', { skip: !built && 'run pnpm run build first', timeout: 120_000 }, async (t) => {
  const repo = team();
  const { alice, bob } = repo;
  const data = path.join(repo.base, 'bob-machine');
  machineSettings(data, 'auto');
  const host = await startHost(t, bob.dir, data);
  t.after(repo.cleanup);

  assert.equal((await runCli(bob.dir, ['start', '--provider', 'claude'])).status, 0);
  alice.write('research/checks/search_main_theorem_r1_constants.md', roundRecord('main_theorem', 'A different account of the same round.'));
  alice.commit('alice round');
  alice.git('push', '-q');

  for (const [file, content] of Object.entries(SEARCH_FILES)) bob.write(file, content);
  const report = await runCli(bob.dir, ['report', 'searched', '--summary', 'No counterexample']);
  assert.equal(report.status, 0, report.stderr + host.log());
  assert.match(report.stderr, /Automatic publish stopped: .*The loop is paused for the researcher/s, host.log());
  assert.equal(commits(repo), 2, 'nothing was pushed');
  assert.equal(bob.state().status, 'paused');
  assert.equal(JSON.parse(bob.read('.research-assistant-loop/sync.json')).phase, 'conflict');
});
