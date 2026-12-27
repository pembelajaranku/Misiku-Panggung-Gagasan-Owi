import { DEFAULT_EXAMPLE, TOPICS, type TopicExample } from '../data/topics';

export type LampStatus = 'ok' | 'half' | 'no';

export interface WordCorrection {
  wrong: string;
  correct: string;
}

export interface LampResult {
  key: 'tesis' | 'argumen' | 'penegasan' | 'efektif' | 'baku';
  index: number;
  label: string;
  status: LampStatus;
  detail: string;
  saran: string;
  scaffoldingSteps: string[];
  contohKalimat: string;
  kataPerbaikan: WordCorrection[];
}

export interface TranscriptToken {
  text: string;
  kind: 'normal' | 'thesis' | 'arg' | 'close' | 'bad';
  suggestion?: string;
}

export interface AssessmentResult {
  tanggal: string;
  transkrip: string;
  jumlahKata: number;
  durasi: number;
  lamps: LampResult[];
  total: number;
  metCount: number;
  halfCount: number;
  prioritas: number;
  tokens: TranscriptToken[];
}

const THESIS_MARKERS = [
  'menurut saya',
  'saya berpendapat',
  'pendapat saya',
  'saya setuju',
  'saya tidak setuju',
  'hari ini saya akan membahas',
  'sangat penting',
  'penting sekali',
  'sangat bermanfaat',
  'perlu dilakukan',
  'sebaiknya',
];

const ARG_SEQUENCE_MARKERS = [
  'pertama',
  'kedua',
  'ketiga',
  'selain itu',
  'berikutnya',
  'selanjutnya',
  'di samping itu',
  'yang terakhir',
  'alasan pertama',
  'alasan kedua',
];

const REASON_MARKERS = [
  'karena',
  'sebab',
  'sehingga',
  'akibatnya',
  'contohnya',
  'misalnya',
  'manfaatnya',
  'agar',
  'supaya',
  'membuat kita',
];

const CLOSING_MARKERS = [
  'oleh karena itu',
  'dengan demikian',
  'kesimpulannya',
  'dapat disimpulkan',
  'pada akhirnya',
  'intinya',
  'mari kita',
  'marilah kita',
  'jadi',
];

const NON_STANDARD_MAP: Record<string, string> = Object.fromEntries(
  Object.entries({
    gak: 'tidak',
    nggak: 'tidak',
    enggak: 'tidak',
    ndak: 'tidak',
    banget: 'sekali',
    kayak: 'seperti',
    kaya: 'seperti',
    udah: 'sudah',
    uda: 'sudah',
    aja: 'saja',
    bikin: 'membuat',
    gimana: 'bagaimana',
    emang: 'memang',
    cuma: 'hanya',
    cuman: 'hanya',
    kalo: 'kalau',
    tapi: 'tetapi',
    makanya: 'oleh karena itu',
    karna: 'karena',
    pake: 'pakai',
    bilang: 'mengatakan',
    gue: 'saya',
    gw: 'saya',
    lo: 'kamu',
    lu: 'kamu',
    dikasih: 'diberi',
    ngomong: 'berbicara',
    soalnya: 'karena',
    beneran: 'sungguh',
    gini: 'begini',
    ntar: 'nanti',
    tau: 'tahu',
    pengen: 'ingin',
    pingin: 'ingin',
    biar: 'agar',
    ngga: 'tidak',
    nih: '',
    sih: '',
    dong: '',
    deh: '',
  })
);

const REDUNDANT_PHRASES = [
  'agar supaya',
  'demi untuk',
  'adalah merupakan',
  'naik ke atas',
  'turun ke bawah',
  'seperti misalnya',
  'para siswa siswa',
  'banyak sekali sekali',
];

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\sàáâãäåèéêëìíîïòóôõöùúûüñç]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findMarkerPosition(normalized: string, phrase: string) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const match = new RegExp(`\\b${escaped}\\b`, 'i').exec(normalized);
  if (!match) {
    return { ada: false, relatif: 0, absolut: -1, teksDitemukan: '' };
  }
  return {
    ada: true,
    relatif: normalized.length ? match.index / normalized.length : 0,
    absolut: match.index,
    teksDitemukan: match[0],
  };
}

function countMarkerOccurrences(normalized: string, phrases: string[]): number {
  let count = 0;
  for (const phrase of phrases) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const regex = new RegExp(`\\b${escaped}\\b`, 'g');
    const matches = normalized.match(regex);
    if (matches) count += matches.length;
  }
  return count;
}

function getTopicExample(topicName: string): TopicExample {
  const found = TOPICS.find((item) => item.nama === topicName);
  return found ? found.example : DEFAULT_EXAMPLE;
}

