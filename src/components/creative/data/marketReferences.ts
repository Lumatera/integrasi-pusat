export interface MarketReference {
  id: string;
  title: string;
  creatorHandle: string;
  duration: string;
  publishDate: string;
  revenueIdr: number;
  itemSold: number;
  views: number;
  gpmIdr: number;
  adViewRatio: string;
  productTitle: string;
  productCategory: string;
  tiktokUrl: string;
  kalodataUrl?: string;
  hookNote: string;
  adaptationIdea: string;
  status: 'Baru' | 'Siap Brief' | 'Sudah Adaptasi';
}

export const MARKET_CATEGORY_BENCHMARKS = [
  {
    category: 'Fragrance (Total)',
    revenueIdr: 453_491_873_069,
    videoRevenueIdr: 244_155_799_984,
    growthPct: 7.1,
    shops: 10_690,
  },
  {
    category: "Unisex Fragrance",
    revenueIdr: 228_262_250_339,
    videoRevenueIdr: 123_952_101_460,
    growthPct: -0.74,
    shops: 7_084,
  },
  {
    category: "Women's Fragrance",
    revenueIdr: 110_808_574_816,
    videoRevenueIdr: 60_833_848_066,
    growthPct: 8.53,
    shops: 3_945,
  },
  {
    category: "Men's Fragrance",
    revenueIdr: 64_281_870_714,
    videoRevenueIdr: 31_541_839_774,
    growthPct: 21.39,
    shops: 3_611,
  },
  {
    category: 'Fragrance Sets',
    revenueIdr: 42_030_814_170,
    videoRevenueIdr: 24_108_939_731,
    growthPct: 22.11,
    shops: 1_126,
  },
];

