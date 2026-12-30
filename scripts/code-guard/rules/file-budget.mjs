export const meta = {
  id: 'file-budget',
  title: '单文件行数预算控制（防新造上帝文件）',
  campaigns: ['3', '4'],
  mode: 'ratchet',
  unit: 'lines',
  why: '千行级巨型文件超出人工阅读与 Coding Agent 单次编辑窗口，导致修改漏改率飙升。',
  fixHint: '按单一职责拆出纯逻辑模块、状态控制器或薄子组件，使每个文件回归预算内。',
};

export function check(ctx) {
  const reports = [];
  for (const rel of ctx.targetFiles) {
    const max = ctx.config.budgets.fileMaxLines(rel);
    if (max === null || max === undefined) continue;
    const lines = ctx.countLines(rel);
    if (lines <= max) continue;
    reports.push({
      file: rel,
      score: lines,
      summary: `行数 ${lines} > 预算 ${max}（超出 ${lines - max} 行）`,
      details: [{ line: 1, message: `当前 ${lines} 行，目标 ≤ ${max} 行` }],
    });
  }
  return reports;
}
