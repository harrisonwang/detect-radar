const BINARY_EXTENSIONS = [
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.svg',
  '.woff', '.woff2', '.ttf', '.eot', '.pdf', '.zip', '.tar',
  '.gz', '.db', '.db-shm', '.db-wal', '.sqlite', '.mmdb',
  '.bin', '.so', '.dylib', '.exe', '.mp4', '.webm', '.mp3',
];

export default {
  projectName: 'detect-radar',
  ignorePrefixes: [
    'node_modules/',
    'client/node_modules/',
    'client/dist/',
    'client/.astro/',
    'macos/.build/',
    '.git/',
    '.audit/',
    'ip-intel-lab/',
    'research/',
    'server/data/',
    'server/configs/config.yaml',
    'data/',
    'temp/',
  ],
  ignoreSuffixes: ['.d.ts', '.min.js', '.min.css', '.lock', ...BINARY_EXTENSIONS],
  reportPath: '.audit/code-guard-latest.json',

  campaigns: {
    '1': {
      id: '1',
      title: '战役1：清僵尸与基建瘦身',
      rules: ['dead-artifacts'],
      scopes: ['crawler/', 'deploy/', 'server/', 'client/src/', 'scripts/'],
    },
    '2': {
      id: '2',
      title: '战役2：单一契约与去过度防御',
      rules: ['contract-sync', 'taxonomy-i18n-sync', 'no-swallowed-error', 'defensive-nullish', 'no-redundant-hasown', 'no-nested-ternary'],
      scopes: ['server/internal/model/', 'server/', 'client/src/', 'macos/Sources/'],
    },
    '3': {
      id: '3',
      title: '战役3：后端领域拆包与内聚',
      rules: ['go-arch-dag', 'package-cohesion', 'no-swallowed-error', 'file-budget'],
      scopes: ['server/', 'crawler/'],
    },
    '4': {
      id: '4',
      title: '战役4：前端大组件切片与分层边界',
      rules: ['file-budget', 'layer-boundaries', 'defensive-nullish', 'no-redundant-hasown', 'no-nested-ternary', 'no-hardcoded-theme-color'],
      scopes: ['client/src/', 'macos/Sources/', 'scripts/'],
    },
  },

  budgets: {
    fileMaxLines(relPath) {
      if (relPath.startsWith('scripts/code-guard/') && relPath.endsWith('.mjs')) return 160;
      if (relPath.endsWith('_test.go') || relPath.endsWith('.test.ts')) return 600;
      if (relPath.startsWith('client/src/i18n/messages/') && relPath.endsWith('.ts')) return 500;
      if (relPath.endsWith('.svelte')) return 320;
      if (relPath.endsWith('.ts')) return 450;
      if (relPath.endsWith('.go')) return 450;
      if (relPath.endsWith('.swift')) return 450;
      if (relPath.endsWith('.mjs')) return 250;
      if (relPath.endsWith('.css')) return 400;
      return null;
    },
    defensiveNullish: {
      boundaryAllowlist: [
        'client/src/lib/api.ts',
        'client/src/lib/apiNormalize.ts',
        'client/src/lib/safeBrowser.ts',
        'client/src/lib/scanHistory.ts',
        'client/src/lib/collectors/',
      ],
      maxPerFile: 8,
    },
    goCohesion: {
      maxFilesPerPackage: 14,
      maxFuncLines: 120,
    },
  },

  zombiePatterns: [
    { token: 'cloud-ip-crawler', label: '已废弃的 cloud-ip-crawler 僵尸爬虫引用' },
    { token: 'cloud_ip_range', label: '已删除的 cloud_ip_ranges 旧表/方法残留引用' },
    { token: 'hosting.db', label: '名不副实的旧 hosting.db SQLite 依赖（待收敛为只读内存 catalog）' },
    { token: 'dr_exit_type', label: '旧版离线库废弃字段 dr_exit_type 残留' },
  ],

  deadExports: {
    includePrefixes: ['client/src/lib/', 'client/src/features/'],
    excludeFiles: [],
    searchRoots: ['client/src/', 'scripts/'],
  },

  layerBoundaries: {
    leafUiPrefix: 'client/src/components/report/',
    forbiddenImportsInLeafUi: ['/lib/api', '/lib/collectors/'],
    forbidDirectFetchInLeafUi: true,
    featureSlicesPrefix: 'client/src/features/',
    storageWrapperFile: 'client/src/lib/safeBrowser.ts',
  },

  contracts: {
    usageType: {
      goFile: 'server/internal/model/ipintel.go',
      tsFile: 'client/src/lib/types.ts',
    },
    ipPrivacyFields: {
      goFile: 'server/internal/model/ipintel.go',
      tsFile: 'client/src/lib/types.ts',
    },
  },

  goArchDag: {
    modulePrefix: 'detect-radar/',
    retiredPackages: ['internal/service'],
    testOnlyPackages: ['internal/testutil'],
    noSiblingImportsAtLayers: [2, 4],
    layers: {
      dnsassessment: 0, 'internal/model': 0, 'internal/util': 0, 'internal/i18n': 0, 'internal/config': 0,
      'internal/scoring': 1, 'internal/netcatalog': 1, 'internal/cache': 1, 'internal/adapter': 1,
      'internal/telemetry': 1, 'internal/mail': 1, 'internal/repository': 1, 'internal/middleware': 1,
      'internal/netprobe': 2, 'internal/reputation': 2, 'internal/journal': 2,
      'internal/ipintel': 3,
      'internal/scan': 4, 'internal/dnsleak': 4, 'internal/compare': 4,
      'internal/handler': 5, 'cmd/server': 6, 'cmd/replay': 6,
    },
  },
};
