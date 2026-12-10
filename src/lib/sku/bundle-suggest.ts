// Saran komponen bundling dari pola kode. Contoh: "925-ARI-50-ELT-50-WG-5-B" →
//   SCNT-925-ARI-50-BOX-U ×1, SCNT-ELT-50-BOX-M ×1, SCNT-WG-5-BOX-U ×1.
// Kode SKU tunggal di master berpola SCNT-<inti>-BOX-<gender>; "inti" (mis. 925-ARI-50) dicocokkan ke segmen kode
// bundling dengan pencocokan TERPANJANG lebih dulu, supaya "925-ARI-50" tidak terbaca sebagai "925-…".

export interface BundleSuggestion {
  components: { code: string; qty: number }[];
  unknown: string[];   // segmen yang tidak cocok dengan SKU tunggal mana pun
}

export function coreOf(skuCode: string): string | null {
  const m = /^SCNT-(.+)-(?:BOX|BTL)-[A-Z]+$/i.exec(skuCode.trim());
  return m ? m[1].toUpperCase() : null;
}

export function suggestComponents(bundleCode: string, singleCodes: string[]): BundleSuggestion {
  const byCore = new Map<string, string>();
  for (const c of singleCodes) {
    const core = coreOf(c);
    if (core && !byCore.has(core)) byCore.set(core, c.toUpperCase());
  }
  const tokens = bundleCode.trim().toUpperCase().replace(/^SCNT-/, '').replace(/-B$/, '').split('-').filter(Boolean);
  const counts = new Map<string, number>();
  const unknown: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    let hit: { code: string; end: number } | null = null;
    for (let j = tokens.length; j > i; j--) {
      const code = byCore.get(tokens.slice(i, j).join('-'));
      if (code) { hit = { code, end: j }; break; }
    }
    if (hit) { counts.set(hit.code, (counts.get(hit.code) ?? 0) + 1); i = hit.end; }
    else { unknown.push(tokens[i]); i++; }
  }
  return { components: [...counts].map(([code, qty]) => ({ code, qty })), unknown };
}
