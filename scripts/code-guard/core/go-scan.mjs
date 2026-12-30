/**
 * Strips Go comments (`//`, `/* *\/`) and string/rune literals (`"..."`, `'...'`, `` `...` ``)
 * with spaces while preserving every newline so line offsets remain exact.
 */
export function stripGoCommentsAndStrings(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '/' && next === '/') {
      out.push('  ');
      i += 2;
      while (i < n && src[i] !== '\n') { out.push(' '); i++; }
      continue;
    }
    if (c === '/' && next === '*') {
      out.push('  ');
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        out.push(src[i] === '\n' ? '\n' : ' ');
        i++;
      }
      if (i < n) { out.push('  '); i += 2; }
      continue;
    }
    if (c === '"' || c === "'") {
      const q = c;
      out.push(' ');
      i++;
      while (i < n) {
        if (src[i] === '\\' && i + 1 < n) {
          out.push(src[i] === '\n' ? '\n' : ' ');
          out.push(src[i + 1] === '\n' ? '\n' : ' ');
          i += 2;
          continue;
        }
        const ch = src[i];
        out.push(ch === '\n' ? '\n' : ' ');
        i++;
        if (ch === q) break;
      }
      continue;
    }
    if (c === '`') {
      out.push(' ');
      i++;
      while (i < n) {
        const ch = src[i];
        out.push(ch === '\n' ? '\n' : ' ');
        i++;
        if (ch === '`') break;
      }
      continue;
    }
    out.push(c);
    i++;
  }
  return out.join('');
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

export function analyzeGoFile(src) {
  const clean = stripGoCommentsAndStrings(src);
  const pkgMatch = clean.match(/\bpackage\s+([A-Za-z_][A-Za-z0-9_]*)/);
  const packageName = pkgMatch ? pkgMatch[1] : '';

  const emptyErrChecks = [];
  const emptyErrRe = /\bif\s+(?:[A-Za-z0-9_,\s]+:=\s*[^;{}]+;\s*)?err\s*!=\s*nil\s*\{\s*\}/g;
  let errMatch;
  while ((errMatch = emptyErrRe.exec(clean)) !== null) {
    emptyErrChecks.push(lineNumberAt(clean, errMatch.index));
  }

  const funcs = [];
  const lines = clean.split('\n');
  let depth = 0;
  let curFunc = null;
  let waitingForOpen = false;
  let pendingFunc = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const lineNo = idx + 1;
    if (depth === 0 && !pendingFunc) {
      const fnMatch = line.match(/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[[^\]]*\])?\s*\(/);
      if (fnMatch) {
        pendingFunc = { name: fnMatch[1], startLine: lineNo };
        waitingForOpen = true;
      }
    }
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === '{') {
        if (waitingForOpen && depth === 0 && pendingFunc) {
          curFunc = pendingFunc;
          pendingFunc = null;
          waitingForOpen = false;
        }
        depth++;
      } else if (ch === '}') {
        depth = Math.max(0, depth - 1);
        if (depth === 0 && curFunc) {
          funcs.push({ name: curFunc.name, startLine: curFunc.startLine, lines: lineNo - curFunc.startLine + 1 });
          curFunc = null;
        }
      }
    }
    if (waitingForOpen && line.trim() === '' && !line.includes('{')) {
      waitingForOpen = false;
      pendingFunc = null;
    }
  }

  return { packageName, funcs, emptyErrChecks };
}
