import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const toPosix = (p) => p.split(path.sep).join('/');

export function isIgnored(relPath, config) {
  const norm = toPosix(relPath).replace(/^\.\//, '');
  if (!norm) return true;
  if (config.ignorePrefixes.some((prefix) => norm === prefix.slice(0, -1) || norm.startsWith(prefix))) {
    return true;
  }
  if (config.ignoreSuffixes.some((suffix) => norm.endsWith(suffix))) {
    return true;
  }
  return false;
}

export function listAllFiles(rootDir, config) {
  const out = [];
  function walk(absDir) {
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      const absPath = path.join(absDir, entry.name);
      const relPath = toPosix(path.relative(rootDir, absPath));
      if (entry.isDirectory()) {
        if (config.ignorePrefixes.some((p) => p === `${relPath}/` || `${relPath}/`.startsWith(p))) {
          continue;
        }
        walk(absPath);
      } else if (entry.isFile() && !isIgnored(relPath, config)) {
        out.push(relPath);
      }
    }
  }
  walk(rootDir);
  return out.sort();
}

export function listChangedFiles(rootDir, ref, config) {
  const baseRef = ref && ref !== true ? ref : 'HEAD';
  const tracked = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMRT', baseRef], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  const seen = new Set();
  for (const raw of `${tracked}\n${untracked}`.split(/\r?\n/)) {
    const rel = toPosix(raw.trim());
    if (!rel || isIgnored(rel, config)) continue;
    if (fs.existsSync(path.join(rootDir, rel))) {
      seen.add(rel);
    }
  }
  return [...seen].sort();
}

function matchesScope(relPath, scope) {
  const norm = toPosix(scope).replace(/^\.\//, '');
  if (!norm) return true;
  if (norm.includes('*')) {
    const escaped = norm.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*');
    return new RegExp(`^${escaped}$`).test(relPath);
  }
  if (norm.endsWith('/')) return relPath.startsWith(norm);
  return relPath === norm || relPath.startsWith(`${norm}/`);
}

export function createContext({ rootDir, config, changedRef, campaignId, scopes }) {
  const allFiles = listAllFiles(rootDir, config);
  let targetFiles = allFiles;
  const scopeLabels = [];
  let isFiltered = false;

  if (changedRef) {
    targetFiles = listChangedFiles(rootDir, changedRef, config);
    scopeLabels.push(`changed(${changedRef === true ? 'HEAD' : changedRef})`);
    isFiltered = true;
  }

  const campaign = campaignId ? config.campaigns[String(campaignId)] : null;
  if (campaign) {
    targetFiles = targetFiles.filter((f) => campaign.scopes.some((s) => matchesScope(f, s)));
    scopeLabels.push(`campaign=${campaign.id}`);
    isFiltered = true;
  }

  if (scopes && scopes.length > 0) {
    targetFiles = targetFiles.filter((f) => scopes.some((s) => matchesScope(f, s)));
    scopeLabels.push(`scope=${scopes.join(',')}`);
    isFiltered = true;
  }

  const textCache = new Map();
  const lineCache = new Map();

  const readText = (relPath) => {
    if (!textCache.has(relPath)) {
      textCache.set(relPath, fs.readFileSync(path.join(rootDir, relPath), 'utf8'));
    }
    return textCache.get(relPath);
  };

  const countLines = (relPath) => {
    if (!lineCache.has(relPath)) {
      const txt = readText(relPath);
      if (!txt) {
        lineCache.set(relPath, 0);
      } else {
        const nl = (txt.match(/\n/g) || []).length;
        lineCache.set(relPath, txt.endsWith('\n') ? nl : nl + 1);
      }
    }
    return lineCache.get(relPath);
  };

  return {
    rootDir,
    config,
    allFiles,
    targetFiles,
    targetSet: new Set(targetFiles),
    isFiltered,
    scopeLabel: scopeLabels.length > 0 ? scopeLabels.join(' & ') : 'full-repo',
    readText,
    countLines,
  };
}
