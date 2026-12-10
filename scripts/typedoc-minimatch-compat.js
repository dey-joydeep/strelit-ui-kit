'use strict';

const DEFAULT_GLOB_STAR_RECURSION_MAX = 200;

function isDriveSegment(part) {
  return typeof part === 'string' && /^[a-z]:$/i.test(part);
}

function isLongUncMarker(part) {
  return typeof part === 'string' && /^unc$/i.test(part);
}

function uncHostIndex(parts, globstar) {
  if (parts[0] !== '' || parts[1] !== '') {
    return -1;
  }
  let hostIndex = -1;
  if (parts[2] !== '?') {
    hostIndex = 2;
  } else if (isLongUncMarker(parts[3])) {
    hostIndex = 4;
  }
  const host = parts[hostIndex];
  const share = parts[hostIndex + 1];
  if (
    hostIndex !== -1 &&
    host !== undefined &&
    host !== '' &&
    host !== globstar &&
    share !== undefined &&
    share !== '' &&
    share !== globstar
  ) {
    return hostIndex;
  }
  return -1;
}

function rootSegmentIndex(parts, isWindows, globstar) {
  if (!isWindows) {
    return -1;
  }
  if (isDriveSegment(parts[0])) {
    return 0;
  }
  if (
    parts[0] === '' &&
    parts[1] === '' &&
    parts[2] === '?' &&
    isDriveSegment(parts[3])
  ) {
    return 3;
  }
  const hostIndex = uncHostIndex(parts, globstar);
  return hostIndex === -1 ? -1 : hostIndex + 1;
}

function optimizeLevelTwoParts(
  fileParts,
  isWindows,
  preserveMultipleSlashes,
  globstar,
) {
  const parts = [...fileParts];
  let changed = false;
  do {
    changed = false;
    if (!preserveMultipleSlashes) {
      for (let index = 1; index < parts.length - 1; index++) {
        const current = parts[index];
        if (index === 1 && current === '' && parts[0] === '') {
          continue;
        }
        if (current === '.' || current === '') {
          changed = true;
          parts.splice(index, 1);
          index--;
        }
      }
      if (
        parts[0] === '.' &&
        parts.length === 2 &&
        (parts[1] === '.' || parts[1] === '')
      ) {
        changed = true;
        parts.pop();
      }
    }
    const root = rootSegmentIndex(parts, isWindows, globstar) + 1;
    let dotDotIndex = root;
    while ((dotDotIndex = parts.indexOf('..', dotDotIndex + 1)) !== -1) {
      const previous = parts[dotDotIndex - 1];
      if (
        previous &&
        previous !== '.' &&
        previous !== '..' &&
        previous !== '**'
      ) {
        changed = true;
        parts.splice(dotDotIndex - 1, 2);
        dotDotIndex = Math.max(dotDotIndex - 2, root);
      }
    }
  } while (changed);
  return parts.length === 0 ? [''] : parts;
}

function normalizeFileSegments(file, instance, globstar) {
  const options = instance.options ?? {};
  const normalizeOption = options.normalize;
  const form = normalizeOption === true ? 'NFC' : normalizeOption || undefined;
  const rawParts = file.map((segment) => {
    if (typeof segment !== 'string') {
      throw new TypeError('matchOne file segments must be strings.');
    }
    return form ? segment.normalize(form) : segment;
  });
  const resolvedParts =
    (options.optimizationLevel ?? 1) >= 2
      ? optimizeLevelTwoParts(
          rawParts,
          Boolean(instance.isWindows),
          Boolean(instance.preserveMultipleSlashes),
          globstar,
        )
      : rawParts;
  return { rawParts, resolvedParts };
}

