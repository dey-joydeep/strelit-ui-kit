const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const approvalStep = 'Require the exact public npm tarball';
const stageTitle =
  /^Kit release \/ stage \/ ((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/u;
const stableSha = /^[a-f0-9]{40}$/u;

function findPendingVersion(run, jobs) {
  const version = stageTitle.exec(run.displayTitle)?.[1];
  if (!version || run.status !== 'completed' || run.conclusion !== 'failure')
    return;
  if (!stableSha.test(run.headSha) || !Number.isSafeInteger(run.databaseId))
    return;
  const staged = jobs.some(
    (job) => job.name === 'stage-npm' && job.conclusion === 'success',
  );
  const awaitingApproval = jobs.some(
    (job) =>
      job.name === 'publish-jsr' &&
      job.conclusion === 'failure' &&
      job.steps.some(
        (step) => step.name === approvalStep && step.conclusion === 'failure',
      ),
  );
  return staged && awaitingApproval ? version : undefined;
}

async function resumeApproved(runs, { getJobs, approved, rerun }) {
  for (const run of runs) {
    if (
      run.status !== 'completed' ||
      run.conclusion !== 'failure' ||
      !stageTitle.test(run.displayTitle)
    )
      continue;
    const version = findPendingVersion(run, getJobs(run.databaseId));
    if (version && (await approved(run, version))) {
      rerun(run.databaseId);
      return run.databaseId;
    }
  }
}

function gh(args, options) {
  return execFileSync('gh', args, { encoding: 'utf8', ...options });
}

async function approved(run, version) {
  const response = await fetch(
    'https://registry.npmjs.org/strelit-ui-kit/' + version,
    { signal: AbortSignal.timeout(15000), cache: 'no-store' },
  );
  if (response.status === 404) return false;
  if (!response.ok)
    throw new Error('npm registry returned HTTP ' + response.status);
  const dir = mkdtempSync(path.join(tmpdir(), 'strelit-resume-release-'));
  try {
    gh([
      'run',
      'download',
      String(run.databaseId),
      '--name',
      'kit-release',
      '--dir',
      dir,
    ]);
    execFileSync(
      process.execPath,
      [
        path.join(__dirname, 'release-candidate.js'),
        'npm-approved',
        version,
        run.headSha,
      ],
      { cwd: dir, stdio: 'inherit' },
    );
    return true;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const runs = JSON.parse(
    gh([
      'run',
      'list',
      '--workflow',
      'release.yml',
      '--branch',
      'main',
      '--event',
      'workflow_dispatch',
      '--limit',
      '30',
      '--json',
      'databaseId,displayTitle,status,conclusion,headSha',
    ]),
  );
  const resumed = await resumeApproved(runs, {
    getJobs: (id) =>
      JSON.parse(gh(['run', 'view', String(id), '--json', 'jobs'])).jobs,
    approved,
    rerun: (id) => gh(['run', 'rerun', String(id), '--failed']),
  });
  console.log(
    resumed
      ? 'Resumed approved release run ' + resumed
      : 'No approved release is waiting.',
  );
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { resumeApproved };
