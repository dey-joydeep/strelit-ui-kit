const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { parse } = require('yaml');
const {
  artifactPath,
  checkManifests,
  readArtifact,
  releaseFiles,
  releaseNotes,
  requireApprovedNpm,
  requireJsrVersion,
  requireUnpublished,
} = require('../../scripts/release-candidate.js');

void test('requires the same stable version in all three manifests', () => {
  const npm = { name: 'strelit-ui-kit', version: '2.1.0' };
  const lock = { version: '2.1.0', packages: { '': npm } };
  const jsr = { name: '@strelit/core', version: '2.1.0' };
  checkManifests('2.1.0', npm, lock, jsr);
  for (const invalid of ['2.1.0-beta.1', '02.1.0', 'v2.1.0', '../2.1.0']) {
    assert.throws(() => releaseFiles(invalid), /stable/);
  }
  assert.throws(
    () => checkManifests('2.1.0', npm, { ...lock, packages: {} }, jsr),
    /root package/,
  );
  assert.throws(
    () => checkManifests('2.1.0', npm, lock, { ...jsr, version: '2.0.0' }),
    /jsr.json/,
  );
});

void test('extracts only the exact version heading and requires unique nonempty notes', () => {
  const changelog =
    '# Changelog\r\n\r\n## 2.1.0\r\n\r\n### Added\r\n\r\n- Change\r\n\r\n## 2.0.0\r\n- Earlier';
  assert.equal(releaseNotes(changelog, '2.1.0'), '### Added\r\n\r\n- Change\n');
  assert.equal(releaseNotes(changelog, '2.0.0'), '- Earlier\n');
  assert.throws(
    () => releaseNotes(changelog, '2.0.1'),
    /one changelog section/,
  );
  assert.throws(
    () => releaseNotes(changelog + '\n## 2.1.0\nAnother', '2.1.0'),
    /one changelog section/,
  );
  assert.throws(
    () => releaseNotes('## 2.1.0\n\n## 2.0.0\n- Earlier', '2.1.0'),
    /must have content/,
  );
});

void test('approval requires exact public npm bytes and distinguishes missing and failed requests', async () => {
  const version = '2.1.0';
  const local = Buffer.from('frozen candidate');
  const approve = (bytes, status = 200) =>
    requireApprovedNpm(version, local, async (url, options) => {
      if (url === 'https://registry.npmjs.org/strelit-ui-kit/2.1.0') {
        return new Response(null, { status });
      }
      assert.equal(
        url,
        'https://registry.npmjs.org/strelit-ui-kit/-/strelit-ui-kit-2.1.0.tgz',
      );
      assert.equal(options.redirect, 'error');
      return new Response(bytes, { status });
    });
  await approve(local);
  await assert.rejects(approve('different package'), /differs/);
  await assert.rejects(approve(null, 404), /Approve the staged package/);
  await assert.rejects(approve(null, 503), /HTTP 503/);
});

void test('release preflight rejects occupied versions and JSR final check rejects yanked versions', async () => {
  const response =
    (status, body = null) =>
    async () =>
      new Response(body, { status });
  await requireUnpublished('2.1.0', response(404));
  await assert.rejects(
    requireUnpublished('2.1.0', response(200)),
    /npm version already exists/,
  );
  await assert.rejects(
    requireUnpublished(
      '2.1.0',
      async (url) =>
        new Response(null, {
          status: url.startsWith('https://jsr.io/') ? 200 : 404,
        }),
    ),
    /JSR version already exists/,
  );
  await assert.rejects(
    requireJsrVersion('2.1.0', true, response(404)),
    /not visible/,
  );
  const metadata = {
    scope: 'strelit',
    package: 'core',
    version: '2.1.0',
    yanked: false,
  };
  await requireJsrVersion(
    '2.1.0',
    true,
    response(200, JSON.stringify(metadata)),
  );
  await assert.rejects(
    requireJsrVersion(
      '2.1.0',
      true,
      response(200, JSON.stringify({ ...metadata, yanked: true })),
    ),
  );
});

void test('sealed release files are bound to the commit, notes and both assets', (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-release-test-'));
  t.after(() => fs.rmSync(temp, { force: true, recursive: true }));
  const root = path.resolve(__dirname, '../..');
  const version = require('../../package.json').version;
  const { tarball, zip } = releaseFiles(version);
  const commit = 'a'.repeat(40);
  const run = (command, sha = commit) =>
    execFileSync(
      process.execPath,
      [path.join(root, 'scripts/release-candidate.js'), command, version, sha],
      { cwd: temp, stdio: 'pipe' },
    );
  fs.writeFileSync(path.join(temp, tarball), 'npm bytes');
  fs.writeFileSync(path.join(temp, zip), 'zip bytes');
  run('seal');
  run('verify');
  assert.throws(() => run('verify', 'b'.repeat(40)), /Artifact commit differs/);
  for (const [file, message] of [
    [zip, /Release checksums differ/],
    ['release-notes.md', /Release notes digest differs/],
  ]) {
    const filename = path.join(temp, file);
    const content = fs.readFileSync(filename);
    fs.appendFileSync(filename, 'unexpected bytes');
    assert.throws(() => run('verify'), message);
    fs.writeFileSync(filename, content);
  }
});

void test('rejects a directory argument before writing release files', (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-release-output-'));
  t.after(() => fs.rmSync(output, { force: true, recursive: true }));
  const root = path.resolve(__dirname, '../..');
  const version = require('../../package.json').version;
  const { tarball, zip } = releaseFiles(version);
  fs.writeFileSync(path.join(output, tarball), 'npm bytes');
  fs.writeFileSync(path.join(output, zip), 'zip bytes');
  assert.throws(
    () =>
      execFileSync(
        process.execPath,
        [
          path.join(root, 'scripts/release-candidate.js'),
          'seal',
          version,
          'a'.repeat(40),
          output,
        ],
        { cwd: root, stdio: 'pipe' },
      ),
    /Run the command from the artifact directory/,
  );
  assert.deepEqual(fs.readdirSync(output).sort(), [tarball, zip].sort());
});