export function tokenizeTranscript(rawText: string): TranscriptToken[] {
  if (!rawText.trim()) return [];
  const parts = rawText.split(/(\s+)/);
  const tokens: TranscriptToken[] = [];

  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      tokens.push({ text: part, kind: 'normal' });
      continue;
    }
    const clean = part.toLowerCase().replace(/^[^\w]+|[^\w]+$/g, '');
    if (clean && NON_STANDARD_MAP[clean] !== undefined) {
      tokens.push({
        text: part,
        kind: 'bad',
        suggestion: NON_STANDARD_MAP[clean] || 'hapus kata sisipan',
      });
      continue;
    }

    const lower = part.toLowerCase();
    if (
      THESIS_MARKERS.some(
        (m) =>
          m.split(' ').includes(clean) &&
          ['menurut', 'berpendapat', 'setuju', 'penting', 'bermanfaat'].includes(clean)
      )
    ) {
      tokens.push({ text: part, kind: 'thesis' });
    } else if (
      ARG_SEQUENCE_MARKERS.some(
        (m) =>
          m.split(' ').includes(clean) &&
          ['pertama', 'kedua', 'ketiga', 'selain', 'berikutnya', 'selanjutnya'].includes(clean)
      ) ||
      REASON_MARKERS.includes(clean)
    ) {
      tokens.push({ text: part, kind: 'arg' });
    } else if (
      ['kesimpulannya', 'demikian', 'jadi', 'marilah', 'disimpulkan'].includes(clean) ||
      lower.startsWith('kesimpulan')
    ) {
      tokens.push({ text: part, kind: 'close' });
    } else {
      tokens.push({ text: part, kind: 'normal' });
    }
  }

  return tokens;
}

