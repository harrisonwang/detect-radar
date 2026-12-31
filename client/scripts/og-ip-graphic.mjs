function renderIpCheckOgGraphic({
  searchPlaceholder,
  badgeClass,
  badgeIsp,
  ip,
  rows,
  humanLabel,
  humanPct,
  pills,
}) {
  const rowsHtml = rows
    .map(
      (r) => `
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:14px;font-size:13.5px;line-height:1.45">
        <span style="color:#8e8e98;flex:none">${r.k}</span>
        <span style="color:${r.accent || '#e4e4e7'};font-family:${r.mono ? 'ui-monospace,Menlo,monospace' : 'inherit'};font-weight:${r.accent ? '600' : '500'};text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.v}</span>
      </div>`,
    )
    .join('');

  const pillsHtml = pills
    .map(
      (p) =>
        `<span style="font-family:ui-monospace,Menlo,monospace;font-size:11.5px;color:#b4b4bc;border:1px solid #2e2e35;background:#18181c;border-radius:6px;padding:3px 9px;white-space:nowrap">${p}</span>`,
    )
    .join('');

  return `
    <div class="right" style="width:468px">
      <div style="width:100%;display:flex;flex-direction:column;gap:12px">
        <div style="display:flex;align-items:center;gap:10px;padding:10px 15px;border-radius:12px;border:1px solid #2e2e35;background:#111113">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8e8e98" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          <span style="font-family:ui-monospace,Menlo,monospace;font-size:13.5px;color:#e4e4e7;letter-spacing:0.01em">${searchPlaceholder}</span>
          <span style="margin-left:auto;font-family:ui-monospace,Menlo,monospace;font-size:11px;color:#e4e4e7;background:#18181c;border:1px solid #2e2e35;border-radius:6px;padding:2px 8px">IPv4 / IPv6</span>
        </div>
        <div style="width:100%;border-radius:16px;overflow:hidden;border:1px solid #232328;background:#111113;box-shadow:0 24px 56px -14px rgba(0,0,0,0.72)">
          <div style="display:flex;align-items:center;gap:8px;padding:16px 20px 14px;border-bottom:1px solid #232328;background:#16161a">
            <span style="font-family:ui-monospace,Menlo,monospace;font-size:21px;font-weight:700;color:#fafafa;letter-spacing:-0.01em">${ip}</span>
            <span style="margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#e4e4e7;background:#111113;border:1px solid #2e2e35;border-radius:999px;padding:3px 10px;white-space:nowrap"><span style="width:6px;height:6px;border-radius:999px;background:#46b87f"></span>${badgeClass}</span>
            <span style="font-size:12px;font-weight:500;color:#b4b4bc;background:#111113;border:1px solid #2e2e35;border-radius:999px;padding:3px 9px;white-space:nowrap">${badgeIsp}</span>
          </div>
          <div style="padding:15px 20px 16px;display:flex;flex-direction:column;gap:10px">
            ${rowsHtml}
            <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding-top:2px;font-size:13.5px">
              <span style="color:#8e8e98;flex:none">${humanLabel}</span>
              <div style="display:flex;align-items:center;gap:10px">
                <div style="width:112px;height:5px;border-radius:999px;background:#232328;overflow:hidden">
                  <div style="width:${humanPct}%;height:100%;border-radius:999px;background:#46b87f"></div>
                </div>
                <span style="font-family:ui-monospace,Menlo,monospace;font-weight:600;color:#e4e4e7">${humanPct}%</span>
              </div>
            </div>
          </div>
          <div style="display:flex;flex-wrap:nowrap;gap:8px;padding:12px 20px 14px;border-top:1px solid #232328;background:#16161a">
            ${pillsHtml}
          </div>
        </div>
      </div>
    </div>`;
}

export function buildIpOgPages(zhFoot, enFoot) {
  return [
    {
      file: 'og-ip.png',
      lang: 'zh-CN',
      h1: '<em>IP 归属</em>与<br/>信誉检测',
      sub: '查询任意公网 IPv4 / IPv6 的住宅与数据中心类型、<br/>单双 ISP、原生广播、公开黑名单与真人占比',
      rightHtml: renderIpCheckOgGraphic({
        searchPlaceholder: '203.0.113.42',
        ip: '203.0.113.*',
        badgeClass: '住宅固网',
        badgeIsp: '双 ISP',
        rows: [
          { k: '归属地', v: '🇺🇸 美国 · Los Angeles' },
          { k: '运营商 / ASN', v: 'Example Fiber (AS64500)', mono: true },
          { k: '注册归属', v: '原生 IP · ARIN (US)' },
          { k: '公开信誉', v: '无不良记录（4/4 正常）', accent: '#46b87f' },
        ],
        humanLabel: '网段真人占比 (30天)',
        humanPct: 84.2,
        pills: ['住宅 / 数据中心', '单双 ISP', '原生 / 广播', 'DNSBL 黑名单'],
      }),
      domain: 'detectradar.com/ip/',
      footItems: zhFoot,
    },
    {
      file: 'og-ip-en.png',
      h1: '<em>IP Lookup</em> &amp;<br/>Reputation',
      sub: 'Check any public IPv4 or IPv6 for residential vs.<br/>datacenter, native/broadcast, blocklists &amp; ASN.',
      rightHtml: renderIpCheckOgGraphic({
        searchPlaceholder: '203.0.113.42',
        ip: '203.0.113.*',
        badgeClass: 'Residential',
        badgeIsp: 'Dual-ISP',
        rows: [
          { k: 'Location', v: '🇺🇸 United States · Los Angeles' },
          { k: 'Operator / ASN', v: 'Example Fiber (AS64500)', mono: true },
          { k: 'Routing Origin', v: 'Native · ARIN (US)' },
          { k: 'Reputation', v: 'Clean (4/4 clear)', accent: '#46b87f' },
        ],
        humanLabel: 'ASN Human Share (30d)',
        humanPct: 84.2,
        pills: ['Residential / DC', 'Dual-ISP', 'Native / Broadcast', 'DNSBL'],
      }),
      domain: 'detectradar.com/en/ip/',
      footItems: enFoot,
    },
  ];
}