void test('only explicit stage dispatch on main can reach write jobs', () => {
  const workflow = parse(
    fs.readFileSync(
      path.join(__dirname, '../../.github/workflows/release.yml'),
      'utf8',
    ),
  );
  assert.deepEqual(Object.keys(workflow.on).sort(), [
    'pull_request',
    'workflow_dispatch',
  ]);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow.on.workflow_dispatch.inputs.mode.default, 'verify');
  const chain = [
    ['stage-npm', 'prepare'],
    ['publish-jsr', 'stage-npm'],
    ['publish-github', 'publish-jsr'],
  ];
  for (const [name, prerequisite] of chain) {
    const job = workflow.jobs[name];
    assert.equal(job.needs, prerequisite);
    assert.equal(
      job.if,
      "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.mode == 'stage'",
    );
  }
  const stage = workflow.jobs['stage-npm'].steps.at(-1).run;
  assert.match(stage, /npm stage publish/);
  assert.doesNotMatch(stage, /npm stage publish[^\n]*--tag/);
  const jsr = workflow.jobs['publish-jsr'].steps.at(-1).run;
  assert.match(
    jsr,
    /grep -Fx "Successfully published @strelit\/core@\$VERSION"/,
  );
  assert.match(
    workflow.jobs['publish-github'].steps.at(-1).run,
    /make_latest=legacy/,
  );
  for (const name of ['publish-jsr', 'publish-github']) {
    const commands = workflow.jobs[name].steps
      .map((step) => step.run)
      .join('\n');
    assert.ok(commands.indexOf('npm-approved') >= 0);
    const write = name === 'publish-jsr' ? 'jsr publish' : 'git/refs';
    assert.ok(commands.indexOf('npm-approved') < commands.indexOf(write));
  }
});

void test('resumes only a sealed stage whose downstream job stopped at npm approval', async () => {
  const { resumeApproved } = require('../../scripts/resume-kit-release');
  const base = {
    databaseId: 1,
    displayTitle: 'Kit release / stage / 2.2.0',
    status: 'completed',
    conclusion: 'failure',
    headSha: 'a'.repeat(40),
  };
  const staged = { name: 'stage-npm', conclusion: 'success' };
  const jsr = {
    name: 'publish-jsr',
    conclusion: 'failure',
    steps: [
      {
        name: 'Require the exact public npm tarball',
        conclusion: 'failure',
      },
    ],
  };
  let publicNpm = false;
  const approvals = [];
  const reruns = [];
  const jobsByRun = new Map([
    [1, [staged, jsr]],
    [2, [{ ...staged, conclusion: 'failure' }, jsr]],
    [
      3,
      [
        staged,
        {
          ...jsr,
          steps: [
            {
              name: 'Publish the checked-out source to JSR',
              conclusion: 'failure',
            },
          ],
        },
      ],
    ],
  ]);
  const dependencies = {
    getJobs: (id) => jobsByRun.get(id),
    approved: async (run, version) => {
      approvals.push([run.databaseId, version]);
      return publicNpm;
    },
    rerun: (id) => reruns.push(id),
  };
  const runs = [
    { ...base, databaseId: 2 },
    { ...base, databaseId: 3 },
    { ...base, databaseId: 4, displayTitle: 'Kit release / verify / 2.2.0' },
    { ...base, databaseId: 5, status: 'in_progress' },
    base,
  ];
  assert.equal(await resumeApproved(runs, dependencies), undefined);
  assert.deepEqual(approvals, [[1, '2.2.0']]);
  assert.deepEqual(reruns, []);
  publicNpm = true;
  assert.equal(await resumeApproved(runs, dependencies), 1);
  assert.deepEqual(reruns, [1]);

  await assert.rejects(
    resumeApproved([base], {
      ...dependencies,
      approved: async () => {
        throw new Error('Public tarball mismatch');
      },
    }),
    /tarball mismatch/,
  );
  assert.deepEqual(reruns, [1]);
});

void test('contains release artifact paths in the artifact directory', () => {
  const root = path.resolve(os.tmpdir(), 'strelit-artifacts');
  for (const valid of ['strelit-ui-kit-2.1.0.tgz', '..foo.tgz']) {
    assert.equal(artifactPath(valid, root), path.join(root, valid));
  }
  for (const invalid of [
    '../outside.tgz',
    '..',
    '.',
    '',
    'nested/file.tgz',
    'nested\\file.tgz',
    'nested\\\\file.tgz',
    'bad\0.tgz',
    'C:file.tgz',
    path.resolve(root, 'file.tgz'),
  ]) {
    assert.throws(() => artifactPath(invalid, root), /artifact/i);
  }
});

void test('reads release artifacts only via an exact directory entry match', (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-artifact-read-'));
  t.after(() => fs.rmSync(parent, { force: true, recursive: true }));
  const root = path.join(parent, 'artifacts');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(parent, 'outside.tgz'), 'outside bytes');
  fs.writeFileSync(
    path.join(root, 'strelit-ui-kit-2.1.0.tgz'),
    'artifact bytes',
  );

  assert.equal(
    readArtifact('strelit-ui-kit-2.1.0.tgz', root).toString('utf8'),
    'artifact bytes',
  );
  assert.throws(
    () => readArtifact('missing.tgz', root),
    /not found in artifact directory/i,
  );
  assert.throws(() => readArtifact('../outside.tgz', root), /plain file name/i);
});
