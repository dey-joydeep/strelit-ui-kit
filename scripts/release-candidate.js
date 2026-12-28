const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const npmManifest = require('../package.json');

const packageName = 'strelit-ui-kit';
const jsrName = '@strelit/core';
const npmRegistry = 'https://registry.npmjs.org';
const jsrRegistry = 'https://jsr.io';

function releaseFiles(version) {
  assert.match(
    version,
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
    'Use a stable X.Y.Z version.',
  );
  return {
    tarball: packageName + '-' + version + '.tgz',
    zip: packageName + '-' + version + '-dist.zip',
  };
}

function releaseNotes(changelog, version) {
  const sections = changelog.matchAll(
    /^## (.+)\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/gm,
  );
  const matching = Array.from(sections).filter(
    (section) => section[1] === version,
  );
  assert.equal(
    matching.length,
    1,
    'Expected one changelog section for ' + version,
  );
  const notes = matching[0][2].trim();
  assert.ok(notes, 'Release notes must have content.');
  return notes + '\n';
}

function artifactPath(name, root = process.cwd()) {
  assert.ok(
    typeof name === 'string' &&
      name !== '' &&
      name !== '.' &&
      name !== '..' &&
      !name.includes('\0') &&
      !/[\\/]/.test(name) &&
      path.posix.basename(name) === name &&
      path.win32.basename(name) === name,
    'Release artifact name must be a plain file name: ' + name,
  );
  const base = path.resolve(root);
  const resolved = path.resolve(base, name);
  const prefix = base.endsWith(path.sep) ? base : base + path.sep;
  assert.ok(
    resolved.startsWith(prefix),
    'Release artifact escapes the artifact directory: ' + name,
  );
  return resolved;
}

function readArtifact(name, root = process.cwd()) {
  artifactPath(name, root);
  const base = path.resolve(root);
  const entry = readdirSync(base).find((item) => item === name);
  if (entry === undefined) {
    throw new Error(
      'Release artifact not found in artifact directory: ' + name,
    );
  }
  const filePath = path.resolve(base, entry);
  const prefix = base.endsWith(path.sep) ? base : base + path.sep;
  if (!filePath.startsWith(prefix)) {
    throw new Error('Release artifact escapes the artifact directory: ' + name);
  }
  return readFileSync(filePath);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function checksums(files) {
  return [files.tarball, files.zip]
    .map((file) => sha256(readArtifact(file)) + '  ' + file + '\n')
    .join('');
}

function checkManifests(version, npm, lock, jsr) {
  releaseFiles(version);
  assert.equal(npm.name, packageName, 'Unexpected npm package name.');
  assert.equal(jsr.name, jsrName, 'Unexpected JSR package name.');
  for (const [name, actual] of [
    ['package.json', npm.version],
    ['package-lock.json', lock.version],
    ['package-lock.json root package', lock.packages?.['']?.version],
    ['jsr.json', jsr.version],
  ]) {
    assert.equal(
      actual,
      version,
      name + ' version does not match the release.',
    );
  }
}

async function get(url, request) {
  const response = await request(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) {
    return undefined;
  }
  assert.ok(
    response.ok,
    'Registry returned HTTP ' + response.status + ' for ' + url,
  );
  return response;
}

function npmTarballUrl(version) {
  return (
    npmRegistry + '/' + packageName + '/-/' + releaseFiles(version).tarball
  );
}

function jsrVersionUrl(version) {
  releaseFiles(version);
  return jsrRegistry + '/api/scopes/strelit/packages/core/versions/' + version;
}

async function requireUnpublished(version, request = fetch) {
  releaseFiles(version);
  const npm = await get(
    npmRegistry + '/' + packageName + '/' + version,
    request,
  );
  assert.equal(npm, undefined, 'npm version already exists.');
  await requireJsrVersion(version, false, request);
}

async function requireJsrVersion(version, expected, request = fetch) {
  const response = await get(jsrVersionUrl(version), request);
  if (!expected) {
    assert.equal(
      response,
      undefined,
      'JSR version already exists. Verify its provenance before continuing.',
    );
    return;
  }
  assert.ok(response, 'JSR version is not visible.');
  const metadata = await response.json();
  assert.equal(metadata.scope, 'strelit');
  assert.equal(metadata.package, 'core');
  assert.equal(metadata.version, version);
  assert.equal(metadata.yanked, false);
}

async function requireApprovedNpm(version, localTarball, request = fetch) {
  const tarballUrl = npmTarballUrl(version);
  const metadata = await get(
    npmRegistry + '/' + packageName + '/' + version,
    request,
  );
  const published = metadata && (await get(tarballUrl, request));
  assert.ok(
    published,
    'npm is not public yet. Approve the staged package on npm, then rerun failed jobs.',
  );
  const remoteDigest = sha256(Buffer.from(await published.arrayBuffer()));
  assert.equal(
    remoteDigest,
    sha256(localTarball),
    'Public npm tarball differs from the tested candidate.',
  );
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

async function main() {
  assert.equal(
    process.argv.length,
    5,
    'Run the command from the artifact directory with a version and commit.',
  );
  const [command, version, commit] = process.argv.slice(2);
  if (command !== 'verify' && command !== 'npm-approved') {
    assert.equal(
      version,
      npmManifest.version,
      'Version differs from the checked-out package.',
    );
  }
  const files = releaseFiles(version);
  assert.match(commit, /^[a-f0-9]{40}$/, 'Supply a full Git commit SHA.');
  const manifestPath = 'candidate.json';
  const checksumPath = 'SHA256SUMS.txt';
  const notesPath = 'release-notes.md';
  switch (command) {
    case 'seal': {
      checkManifests(
        version,
        npmManifest,
        readJson(path.join(__dirname, '../package-lock.json')),
        readJson(path.join(__dirname, '../jsr.json')),
      );
      const notes = releaseNotes(
        readFileSync(path.join(__dirname, '../CHANGELOG.md'), 'utf8'),
        version,
      );
      writeFileSync(notesPath, notes);
      writeFileSync(checksumPath, checksums(files));
      writeFileSync(
        manifestPath,
        JSON.stringify({ version, commit, notesSha256: sha256(notes) }) + '\n',
      );
      break;
    }
    case 'verify':
    case 'npm-approved': {
      const manifest = readJson(manifestPath);
      assert.equal(
        manifest.version,
        version,
        'Artifact version differs from the run.',
      );
      assert.equal(
        manifest.commit,
        commit,
        'Artifact commit differs from the run.',
      );
      assert.equal(
        readFileSync(checksumPath, 'utf8'),
        checksums(files),
        'Release checksums differ.',
      );
      assert.equal(
        sha256(readFileSync(notesPath)),
        manifest.notesSha256,
        'Release notes digest differs.',
      );
      if (command === 'npm-approved') {
        await requireApprovedNpm(version, readArtifact(files.tarball));
      }
      break;
    }
    case 'unpublished':
      await requireUnpublished(version);
      break;
    case 'jsr-new':
      await requireJsrVersion(version, false);
      break;
    case 'jsr-public':
      await requireJsrVersion(version, true);
      break;
    default:
      throw new Error('Unknown release-candidate command: ' + command);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  artifactPath,
  checkManifests,
  readArtifact,
  releaseFiles,
  releaseNotes,
  requireApprovedNpm,
  requireJsrVersion,
  requireUnpublished,
};
