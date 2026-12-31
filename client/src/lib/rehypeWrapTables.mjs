/**
 * Rehype plugin: wrap every Markdown <table> in <div class="prose-table-wrap">
 * so wide tables scroll horizontally inside the article column instead of
 * overflowing into adjacent desktop TOC sidebars.
 */
function walk(node) {
  if (!node || !Array.isArray(node.children)) return;
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    if (child && child.type === 'element' && child.tagName === 'table') {
      node.children[i] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['prose-table-wrap'] },
        children: [child],
      };
    } else {
      walk(child);
    }
  }
}

export default function rehypeWrapTables() {
  return (tree) => {
    walk(tree);
  };
}