export const INITIAL_MARKET_REFERENCES: MarketReference[] = [
  {
    id: '7676849946724732180',
    title: '#parfumviral',
    creatorHandle: 'parfumcowok4',
    duration: '26s',
    publishDate: '2026-08-23',
    revenueIdr: 303_375_145,
    itemSold: 8549,
    views: 3_775_583,
    gpmIdr: 80_352,
    adViewRatio: '0%',
    productTitle: 'Beli 1 Dapat 3 Parfum Bluehill xScandalous EDP 35ml',
    productCategory: 'Unisex Fragrance',
    tiktokUrl: 'https://www.tiktok.com/@parfumcowok4/video/7676849946724732180',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7676849946724732180',
    hookNote: 'Video pendek 26s organik (0% ads) dengan offer bundle 1 dapat 3.',
    adaptationIdea: 'Uji format 25s bundle 3 botol Scentplus dengan hook visual langsung.',
    status: 'Siap Brief',
  },
  {
    id: '7688396392405978388',
    title: 'RATA RATA COWO MASKULIN PARFUM NYA BLUE HILL 😍✨🔥',
    creatorHandle: 'camelias.17',
    duration: '17s',
    publishDate: '2026-09-22',
    revenueIdr: 282_595_723,
    itemSold: 7983,
    views: 5_565_783,
    gpmIdr: 50_774,
    adViewRatio: '0%',
    productTitle: 'Beli 1 Dapat 3 Parfum Mix Bluehill x Scandalous 35ml',
    productCategory: 'Unisex Fragrance',
    tiktokUrl: 'https://www.tiktok.com/@camelias.17/video/7688396392405978388',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7688396392405978388',
    hookNote: 'Hook identitas maskulin 17 detik, 5.56M views organik.',
    adaptationIdea: 'Adaptasi ke Pro Player Dominant / Dominant Wild dengan angle "cowo maskulin".',
    status: 'Siap Brief',
  },
  {
    id: '7693771199242947860',
    title: 'Cotton Hug bisa dapet harga super affordable di live lho! Wajib check out sekarang',
    creatorHandle: 'scarlettwhiteningstore',
    duration: '7s',
    publishDate: '2026-10-08',
    revenueIdr: 260_936_847,
    itemSold: 4934,
    views: 1_523_141,
    gpmIdr: 171_315,
    adViewRatio: '0%',
    productTitle: 'SCARLETT Extrait De Parfum 30ml Wangi Tahan Lama',
    productCategory: 'Unisex Fragrance',
    tiktokUrl: 'https://www.tiktok.com/@scarlettwhiteningstore/video/7693771199242947860',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7693771199242947860',
    hookNote: 'Micro-video 7 detik BOFU langsung dorong checkout & live, GPM Rp171rb.',
    adaptationIdea: 'Tes format 7–10 detik BOFU untuk 925 Signature / Fiore.',
    status: 'Siap Brief',
  },
  {
    id: '7699124939982474514',
    title: 'Dalam misi berburu IPHONE BURGUNDY, yang dari kemarin minta vlognya di panjangin, NIH EDITOR KASIH 4 MENIT',
    creatorHandle: 'tasyarev',
    duration: '4m 5s',
    publishDate: '2026-10-21',
    revenueIdr: 214_157_047,
    itemSold: 694,
    views: 746_834,
    gpmIdr: 286_753,
    adViewRatio: '0%',
    productTitle: 'ANIVERABLE - GODDESS IRIS 50ml dan 75ml Extrait De Parfum',
    productCategory: "Women's Fragrance",
    tiktokUrl: 'https://www.tiktok.com/@tasyarev/video/7699124939982474514',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7699124939982474514',
    hookNote: 'Storytelling vlog 4 menit, AOV & GPM tinggi (Rp286rb/1K views).',
    adaptationIdea: 'Angle daily vlog / POV pakai Fiore atau 925 di aktivitas harian.',
    status: 'Baru',
  },
  {
    id: '7713928728283368725',
    title: 'unboxing parfum MYKONOS X NCT HAECHAN',
    creatorHandle: 'rmsaaajy',
    duration: '1m 12s',
    publishDate: '2026-11-30',
    revenueIdr: 192_186_702,
    itemSold: 413,
    views: 93_705,
    gpmIdr: 2_050_976,
    adViewRatio: '0%',
    productTitle: 'MYKONOS x NCT HAECHAN Soft Hour Extrait de Parfum 100ml',
    productCategory: 'Fragrance Sets',
    tiktokUrl: 'https://www.tiktok.com/@rmsaaajy/video/7713928728283368725',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7713928728283368725',
    hookNote: 'Unboxing collab fandom, GPM sangat tinggi Rp2,05jt per 1K views.',
    adaptationIdea: 'Tonjolkan packaging & unboxing experience untuk edisi kolaborasi (925 x Mantradhara / Fiore x The Lantis).',
    status: 'Siap Brief',
  },
  {
    id: '7688721723755138325',
    title: 'PARFUMNYA COWO GANTENG 😍 BLUE HILL',
    creatorHandle: 'camelias.17',
    duration: '18s',
    publishDate: '2026-09-23',
    revenueIdr: 149_194_391,
    itemSold: 3731,
    views: 3_835_817,
    gpmIdr: 38_895,
    adViewRatio: '0%',
    productTitle: 'Beli 1 Dapat 3 Parfum Bluehill X Scandalous 35ml',
    productCategory: 'Unisex Fragrance',
    tiktokUrl: 'https://www.tiktok.com/@camelias.17/video/7688721723755138325',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7688721723755138325',
    hookNote: 'Replikasi pola menang creator yang sama dengan variasi hook singkat 18s.',
    adaptationIdea: 'Buat 3 variasi hook serupa untuk Duo Elite / Dominant.',
    status: 'Baru',
  },
  {
    id: '7691536678351064340',
    title: 'jujur suka bgtt sama wanginya parfume amitrea semerbak habis woyyy!!!!',
    creatorHandle: 'beautyvista5',
    duration: '35s',
    publishDate: '2026-10-01',
    revenueIdr: 123_491_551,
    itemSold: 720,
    views: 288_100,
    gpmIdr: 428_641,
    adViewRatio: '0%',
    productTitle: 'Parfume AMITREA - Allumere 50ml',
    productCategory: 'Unisex Fragrance',
    tiktokUrl: 'https://www.tiktok.com/@beautyvista5/video/7691536678351064340',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7691536678351064340',
    hookNote: 'Reaksi jujur & ekspresif soal proyeksi aroma ("semerbak habis").',
    adaptationIdea: 'Hook reaksi spontan teman/pasangan saat mencium S Effect / Fiore.',
    status: 'Baru',
  },
  {
    id: '7703774347038690566',
    title: '#parfum #octarineperfume #parfumereccomended',
    creatorHandle: 'no1clipo',
    duration: '40s',
    publishDate: '2026-11-03',
    revenueIdr: 123_233_251,
    itemSold: 1739,
    views: 1_776_923,
    gpmIdr: 69_352,
    adViewRatio: '0%',
    productTitle: 'Octarine - ELIXIR ONE Aroma Fresh Fruity Woody',
    productCategory: "Men's Fragrance",
    tiktokUrl: 'https://www.tiktok.com/@no1clipo/video/7703774347038690566',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7703774347038690566',
    hookNote: 'Video 40s kategori Men’s Fragrance (segmen tumbuh +21,39%).',
    adaptationIdea: 'Jelaskan notes Fresh Fruity Woody secara visual untuk Pro Player.',
    status: 'Baru',
  },
  {
    id: '7639663935691558151',
    title: 'Dibilang wanginya ketinggalan selama naik wahana 🥰',
    creatorHandle: 'vilmeijuga',
    duration: '2m 13s',
    publishDate: '2026-05-14',
    revenueIdr: 119_923_568,
    itemSold: 197,
    views: 1_236_594,
    gpmIdr: 96_979,
    adViewRatio: '0%',
    productTitle: 'MEIBIE BLACK MAGICAL | Extrait De Parfume',
    productCategory: 'Unisex Fragrance',
    tiktokUrl: 'https://www.tiktok.com/@vilmeijuga/video/7639663935691558151',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7639663935691558151',
    hookNote: 'Hook sillage ("wanginya ketinggalan") dalam situasi nyata (naik wahana).',
    adaptationIdea: 'Bikin skenario serupa di tempat umum/outdoor untuk uji ketahanan.',
    status: 'Baru',
  },
  {
    id: '7427074699391159570',
    title: 'Royale Fragrance adalah Jawaban Buat para Pria yang ingin terlihat Maskulin😎',
    creatorHandle: 'diazfahmi95',
    duration: '8s',
    publishDate: '2024-10-18',
    revenueIdr: 105_450_716,
    itemSold: 694,
    views: 542_363,
    gpmIdr: 194_428,
    adViewRatio: '0%',
    productTitle: 'Royale - Parfum Pria Viral Mewah Birth of Venus 100ml',
    productCategory: 'Unisex Fragrance',
    tiktokUrl: 'https://www.tiktok.com/@diazfahmi95/video/7427074699391159570',
    kalodataUrl: 'https://www.kalodata.com/video/detail?id=7427074699391159570',
    hookNote: 'Klip 8 detik evergreen (terbit 2024 masih cetak Rp105jt/bulan).',
    adaptationIdea: 'Klip singkat punchy dengan teks besar di layar + musik tren.',
    status: 'Baru',
  },
];

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const cleaned = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function parseKalodataVideoCsv(csvText: string): MarketReference[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const idx = (name: string) => headers.findIndex((h) => h.toLowerCase() === name.toLowerCase());

  const iDesc = idx('Video Description');
  const iDur = idx('Duration');
  const iCreator = idx('Creator Handle');
  const iPub = idx('Publish Date');
  const iRev = idx('Revenue(Rp)');
  const iSold = idx('Item Sold');
  const iProd = idx('Product Tittle') >= 0 ? idx('Product Tittle') : idx('Product Title');
  const iCat = idx('Product Category');
  const iViews = idx('Views');
  const iGpm = idx('GPM(Rp)');
  const iAdRatio = idx('Ad View Ratio');
  const iKalo = idx('KalodataUrl');
  const iTiktok = idx('TikTokUrl');

  if (iTiktok < 0 && iDesc < 0) return [];

  const parsed: MarketReference[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    if (!cols || cols.length < 4) continue;
    const tiktokUrl = (cols[iTiktok] ?? '').trim();
    if (!tiktokUrl.includes('tiktok.com') && !(cols[iCreator] ?? '').trim()) continue;
    const matchId = tiktokUrl.match(/\/video\/(\d+)/);
    const id = matchId?.[1] || `kalo-${r}-${Date.now()}`;
    const rawPub = (cols[iPub] ?? '').trim().slice(0, 10).replace(/\//g, '-');

    parsed.push({
      id,
      title: (cols[iDesc] ?? '').trim() || `Video @${(cols[iCreator] ?? '').trim()}`,
      creatorHandle: (cols[iCreator] ?? '').trim(),
      duration: (cols[iDur] ?? '').trim() || '-',
      publishDate: rawPub || '-',
      revenueIdr: Math.round(Number(cols[iRev] ?? 0) || 0),
      itemSold: Math.round(Number(cols[iSold] ?? 0) || 0),
      views: Math.round(Number(cols[iViews] ?? 0) || 0),
      gpmIdr: Math.round(Number(cols[iGpm] ?? 0) || 0),
      adViewRatio: (cols[iAdRatio] ?? '0%').trim(),
      productTitle: (cols[iProd] ?? '').trim() || '-',
      productCategory: (cols[iCat] ?? '').trim() || 'Fragrance',
      tiktokUrl,
      kalodataUrl: (cols[iKalo] ?? '').trim() || undefined,
      hookNote: '',
      adaptationIdea: '',
      status: 'Baru',
    });
  }
  return parsed;
}