function resolveWindowsDriveOffsets(file, pattern) {
  const fileDrive = isDriveSegment(file[0]);
  const fileUnc =
    !fileDrive &&
    file[0] === '' &&
    file[1] === '' &&
    file[2] === '?' &&
    isDriveSegment(file[3]);
  const patternDrive = isDriveSegment(pattern[0]);
  const patternUnc =
    !patternDrive &&
    pattern[0] === '' &&
    pattern[1] === '' &&
    pattern[2] === '?' &&
    isDriveSegment(pattern[3]);
  let fileDriveIndex;
  if (fileUnc) {
    fileDriveIndex = 3;
  } else if (fileDrive) {
    fileDriveIndex = 0;
  }
  let patternDriveIndex;
  if (patternUnc) {
    patternDriveIndex = 3;
  } else if (patternDrive) {
    patternDriveIndex = 0;
  }
  if (
    typeof fileDriveIndex === 'number' &&
    typeof patternDriveIndex === 'number' &&
    file[fileDriveIndex].toLowerCase() ===
      pattern[patternDriveIndex].toLowerCase()
  ) {
    return {
      fileStartIndex: fileDriveIndex + 1,
      patternStartIndex: patternDriveIndex + 1,
    };
  }
  return { fileStartIndex: 0, patternStartIndex: 0 };
}

function resolveStartOffsets(
  rawParts,
  resolvedParts,
  pattern,
  isWindows,
  globstar,
) {
  const fileHost = isWindows ? uncHostIndex(resolvedParts, globstar) : -1;
  const patternHost = fileHost === -1 ? -1 : uncHostIndex(pattern, globstar);
  if (patternHost !== -1) {
    const host = pattern[patternHost];
    const share = pattern[patternHost + 1];
    if (typeof host !== 'string' || typeof share !== 'string') {
      return { fileStartIndex: fileHost, patternStartIndex: patternHost };
    }
    if (
      resolvedParts[fileHost].toLowerCase() === host.toLowerCase() &&
      resolvedParts[fileHost + 1].toLowerCase() === share.toLowerCase()
    ) {
      return {
        fileStartIndex: fileHost + 2,
        patternStartIndex: patternHost + 2,
      };
    }
    return { fileStartIndex: 0, patternStartIndex: 0 };
  }
  if (isWindows) {
    return resolveWindowsDriveOffsets(rawParts, pattern);
  }
  return { fileStartIndex: 0, patternStartIndex: 0 };
}

function portionMatches(patternPart, fileSegment, globstar) {
  if (patternPart === false || patternPart === globstar) {
    return false;
  }
  if (typeof patternPart === 'string') {
    return fileSegment === patternPart;
  }
  if (
    patternPart !== null &&
    typeof patternPart === 'object' &&
    typeof patternPart.test === 'function'
  ) {
    return fileSegment !== '' && Boolean(patternPart.test(fileSegment));
  }
  throw new TypeError('Unsupported pattern segment in matchOne.');
}

function matchSlice(
  file,
  pattern,
  partial,
  fileStart,
  patternStart,
  fileEnd,
  globstar,
) {
  const boundedFileEnd = Math.min(fileEnd, file.length);
  const patternLength = pattern.length;
  let fileIndex = fileStart;
  let patternIndex = patternStart;
  while (fileIndex < boundedFileEnd && patternIndex < patternLength) {
    if (!portionMatches(pattern[patternIndex], file[fileIndex], globstar)) {
      return false;
    }
    fileIndex++;
    patternIndex++;
  }
  if (fileIndex === boundedFileEnd && patternIndex === patternLength) {
    return true;
  }
  if (fileIndex === boundedFileEnd) {
    return partial;
  }
  if (patternIndex === patternLength) {
    return fileIndex === boundedFileEnd - 1 && file[fileIndex] === '';
  }
  return false;
}

function isWalkableSegment(segment, dot) {
  return (
    segment !== '.' && segment !== '..' && (dot || !segment.startsWith('.'))
  );
}

