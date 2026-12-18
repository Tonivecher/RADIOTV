import fs from 'node:fs';
import path from 'node:path';

const PUBLIC_FOLDERS = ['dist', 'public'];
const DEFAULT_INDEX_PATH = '/index.html';
const RETIRED_FONT_PATH = /^fonts\/aeonik-(?:regular|medium)\.woff2$/i;

function hasHiddenOrTraversalSegment(segments) {
  return segments.some((part) => part.startsWith('.'));
}

async function resolveFileInFolder(projectRoot, folder, relativePath) {
  try {
    const root = await fs.promises.realpath(path.join(projectRoot, folder));
    const candidate = await fs.promises.realpath(path.resolve(root, `.${relativePath}`));
    const inside = path.relative(root, candidate);

    if (
      !inside ||
      path.isAbsolute(inside) ||
      RETIRED_FONT_PATH.test(inside.split(path.sep).join('/')) ||
      hasHiddenOrTraversalSegment(inside.split(path.sep))
    ) {
      return null;
    }

    return (await fs.promises.stat(candidate)).isFile() ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * Resolves a request pathname safely against published dist/ and public/ roots.
 */
export async function resolvePublicFile(projectRoot, pathname) {
  let relative;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  if (relative.includes('\\') || relative.includes('\0')) {
    return null;
  }
  if (hasHiddenOrTraversalSegment(relative.split('/'))) {
    return null;
  }

  const targetPath = relative === '/' ? DEFAULT_INDEX_PATH : relative;
  if (RETIRED_FONT_PATH.test(path.posix.normalize(targetPath).slice(1))) return null;
  for (const folder of PUBLIC_FOLDERS) {
    const resolved = await resolveFileInFolder(projectRoot, folder, targetPath);
    if (resolved) {
      return resolved;
    }
  }

  return null;
}

// GET/HEAD use weak comparison for If-None-Match.
export function matchesIfNoneMatch(header, etag) {
  if (!header) return false;
  const opaqueTag = etag.replace(/^W\//, '');
  return header.trim() === '*' ||
    (header.match(/(?:W\/)?"[^"]*"/g) ?? []).some((tag) => tag.replace(/^W\//, '') === opaqueTag);
}