export function assessPresentation(
  rawTranscript: string,
  durasiDetik: number,
  topicDisplay: string
): AssessmentResult {
  const transkrip = rawTranscript.trim();
  const normalized = normalizeText(transkrip);
  const words = normalized.split(/\s+/).filter(Boolean);
  const jumlahKata = words.length;
  const example = getTopicExample(topicDisplay);

  // 1. Tesis di awal
  let tesisStatus: LampStatus = 'no';
  let tesisDetail = 'Di bagian awal ucapan, Owi belum mendengar kalimat pendapat utamamu.';
  let tesisFound = null;

  for (const marker of THESIS_MARKERS) {
    const pos = findMarkerPosition(normalized, marker);
    if (pos.ada) {
      tesisFound = pos;
      break;
    }
  }

  if (tesisFound && jumlahKata >= 5) {
    if (tesisFound.relatif <= 0.35) {
      tesisStatus = 'ok';
      tesisDetail = `Mantap! Penanda pendapat ditemukan di awal: “${tesisFound.teksDitemukan}”.`;
    } else {
      tesisStatus = 'half';
      tesisDetail = `Kamu sudah menyebut “${tesisFound.teksDitemukan}”, tetapi posisinya agak di tengah (${Math.round(
        tesisFound.relatif * 100
      )}%). Pindahkan ke kalimat pertama ya!`;
    }
  } else if (
    ['saya', 'aku', 'menurut', 'pendapat', 'setuju'].some((w) => words.includes(w)) &&
    jumlahKata >= 5
  ) {
    tesisStatus = 'half';
    tesisDetail =
      'Sudah ada kata pendapat, tetapi belum memakai kalimat pembuka tesis yang jelas di awal.';
  }

  // 2. Argumen beralasan
  const argSeqCount = countMarkerOccurrences(normalized, ARG_SEQUENCE_MARKERS);
  const reasonCount = countMarkerOccurrences(normalized, REASON_MARKERS);
  let argStatus: LampStatus = 'no';
  let argDetail =
    "Belum terdengar dua alasan pendukung. Coba pakai kata 'Pertama...' dan 'Selain itu...' disertai kata 'karena'.";

  if (argSeqCount >= 2 && reasonCount >= 1 && jumlahKata >= 15) {
    argStatus = 'ok';
    argDetail = `Keren! Ada ${argSeqCount} penanda urutan argumen dan ${reasonCount} kata alasan/contoh.`;
  } else if (argSeqCount >= 1 || reasonCount >= 1) {
    argStatus = 'half';
    argDetail = `Baru ditemukan ${argSeqCount} penanda argumen dan ${reasonCount} kata alasan. Tambahkan satu argumen beralasan lagi ya!`;
  }

  // 3. Penegasan ulang
  let closingStatus: LampStatus = 'no';
  let closingDetail =
    'Di bagian akhir, belum ada kalimat penutup yang menegaskan kembali pendapatmu.';
  let closingFound = null;

  for (const marker of CLOSING_MARKERS) {
    const pos = findMarkerPosition(normalized, marker);
    if (pos.ada) {
      closingFound = pos;
      break;
    }
  }

  if (closingFound && jumlahKata >= 8) {
    if (closingFound.relatif >= 0.58) {
      closingStatus = 'ok';
      closingDetail = `Bagus! Penutup ditemukan di bagian akhir: “${closingFound.teksDitemukan}”.`;
    } else {
      closingStatus = 'half';
      closingDetail = `Kata penutup “${closingFound.teksDitemukan}” muncul terlalu awal (${Math.round(
        closingFound.relatif * 100
      )}%). Letakkan di kalimat paling akhir ya!`;
    }
  }

  // 4. Kalimat efektif
  let redundantCount = 0;
  const redundantList: string[] = [];
  for (const phrase of REDUNDANT_PHRASES) {
    const regex = new RegExp(`\\b${phrase.replace(/\s+/g, '\\s+')}\\b`, 'g');
    const matches = normalized.match(regex);
    if (matches) {
      redundantCount += matches.length;
      redundantList.push(phrase);
    }
  }
  for (let i = 1; i < words.length; i++) {
    if (words[i] === words[i - 1] && words[i].length > 2) {
      redundantCount++;
      redundantList.push(`${words[i]} ${words[i]}`);
    }
  }

  let efektifStatus: LampStatus = 'ok';
  let efektifDetail = 'Kalimatmu jelas, hemat kata, dan tidak berbelit-belit!';
  if (jumlahKata < 10) {
    efektifStatus = 'half';
    efektifDetail =
      'Ucapanmu masih terlalu singkat (kurang dari 10 kata). Ucapkan minimal 3 kalimat lengkap agar keefektifan kalimat terlihat jelas.';
  } else if (redundantCount === 2) {
    efektifStatus = 'half';
    efektifDetail = `Ada 2 kata/frasa berulang atau mubazir (${redundantList
      .slice(0, 2)
      .join(', ')}). Yuk ringkas supaya lebih padat!`;
  } else if (redundantCount >= 3) {
    efektifStatus = 'no';
    efektifDetail = `Ditemukan ${redundantCount} pengulangan atau frasa mubazir (${redundantList
      .slice(0, 3)
      .join(', ')}). Coba ucapkan lebih ringkas ya.`;
  } else if (redundantCount === 1) {
    efektifStatus = 'ok';
    efektifDetail = `Kalimatmu sudah cukup efektif (hanya 1 pengulangan kecil: “${redundantList[0]}”).`;
  }

  // 5. Bahasa baku
  let nonStdCount = 0;
  const corrections: WordCorrection[] = [];
  for (const [wrong, correct] of Object.entries(NON_STANDARD_MAP)) {
    const regex = new RegExp(`\\b${wrong}\\b`, 'g');
    const matches = normalized.match(regex);
    if (matches) {
      nonStdCount += matches.length;
      corrections.push({
        wrong,
        correct: correct || '(tidak perlu diucapkan)',
      });
    }
  }

  let bakuStatus: LampStatus = 'ok';
  let bakuDetail = 'Hebat! Kosakata yang kamu gunakan sudah baku dan sopan.';
  if (jumlahKata < 10) {
    bakuStatus = 'half';
    bakuDetail =
      'Ucapan masih terlalu singkat untuk menilai penggunaan bahasa baku secara menyeluruh. Coba tambah beberapa kalimat lagi ya!';
  } else if (nonStdCount === 1 || nonStdCount === 2) {
    bakuStatus = 'half';
    bakuDetail = `Ada ${nonStdCount} kata tidak baku yang masih terdengar. Yuk ganti dengan padanan bakunya!`;
  } else if (nonStdCount >= 3) {
    bakuStatus = 'no';
    bakuDetail = `Ditemukan ${nonStdCount} kata tidak baku dalam ucapanmu. Perhatikan kartu perbaikan di bawah ini ya.`;
  }

  const lamps: LampResult[] = [
    {
      key: 'tesis',
      index: 1,
      label: 'Tesis di awal',
      status: tesisStatus,
      detail: tesisDetail,
      saran:
        tesisStatus === 'ok'
          ? 'Pendapat utamamu sudah jelas sejak kalimat pertama!'
          : 'Mulai presentasimu langsung dengan kalimat pendapat: “Menurut saya, ... sangat penting karena...”',
      scaffoldingSteps: [
        '1. Ucapkan pendapatmu di kalimat PALING PERTAMA (jangan tunggu di tengah).',
        '2. Gunakan pembuka: “Menurut saya, ...” atau “Saya berpendapat bahwa...”.',
        '3. Sebutkan alasan singkatnya dengan kata “karena...”.',
      ],
      contohKalimat: example.tesis,
      kataPerbaikan: [],
    },
    {
      key: 'argumen',
      index: 2,
      label: 'Argumen beralasan',
      status: argStatus,
      detail: argDetail,
      saran:
        argStatus === 'ok'
          ? 'Dua argumen beralasanmu sangat meyakinkan!'
          : 'Susun 2 alasan berurutan memakai kata “Pertama, ... karena...” lalu “Selain itu, ... sehingga...”.',
      scaffoldingSteps: [
        '1. Awali alasan ke-1 dengan kata “Pertama, ...” lalu jelaskan sebabnya (“karena...”).',
        '2. Awali alasan ke-2 dengan kata “Selain itu, ...” atau “Kedua, ...”.',
        '3. Berikan contoh nyata atau akibat baiknya memakai kata “sehingga...” atau “contohnya...”.',
      ],
      contohKalimat: `${example.argumen1} ${example.argumen2}`,
      kataPerbaikan: [],
    },
    {
      key: 'penegasan',
      index: 3,
      label: 'Penegasan ulang',
      status: closingStatus,
      detail: closingDetail,
      saran:
        closingStatus === 'ok'
          ? 'Kalimat penutupmu merangkum pendapat dengan mantap!'
          : 'Tutup presentasi di kalimat TERAKHIR dengan: “Dengan demikian, ...” atau “Oleh karena itu, mari kita...”.',
      scaffoldingSteps: [
        '1. Simpan kalimat penutup di bagian PALING AKHIR ucapanmu.',
        '2. Mulai dengan penanda: “Dengan demikian, ...” atau “Oleh karena itu, ...”.',
        '3. Ulangi inti pendapatmu atau beri ajakan positif.',
      ],
      contohKalimat: example.penegasan,
      kataPerbaikan: [],
    },
    {
      key: 'efektif',
      index: 4,
      label: 'Kalimat efektif',
      status: efektifStatus,
      detail: efektifDetail,
      saran:
        efektifStatus === 'ok'
          ? 'Kalimatmu ringkas dan mudah dipahami!'
          : "Hindari menggabungkan dua kata bermakna sama seperti 'agar supaya' atau mengulang kata berdekatan.",
      scaffoldingSteps: [
        '1. Bicara dengan kalimat lengkap minimal 3–4 kalimat (pembuka, 2 alasan, penutup).',
        '2. Pilih salah satu kata saja: pakai “agar” (jangan “agar supaya”), pakai “untuk” (jangan “demi untuk”).',
        '3. Tarik napas sejenak di antara kalimat agar tidak mengulang kata yang sama berturut-turut.',
      ],
      contohKalimat: `${example.tesis} ${example.penegasan}`,
      kataPerbaikan: redundantList.map((phrase) => ({
        wrong: phrase,
        correct: phrase.includes('agar')
          ? 'agar'
          : phrase.includes('demi')
          ? 'untuk'
          : phrase.includes('adalah')
          ? 'adalah'
          : phrase.split(' ')[0],
      })),
    },
    {
      key: 'baku',
      index: 5,
      label: 'Bahasa baku',
      status: bakuStatus,
      detail: bakuDetail,
      saran:
        bakuStatus === 'ok'
          ? 'Pilihan katamu sudah baku sekali!'
          : "Ganti kata santai sehari-hari (seperti 'gak', 'udah', 'bikin', 'tapi') menjadi kata baku saat presentasi.",
      scaffoldingSteps: [
        '1. Ingat 4 kata kunci baku: tidak (bukan gak/nggak), sudah (bukan udah), tetapi (bukan tapi), karena (bukan karna).',
        "2. Ganti kata 'bikin' menjadi 'membuat', dan 'kayak' menjadi 'seperti'.",
        '3. Latih membaca kalimat contoh di bawah ini dengan suara lantang sebelum merekam lagi.',
      ],
      contohKalimat: `${example.tesis} ${example.argumen1}`,
      kataPerbaikan: corrections,
    },
  ];

  const weight: Record<LampStatus, number> = { ok: 1, half: 0.5, no: 0 };
  const total = lamps.reduce((sum, lamp) => sum + weight[lamp.status], 0);
  const metCount = lamps.filter((lamp) => lamp.status === 'ok').length;
  const halfCount = lamps.filter((lamp) => lamp.status === 'half').length;

  let prioritas = 0;
  for (const status of ['no', 'half', 'ok'] as LampStatus[]) {
    const idx = lamps.findIndex((lamp) => lamp.status === status);
    if (idx !== -1) {
      prioritas = idx;
      break;
    }
  }

  return {
    tanggal: new Date().toLocaleString('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
    transkrip,
    jumlahKata,
    durasi: durasiDetik,
    lamps,
    total,
    metCount,
    halfCount,
    prioritas,
    tokens: tokenizeTranscript(transkrip),
  };
}