function splitGlobstarPattern(pattern, partial, patternIndex, globstar) {
  const firstGlobstar = pattern.indexOf(globstar, patternIndex);
  const lastGlobstar = pattern.lastIndexOf(globstar);
  const head = pattern.slice(patternIndex, firstGlobstar);
  const body = pattern.slice(
    firstGlobstar + 1,
    partial ? undefined : lastGlobstar,
  );
  const tail = partial ? [] : pattern.slice(lastGlobstar + 1);
  const segments = [[[], 0]];
  let current = segments[0];
  let nonGlobstarCount = 0;
  const nonGlobstarSums = [0];
  for (const part of body) {
    if (part === globstar) {
      nonGlobstarSums.push(nonGlobstarCount);
      current = [[], 0];
      segments.push(current);
    } else {
      current[0].push(part);
      nonGlobstarCount++;
    }
  }
  segments.forEach((segment, index) => {
    segment[1] = nonGlobstarCount - nonGlobstarSums[index];
  });
  return { head, body, tail, segments };
}

function matchGlobstarBodySections(context, fileIndex, bodyIndex, depth) {
  const {
    bodySegments,
    dot,
    file,
    fileLength,
    globstar,
    maxGlobstarRecursion,
    partial,
    sawTail,
    tried,
  } = context;
  const currentSegment = bodySegments[bodyIndex];
  if (!currentSegment) {
    if (partial) {
      return (
        fileIndex >= fileLength ||
        (fileIndex === fileLength - 1 && file[fileIndex] === '')
      );
    }
    let matchedTail = sawTail;
    for (let index = fileIndex; index < fileLength; index++) {
      matchedTail = true;
      if (!isWalkableSegment(file[index], dot)) {
        return false;
      }
    }
    return matchedTail;
  }
  const [section, neededAfter] = currentSegment;
  const lastStart = partial ? fileLength : fileLength - neededAfter;
  let cursor = fileIndex;
  while (cursor <= lastStart) {
    const key = bodyIndex * (file.length + 1) + cursor;
    if (tried.has(key)) {
      return false;
    }
    tried.add(key);
    const matchedSection = matchSlice(
      file,
      section,
      partial,
      cursor,
      0,
      cursor + section.length,
      globstar,
    );
    if (matchedSection && depth < maxGlobstarRecursion) {
      const subResult = matchGlobstarBodySections(
        context,
        cursor + section.length,
        bodyIndex + 1,
        depth + 1,
      );
      if (subResult !== false) {
        return subResult;
      }
    }
    if (cursor === lastStart) {
      break;
    }
    if (!isWalkableSegment(file[cursor], dot)) {
      return false;
    }
    cursor++;
  }
  return partial || null;
}

function matchGlobstarTail(file, tail, partial, fileIndex, globstar) {
  if (tail.length === 0) {
    return 0;
  }
  if (tail.length + fileIndex > file.length) {
    return -1;
  }
  let tailStart = file.length - tail.length;
  if (matchSlice(file, tail, partial, tailStart, 0, file.length, globstar)) {
    return tail.length;
  }
  if (file[file.length - 1] !== '' || fileIndex + tail.length === file.length) {
    return -1;
  }
  tailStart--;
  if (!matchSlice(file, tail, partial, tailStart, 0, file.length, globstar)) {
    return -1;
  }
  return tail.length + 1;
}

function matchGlobstar(
  instance,
  file,
  pattern,
  partial,
  initialFileIndex,
  initialPatternIndex,
  globstar,
) {
  const { head, body, tail, segments } = splitGlobstarPattern(
    pattern,
    partial,
    initialPatternIndex,
    globstar,
  );
  let fileIndex = initialFileIndex;
  if (head.length > 0) {
    const headEnd = fileIndex + head.length;
    if (!matchSlice(file, head, partial, fileIndex, 0, headEnd, globstar)) {
      return false;
    }
    fileIndex += head.length;
  }
  const fileTailMatch = matchGlobstarTail(
    file,
    tail,
    partial,
    fileIndex,
    globstar,
  );
  if (fileTailMatch < 0) {
    return false;
  }
  const dot = Boolean(instance.options?.dot);
  if (body.length === 0) {
    let sawSome = fileTailMatch > 0;
    for (let index = fileIndex; index < file.length - fileTailMatch; index++) {
      sawSome = true;
      if (!isWalkableSegment(String(file[index]), dot)) {
        return false;
      }
    }
    return partial || sawSome;
  }
  const maxGlobstarRecursion =
    instance.maxGlobstarRecursion ??
    instance.options?.maxGlobstarRecursion ??
    DEFAULT_GLOB_STAR_RECURSION_MAX;
  return Boolean(
    matchGlobstarBodySections(
      {
        bodySegments: segments,
        dot,
        file,
        fileLength: file.length - fileTailMatch,
        globstar,
        maxGlobstarRecursion,
        partial,
        sawTail: fileTailMatch > 0,
        tried: new Set(),
      },
      fileIndex,
      0,
      0,
    ),
  );
}

/**
 * Creates a `Minimatch.prototype.matchOne` implementation compatible with TypeDoc
 * 0.28.x on top of `minimatch` v11+, which removed the legacy `matchOne` method.
 *
 * @param globstar - The `GLOBSTAR` symbol exported by `minimatch`.
 * @returns A `matchOne(file, pattern, partial)` prototype method.
 */
function createMatchOne(globstar) {
  return function matchOne(file, pattern, partial = false) {
    if (this === null || typeof this !== 'object') {
      throw new TypeError('matchOne must be called on a Minimatch instance.');
    }
    if (!Array.isArray(file) || !Array.isArray(pattern)) {
      throw new TypeError('matchOne expects array file and pattern arguments.');
    }
    if (this.comment) {
      return false;
    }
    const isPartial = Boolean(partial);
    const { rawParts, resolvedParts } = normalizeFileSegments(
      file,
      this,
      globstar,
    );
    const { fileStartIndex, patternStartIndex } = resolveStartOffsets(
      rawParts,
      resolvedParts,
      pattern,
      Boolean(this.isWindows),
      globstar,
    );
    if (pattern.includes(globstar)) {
      return matchGlobstar(
        this,
        resolvedParts,
        pattern,
        isPartial,
        fileStartIndex,
        patternStartIndex,
        globstar,
      );
    }
    return matchSlice(
      resolvedParts,
      pattern,
      isPartial,
      fileStartIndex,
      patternStartIndex,
      resolvedParts.length,
      globstar,
    );
  };
}

/**
 * Installs `matchOne` on `minimatchModule.Minimatch.prototype` if missing.
 *
 * @param minimatchModule - Loaded CommonJS or ESM `minimatch` module namespace.
 * @returns `true` if the method was installed, or `false` if already present.
 */
function installMinimatchOneCompat(minimatchModule) {
  if (
    minimatchModule === null ||
    typeof minimatchModule !== 'object' ||
    typeof minimatchModule.Minimatch !== 'function' ||
    typeof minimatchModule.GLOBSTAR !== 'symbol'
  ) {
    throw new TypeError(
      'Expected a minimatch module exporting Minimatch and GLOBSTAR.',
    );
  }
  const prototype = minimatchModule.Minimatch.prototype;
  if (typeof prototype.matchOne === 'function') {
    return false;
  }
  Object.defineProperty(prototype, 'matchOne', {
    configurable: true,
    enumerable: false,
    writable: true,
    value: createMatchOne(minimatchModule.GLOBSTAR),
  });
  return true;
}

/**
 * TypeDoc plugin entrypoint that installs `Minimatch.prototype.matchOne` on both
 * CommonJS and ESM module graphs before TypeDoc discovers entry points.
 */
async function load() {
  const cjsMinimatch = require('minimatch');
  installMinimatchOneCompat(cjsMinimatch);
  const esmMinimatch = await import('minimatch');
  installMinimatchOneCompat(esmMinimatch);
}

module.exports = {
  createMatchOne,
  installMinimatchOneCompat,
  load,
};
