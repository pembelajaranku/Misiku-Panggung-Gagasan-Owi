import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  CircleAlert,
  CircleX,
  ClipboardCopy,
  Mic,
  Music,
  Printer,
  RotateCcw,
  Shuffle,
  Sparkles,
  Square,
  Star,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { AppreciationBanner, RepairWorkshop } from './components/AppreciationBanner';
import { BackCoverPage, CoverPage } from './components/CoverAndCredits';
import { StageRecorder, type CueCard } from './components/StageRecorder';
import {
  CRITERIA_LIST,
  DEFAULT_EXAMPLE,
  REWARD_TIERS,
  STAGE_STEPS,
  TOPICS,
} from './data/topics';
import { assessPresentation, type AssessmentResult, type LampStatus } from './utils/assessment';
import { audioEngine } from './utils/audioEngine';

export default function App() {
  const [screen, setScreen] = useState(0);
  const [muted, setMuted] = useState(false);
  const [kelas, setKelas] = useState('');
  const [nama, setNama] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState('');
  const [customTopic, setCustomTopic] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [attempts, setAttempts] = useState<AssessmentResult[]>([]);
  const [currentResult, setCurrentResult] = useState<AssessmentResult | null>(null);
  const [bestResult, setBestResult] = useState<AssessmentResult | null>(null);
  const [pinnedKeys, setPinnedKeys] = useState<string[]>(['tesis', 'argumen', 'penegasan']);
  const [litCount, setLitCount] = useState(0);
  const [pendingResult, setPendingResult] = useState<AssessmentResult | null>(null);
  const [feeling, setFeeling] = useState('');
  const [hardestPart, setHardestPart] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [anthemPlaying, setAnthemPlaying] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    const unsubAnthem = audioEngine.subscribeAnthem(setAnthemPlaying);
    const unsubSpeech = audioEngine.subscribeSpeech(setIsSpeaking);
    return () => {
      unsubAnthem();
      unsubSpeech();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = (msg: string) => setToast(msg);

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    audioEngine.setMuted(nextMuted);
    if (!nextMuted) {
      audioEngine.playPop();
    }
  };

  const selectedTopic = useMemo(
    () => TOPICS.find((item) => item.id === selectedTopicId),
    [selectedTopicId]
  );

  const topicDisplay = useMemo(() => {
    if (selectedTopicId === 'custom') return customTopic.trim() || 'Topik Bebas Pilihanku';
    return selectedTopic ? selectedTopic.nama : '—';
  }, [selectedTopicId, customTopic, selectedTopic]);

  const activeExample = useMemo(
    () => (selectedTopic ? selectedTopic.example : DEFAULT_EXAMPLE),
    [selectedTopic]
  );

  const baseCueCards: CueCard[] = useMemo(
    () => [
      {
        title: '1. Tesis (Pendapat Awal)',
        prompt: '“Menurut saya, ... sangat penting karena ...”',
        toneClass: 'bg-sky-50 border-sky-200',
      },
      {
        title: '2. Argumen (Minimal 2 Alasan)',
        prompt: '“Pertama, ... karena ... Selain itu, ... sehingga ...”',
        toneClass: 'bg-amber-50 border-amber-200',
      },
      {
        title: '3. Penegasan Ulang (Penutup)',
        prompt: '“Dengan demikian, marilah kita ...”',
        toneClass: 'bg-emerald-50 border-emerald-200',
      },
      {
        title: '4. Ingat Bahasa Baku!',
        prompt: 'Pakai: tidak (bukan gak), sudah (bukan udah), tetapi (bukan tapi).',
        toneClass: 'bg-orange-50 border-orange-200',
      },
    ],
    []
  );

  const repairCueCards: CueCard[] = useMemo(() => {
    if (!currentResult) return baseCueCards;
    const filtered = currentResult.lamps.filter(
      (lamp) => lamp.status !== 'ok' || pinnedKeys.includes(lamp.key)
    );
    if (filtered.length === 0) return baseCueCards;
    return filtered.slice(0, 4).map((lamp) => ({
      title: `${lamp.index}. ${lamp.label}`,
      prompt: `Contoh: “${lamp.contohKalimat}”`,
      toneClass:
        lamp.status === 'ok'
          ? 'bg-emerald-50 border-emerald-200'
          : 'bg-amber-50 border-amber-300',
    }));
  }, [currentResult, pinnedKeys, baseCueCards]);

  const goToScreen = (nextScreen: number) => {
    audioEngine.stopSpeaking();
    setScreen(nextScreen);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (screen !== 5 || !pendingResult) return;
    setLitCount(0);
    let count = 0;
    const interval = window.setInterval(() => {
      count += 1;
      setLitCount(count);
      if (count <= 5) {
        audioEngine.playLampTick(count - 1);
      }
      if (count >= 6) {
        window.clearInterval(interval);
        setCurrentResult(pendingResult);
        setAttempts((prev) => [...prev, pendingResult]);
        setBestResult((prev) =>
          !prev ||
          pendingResult.total > prev.total ||
          (pendingResult.total === prev.total && pendingResult.metCount > prev.metCount)
            ? pendingResult
            : prev
        );
        const needRepair = pendingResult.lamps
          .filter((lamp) => lamp.status !== 'ok')
          .map((lamp) => lamp.key);
        setPinnedKeys(needRepair.length > 0 ? needRepair : ['tesis', 'argumen']);
        setScreen(6);
      }
    }, 360);

    return () => window.clearInterval(interval);
  }, [screen, pendingResult]);

  const handleAssess = () => {
    if (!transcript.trim()) {
      showToast('Rekam suaramu terlebih dahulu ya.');
      return;
    }
    const evaluated = assessPresentation(transcript, durationSeconds, topicDisplay);
    setPendingResult(evaluated);
    goToScreen(5);
  };

  const handleRandomTopic = () => {
    audioEngine.playPop();
    const pick = TOPICS[Math.floor(Math.random() * TOPICS.length)];
    setSelectedTopicId(pick.id);
    showToast(`Topik “${pick.nama}” terpilih!`);
  };

  const togglePinKey = (key: string) => {
    setPinnedKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleCopyReport = async () => {
    if (!bestResult) return;
    audioEngine.playPop();
    const tier = REWARD_TIERS[bestResult.metCount] ?? REWARD_TIERS[0];
    const reportText = [
      'REKAP MISIKU: PANGGUNG GAGASAN',
      `Tanggal: ${bestResult.tanggal}`,
      `Kelas: ${kelas}`,
      `Nama: ${nama}`,
      `Topik: ${topicDisplay}`,
      `Indikator Terpenuhi: ${bestResult.metCount}/5 (${tier.title})`,
      `Skor Terbaik: ${bestResult.total}/5`,
      `Jumlah Percobaan: ${attempts.length}`,
      `Status Tuntas: ${bestResult.total >= 3 ? 'Tuntas' : 'Perlu Latihan Lanjutan'}`,
      `Refleksi Siswa: Perasaan=${feeling || '-'}, Bagian Tersulit=${hardestPart || '-'}`,
      '',
      'Rincian 5 Indikator:',
      ...bestResult.lamps.map(
        (lamp) => `${lamp.index}. ${lamp.label}: ${lamp.status.toUpperCase()} — ${lamp.detail}`
      ),
      '',
      'Transkrip Rekaman:',
      bestResult.transkrip,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(reportText);
      showToast('Rekap hasil berhasil disalin untuk guru!');
    } catch {
      showToast('Gagal menyalin otomatis. Gunakan tombol Cetak / Simpan PDF.');
    }
  };

  const clearRecordedAudio = () => {
    if (audioUrl && audioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(audioUrl);
    }
    setTranscript('');
    setAudioUrl(null);
    setDurationSeconds(0);
  };

  const handlePlayAgain = () => {
    audioEngine.stopChampionAnthem();
    audioEngine.playPop();
    setSelectedTopicId('');
    setCustomTopic('');
    clearRecordedAudio();
    setAttempts([]);
    setCurrentResult(null);
    setBestResult(null);
    setFeeling('');
    setHardestPart('');
    goToScreen(2);
  };

  const renderStatusPill = (status: LampStatus) => {
    if (status === 'ok') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Terpenuhi
        </span>
      );
    }
    if (status === 'half') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800 whitespace-nowrap">
          <CircleAlert className="h-3.5 w-3.5" />
          Hampir
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-800 whitespace-nowrap">
        <CircleX className="h-3.5 w-3.5" />
        Belum
      </span>
    );
  };

  const activeStageId = STAGE_STEPS.find((step) => step.screens.includes(screen))?.id ?? 1;

  if (screen === 0) {
    return (
      <CoverPage
        onStart={() => {
          audioEngine.unlockAudioFromGesture();
          audioEngine.playPop();
          goToScreen(1);
        }}
      />
    );
  }

  if (screen === 10) {
    return (
      <BackCoverPage
        onBackToCover={() => {
          audioEngine.stopChampionAnthem();
          audioEngine.playPop();
          goToScreen(0);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#FFFBF2] text-[#2B2240]">
      <header className="no-print sticky top-0 z-30 border-b border-amber-200/70 bg-[#FFFBF2]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 sm:px-6 py-3">
          <span className="font-display text-lg sm:text-xl font-bold text-indigo-900 whitespace-nowrap shrink-0">
            Misiku: Panggung Gagasan
          </span>

          <nav aria-label="Tahapan Misi" className="hidden md:flex items-center gap-2 text-xs font-bold">
            {STAGE_STEPS.map((step, idx) => {
              const isActive = step.id === activeStageId;
              const isPast = step.id < activeStageId;
              return (
                <React.Fragment key={step.id}>
                  <span
                    className={`px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                      isActive
                        ? 'bg-indigo-600 text-white'
                        : isPast
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'text-slate-400'
                    }`}
                  >
                    {step.label}
                  </span>
                  {idx < STAGE_STEPS.length - 1 && (
                    <span className="text-slate-300" aria-hidden="true">
                      /
                    </span>
                  )}
                </React.Fragment>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={toggleMute}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                muted
                  ? 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                  : 'border-amber-300 bg-amber-100/80 text-amber-950 hover:bg-amber-200'
              }`}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              <span>{muted ? 'Suara Bisu' : 'Suara Aktif'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8">
        {screen === 1 && (
          <div className="space-y-6">
            <section className="rounded-3xl border border-amber-200/80 bg-white p-6 sm:p-8 shadow-sm">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
                <div className="lg:col-span-7 flex flex-col justify-between space-y-5">
                  <div>
                    <p className="text-xs font-bold text-indigo-600">
                      Bahasa Indonesia · Fase C (SD) · Berbicara Teks Eksposisi
                    </p>
                    <h1 className="mt-1.5 text-3xl sm:text-4xl font-bold text-indigo-950 leading-tight">
                      Ayo Tampil Berbicara Bersama Owi!
                    </h1>
                    <p className="mt-2.5 text-base text-slate-700 leading-relaxed">
                      Halo, aku <strong>Owi</strong>! Hari ini kamu akan berlatih menyampaikan
                      pendapatmu secara runtut dengan suara lantang. Pilih topik favoritmu sendiri
                      dan kumpulkan bintang penghargaan!
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="kelasInput"
                        className="block text-xs font-bold text-slate-600 mb-1.5"
                      >
                        Kelas Kamu
                      </label>
                      <input
                        id="kelasInput"
                        type="text"
                        value={kelas}
                        onChange={(e) => setKelas(e.target.value)}
                        placeholder="Contoh: Kelas 5A"
                        className="w-full rounded-xl border-2 border-slate-200 bg-slate-50/50 px-4 py-3 text-base font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none transition-colors"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="namaInput"
                        className="block text-xs font-bold text-slate-600 mb-1.5"
                      >
                        Nama Lengkapmu
                      </label>
                      <input
                        id="namaInput"
                        type="text"
                        value={nama}
                        onChange={(e) => setNama(e.target.value)}
                        placeholder="Tulis namamu di sini"
                        className="w-full rounded-xl border-2 border-slate-200 bg-slate-50/50 px-4 py-3 text-base font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none transition-colors"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      disabled={!kelas.trim() || !nama.trim()}
                      onClick={() => {
                        audioEngine.playPop();
                        goToScreen(2);
                      }}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3.5 text-base font-bold text-white shadow-sm hover:bg-indigo-700 active:translate-y-0.5 disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>Mulai Misiku</span>
                      <ArrowRight className="h-5 w-5" />
                    </button>
                    <span className="text-xs font-medium text-slate-500">
                      {!kelas.trim() || !nama.trim()
                        ? 'Isi kelas dan namamu dulu ya.'
                        : `Siap tampil, ${nama.trim()}!`}
                    </span>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="h-full min-h-[240px] rounded-2xl overflow-hidden border border-amber-100 bg-amber-50 flex items-center justify-center">
                    {heroImgFailed ? (
                      <div className="p-6 text-center text-indigo-900 font-display text-xl font-bold">
                        Owi Siap Mendengarkanmu!
                      </div>
                    ) : (
                      <img
                        src="/src/assets/images/owi_hero_stage_1796038952814.jpg"
                        alt="Maskot burung hantu Owi berdiri di panggung kelas sambil memegang mikrofon"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgFailed(true)}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div>
                <h2 className="text-xl font-bold text-indigo-950">Apa yang Akan Kamu Pelajari?</h2>
                <p className="mt-1 text-sm sm:text-base text-slate-700 leading-relaxed">
                  Melalui kegiatan berbicara, kamu berlatih menyampaikan gagasan eksposisi lisan
                  dengan <strong>tesis</strong>, <strong>rangkaian argumen beralasan</strong>, dan{' '}
                  <strong>penegasan ulang</strong> memakai kalimat efektif dan bahasa baku.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {CRITERIA_LIST.map((item) => (
                  <div
                    key={item.num}
                    className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <div className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white tabular-nums">
                      {item.num}
                    </div>
                    <h3 className="mt-2.5 text-sm font-bold text-slate-900">{item.title}</h3>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {screen === 2 && (
          <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-indigo-600">
                  Halo, {nama}! · {kelas}
                </p>
                <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-indigo-950">
                  Pilih Topik Favoritmu
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Topik tidak dinilai—pilih yang paling seru untuk kamu ceritakan!
                </p>
              </div>
              <button
                type="button"
                onClick={handleRandomTopic}
                className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Shuffle className="h-4 w-4" />
                <span>Acak Ide Topik</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {TOPICS.map((topic) => {
                const isSelected = selectedTopicId === topic.id;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => {
                      audioEngine.playPop();
                      setSelectedTopicId(topic.id);
                    }}
                    className={`group text-left rounded-2xl border-2 p-5 transition-all cursor-pointer ${
                      isSelected
                        ? 'border-indigo-600 bg-indigo-50/70 shadow-sm -translate-y-0.5'
                        : `${topic.accentBorder} ${topic.accentBg} hover:border-indigo-300 hover:-translate-y-0.5`
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-4xl" aria-hidden="true">
                        {topic.emoji}
                      </span>
                      {isSelected && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Dipilih
                        </span>
                      )}
                    </div>
                    <div className="mt-3 text-lg font-bold text-slate-900 font-display">
                      {topic.nama}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{topic.petunjuk}</p>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  audioEngine.playPop();
                  setSelectedTopicId('custom');
                }}
                className={`text-left rounded-2xl border-2 p-5 transition-all cursor-pointer ${
                  selectedTopicId === 'custom'
                    ? 'border-indigo-600 bg-indigo-50/70 shadow-sm -translate-y-0.5'
                    : 'border-dashed border-slate-300 bg-slate-50 hover:border-indigo-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-4xl" aria-hidden="true">
                    ✏️
                  </span>
                  {selectedTopicId === 'custom' && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Dipilih
                    </span>
                  )}
                </div>
                <div className="mt-3 text-lg font-bold text-slate-900 font-display">
                  Topikku Sendiri
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  Tentukan topik bebas yang kamu sukai
                </p>
              </button>
            </div>

            {selectedTopicId === 'custom' && (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4">
                <label
                  htmlFor="customTopicInput"
                  className="block text-xs font-bold text-indigo-900 mb-1.5"
                >
                  Tulis judul topikmu sendiri (opsional):
                </label>
                <input
                  id="customTopicInput"
                  type="text"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="Contoh: Pentingnya Membaca Buku Cerita"
                  className="w-full rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  audioEngine.playPop();
                  goToScreen(1);
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Kembali</span>
              </button>
              <button
                type="button"
                disabled={!selectedTopicId}
                onClick={() => {
                  audioEngine.playPop();
                  goToScreen(3);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-base font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Lanjut ke Persiapan</span>
                <ArrowRight className="h-5 w-5" />
              </button>
            </div>
          </section>
        )}

        {screen === 3 && (
          <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
            <div>
              <p className="text-xs font-bold text-indigo-600">
                Persiapan Tampil · Topik: {topicDisplay}
              </p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-indigo-950">
                Peta Struktur Bicara Eksposisi
              </h1>
              <p className="mt-1 text-sm sm:text-base text-slate-700">
                Sampaikan pendapatmu tentang <strong>{topicDisplay}</strong> dengan urutan 4 bagian
                penting di bawah ini.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4">
                <div className="text-sm font-bold text-sky-900">1. Tesis (Pendapat Awal)</div>
                <p className="mt-1 text-sm text-slate-800">
                  “Menurut saya, ... sangat penting karena ...”
                </p>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <div className="text-sm font-bold text-amber-900">
                  2. Argumen Beralasan (2 Alasan)
                </div>
                <p className="mt-1 text-sm text-slate-800">
                  “Pertama, ... karena ... Selain itu, ... sehingga ...”
                </p>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <div className="text-sm font-bold text-emerald-900">
                  3. Penegasan Ulang (Penutup)
                </div>
                <p className="mt-1 text-sm text-slate-800">“Dengan demikian, marilah kita ...”</p>
              </div>
              <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4">
                <div className="text-sm font-bold text-orange-900">
                  4. Kalimat Efektif & Bahasa Baku
                </div>
                <p className="mt-1 text-sm text-slate-800">
                  Pakai kata baku: tidak, sudah, karena, tetapi (hindari gak, udah, tapi).
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
                  <BookOpen className="h-4 w-4 text-indigo-600" />
                  <span>Contoh Lengkap dari Owi untuk Topik “{topicDisplay}”</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playPop();
                    if (isSpeaking) {
                      audioEngine.stopSpeaking();
                    } else {
                      const fullText = `${activeExample.tesis} ${activeExample.argumen1} ${activeExample.argumen2} ${activeExample.penegasan}`;
                      audioEngine.speakIndonesian(fullText);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isSpeaking
                      ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700'
                      : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                  }`}
                >
                  {isSpeaking ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current" />
                      <span>Hentikan Suara Owi</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-4 w-4" />
                      <span>Dengarkan Contoh Owi</span>
                    </>
                  )}
                </button>
              </div>
              <div className="space-y-2 text-sm text-slate-800 leading-relaxed bg-white rounded-xl p-4 border border-indigo-100">
                <p>
                  <strong className="text-sky-700">Tesis:</strong> {activeExample.tesis}
                </p>
                <p>
                  <strong className="text-amber-700">Argumen 1:</strong> {activeExample.argumen1}
                </p>
                <p>
                  <strong className="text-amber-700">Argumen 2:</strong> {activeExample.argumen2}
                </p>
                <p>
                  <strong className="text-emerald-700">Penegasan:</strong>{' '}
                  {activeExample.penegasan}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  audioEngine.playPop();
                  goToScreen(2);
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Ganti Topik</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.playPop();
                  goToScreen(4);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3.5 text-base font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Mic className="h-5 w-5" />
                <span>Naik ke Panggung & Rekam</span>
              </button>
            </div>
          </section>
        )}

        {screen === 4 && (
          <section className="space-y-5">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <p className="text-xs font-bold text-indigo-600">
                    Panggung Gagasan · Topik: {topicDisplay}
                  </p>
                  <h1 className="mt-0.5 text-2xl font-bold text-indigo-950">
                    Waktunya Berbicara di Panggung!
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playPop();
                    goToScreen(3);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Lihat Petunjuk</span>
                </button>
              </div>
              <StageRecorder
                topicDisplay={topicDisplay}
                transcript={transcript}
                audioUrl={audioUrl}
                durationSeconds={durationSeconds}
                cueCards={baseCueCards}
                onTranscriptReady={(text, url, dur) => {
                  setTranscript(text);
                  setAudioUrl(url);
                  setDurationSeconds(dur);
                }}
                onResetRecording={() => {
                  setTranscript('');
                  setAudioUrl(null);
                  setDurationSeconds(0);
                }}
                onAssessClick={handleAssess}
                assessButtonLabel="Periksa Presentasiku"
              />
            </div>
          </section>
        )}

        {screen === 5 && (
          <section className="rounded-3xl border border-slate-200 bg-white p-8 sm:p-12 shadow-sm text-center space-y-6">
            <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-indigo-100 text-5xl animate-bounce">
              🦉
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-indigo-950">
                Owi Sedang Memeriksa Presentasimu…
              </h1>
              <p className="mt-1.5 text-base text-slate-600">
                Sebentar ya {nama}, Owi sedang menyalakan 5 lampu penilaianmu!
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4 py-2">
              {CRITERIA_LIST.map((item, idx) => {
                const isLit = idx < litCount;
                const status = pendingResult?.lamps[idx]?.status;
                return (
                  <div key={item.num} className="flex flex-col items-center gap-1.5 w-24">
                    <div
                      className={`flex h-14 w-14 items-center justify-center rounded-full text-xl font-bold transition-all duration-300 tabular-nums ${
                        isLit
                          ? status === 'ok'
                            ? 'bg-emerald-500 text-white scale-110 shadow-md'
                            : status === 'half'
                            ? 'bg-amber-400 text-white scale-105 shadow-md'
                            : 'bg-rose-400 text-white scale-100 shadow-md'
                          : 'bg-slate-200 text-slate-500 scale-95'
                      }`}
                    >
                      {item.num}
                    </div>
                    <span className="text-xs font-bold text-slate-700 text-center">
                      {item.title}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {screen === 6 && currentResult && (
          <div className="space-y-6">
            <AppreciationBanner result={currentResult} studentName={nama} />

            <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-indigo-950">Rincian 5 Lampu Penilaian</h2>
                  <p className="text-sm text-slate-600">
                    Percobaan ke-{attempts.length} · {currentResult.jumlahKata} kata · Durasi{' '}
                    <span className="tabular-nums">{currentResult.durasi}</span> detik
                  </p>
                </div>
                <div className="rounded-xl bg-indigo-50 border border-indigo-200 px-4 py-2 text-center">
                  <div className="text-xs font-bold text-indigo-700">Skor Total</div>
                  <div className="font-display text-2xl font-bold text-indigo-950 tabular-nums">
                    {currentResult.total.toFixed(1).replace('.0', '')} / 5
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {currentResult.lamps.map((lamp) => (
                  <div
                    key={lamp.key}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border p-4 ${
                      lamp.status === 'ok'
                        ? 'border-emerald-200 bg-emerald-50/60'
                        : lamp.status === 'half'
                        ? 'border-amber-200 bg-amber-50/60'
                        : 'border-rose-200 bg-rose-50/60'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white tabular-nums ${
                          lamp.status === 'ok'
                            ? 'bg-emerald-500'
                            : lamp.status === 'half'
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                        }`}
                      >
                        {lamp.index}
                      </div>
                      <div>
                        <div className="font-bold text-slate-900">{lamp.label}</div>
                        <p className="mt-0.5 text-sm text-slate-700">{lamp.detail}</p>
                      </div>
                    </div>
                    <div className="shrink-0">{renderStatusPill(lamp.status)}</div>
                  </div>
                ))}
              </div>

              <div className="pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <h3 className="text-sm font-bold text-slate-800">
                    Transkrip Berwarna Presentasimu
                  </h3>
                  <div className="flex flex-wrap gap-3 text-xs font-semibold text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-xs bg-sky-300" /> Tesis
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-xs bg-amber-300" /> Argumen
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-xs bg-emerald-300" /> Penegasan
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-xs bg-rose-300" /> Kata Tidak Baku
                    </span>
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-base leading-loose text-slate-900">
                  {currentResult.tokens.map((tok, idx) =>
                    tok.kind === 'thesis' ? (
                      <span
                        key={idx}
                        className="rounded bg-sky-200/80 px-1 py-0.5 font-semibold text-sky-950"
                      >
                        {tok.text}
                      </span>
                    ) : tok.kind === 'arg' ? (
                      <span
                        key={idx}
                        className="rounded bg-amber-200/80 px-1 py-0.5 font-semibold text-amber-950"
                      >
                        {tok.text}
                      </span>
                    ) : tok.kind === 'close' ? (
                      <span
                        key={idx}
                        className="rounded bg-emerald-200/80 px-1 py-0.5 font-semibold text-emerald-950"
                      >
                        {tok.text}
                      </span>
                    ) : tok.kind === 'bad' ? (
                      <span
                        key={idx}
                        title={`Saran baku: ${tok.suggestion}`}
                        className="rounded bg-rose-200 px-1 py-0.5 font-bold text-rose-950 underline decoration-rose-500 decoration-wavy"
                      >
                        {tok.text}
                      </span>
                    ) : (
                      <React.Fragment key={idx}>{tok.text}</React.Fragment>
                    )
                  )}
                </div>
              </div>
            </section>

            <RepairWorkshop
              lamps={currentResult.lamps}
              topicDisplay={topicDisplay}
              pinnedKeys={pinnedKeys}
              onTogglePin={togglePinKey}
              onStartRepair={() => {
                clearRecordedAudio();
                goToScreen(7);
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  audioEngine.playPop();
                  clearRecordedAudio();
                  goToScreen(7);
                }}
                className="inline-flex items-center gap-2 rounded-xl border-2 border-indigo-600 bg-white px-5 py-3 text-sm sm:text-base font-bold text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Rekam Lagi untuk Memperbaiki</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.playPop();
                  goToScreen(8);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm sm:text-base font-bold text-white shadow-sm hover:bg-indigo-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Lanjut ke Refleksi & Rekap</span>
                <ArrowRight className="h-5 w-5" />
              </button>
            </div>
          </div>
        )}

        {screen === 7 && (
          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-amber-700">
                  Latihan Perbaikan · Topik: {topicDisplay}
                </p>
                <h1 className="mt-0.5 text-2xl font-bold text-indigo-950">
                  Ayo Sempurnakan Presentasimu!
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Kartu contoh dari Bengkel Kalimat Owi sudah disiapkan di bawah ini untuk
                  membantumu.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  audioEngine.playPop();
                  goToScreen(6);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Kembali ke Hasil</span>
              </button>
            </div>
            <StageRecorder
              topicDisplay={topicDisplay}
              transcript={transcript}
              audioUrl={audioUrl}
              durationSeconds={durationSeconds}
              cueCards={repairCueCards}
              onTranscriptReady={(text, url, dur) => {
                setTranscript(text);
                setAudioUrl(url);
                setDurationSeconds(dur);
              }}
              onResetRecording={() => {
                setTranscript('');
                setAudioUrl(null);
                setDurationSeconds(0);
              }}
              onAssessClick={handleAssess}
              assessButtonLabel="Periksa Perbaikanku"
            />
          </section>
        )}

        {screen === 8 && bestResult && (
          <section className="print-card rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
            <div>
              <p className="text-xs font-bold text-indigo-600">Langkah Terakhir</p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-indigo-950">
                Refleksi & Rekap Hasilmu
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Hebat sekali, {nama}! Ceritakan perasaanmu lalu simpan laporan hasilmu untuk guru.
              </p>
            </div>

            <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-6 rounded-2xl bg-slate-50 border border-slate-200 p-5">
              <div>
                <p className="text-sm font-bold text-slate-800 mb-2.5">
                  1. Bagaimana rasanya berbicara di panggung hari ini?
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { v: 'Seru & Mudah', label: '😊 Seru & Mudah' },
                    { v: 'Cukuplah', label: '🙂 Cukuplah' },
                    { v: 'Menantang', label: '💪 Menantang' },
                  ].map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      onClick={() => {
                        audioEngine.playPop();
                        setFeeling(opt.v);
                      }}
                      className={`rounded-xl border-2 px-4 py-2 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        feeling === opt.v
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-sm font-bold text-slate-800 mb-2.5">
                  2. Bagian mana yang terasa paling menantang?
                </p>
                <div className="flex flex-wrap gap-2">
                  {['Tesis', 'Argumen', 'Penegasan', 'Bahasa Baku', 'Tidak Ada'].map((part) => (
                    <button
                      key={part}
                      type="button"
                      onClick={() => {
                        audioEngine.playPop();
                        setHardestPart(part);
                      }}
                      className={`rounded-xl border-2 px-3.5 py-2 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        hardestPart === part
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-200'
                      }`}
                    >
                      {part}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-lg font-bold text-indigo-950 mb-3">Laporan Capaian Terbaikmu</h2>
              <div className="overflow-hidden rounded-2xl border border-slate-200">
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="bg-slate-50 px-4 py-3 font-bold text-slate-600 w-44">
                        Kelas / Nama
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {kelas} · {nama}
                      </td>
                    </tr>
                    <tr>
                      <td className="bg-slate-50 px-4 py-3 font-bold text-slate-600">Topik</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{topicDisplay}</td>
                    </tr>
                    <tr>
                      <td className="bg-slate-50 px-4 py-3 font-bold text-slate-600">
                        Skor Terbaik
                      </td>
                      <td className="px-4 py-3 font-bold text-indigo-900 tabular-nums">
                        {bestResult.total.toFixed(1).replace('.0', '')} / 5 ({bestResult.metCount}{' '}
                        dari 5 indikator penuh)
                      </td>
                    </tr>
                    <tr>
                      <td className="bg-slate-50 px-4 py-3 font-bold text-slate-600">
                        Predikat Apresiasi
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-900">
                        {(REWARD_TIERS[bestResult.metCount] ?? REWARD_TIERS[0]).title}
                      </td>
                    </tr>
                    <tr>
                      <td className="bg-slate-50 px-4 py-3 font-bold text-slate-600">
                        Jumlah Percobaan
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900 tabular-nums">
                        {attempts.length} kali
                      </td>
                    </tr>
                    <tr>
                      <td className="bg-slate-50 px-4 py-3 font-bold text-slate-600">
                        Status Tuntas
                      </td>
                      <td className="px-4 py-3 font-bold">
                        {bestResult.total >= 3 ? (
                          <span className="text-emerald-700">✓ Tuntas</span>
                        ) : (
                          <span className="text-amber-700">⏳ Terus Berlatih</span>
                        )}
                      </td>
                    </tr>
                    <tr>
                      <td className="bg-slate-50 px-4 py-3 font-bold text-slate-600">
                        Transkrip Terbaik
                      </td>
                      <td className="px-4 py-3 text-slate-800 leading-relaxed">
                        {bestResult.transkrip}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="no-print flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playPop();
                    window.print();
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer className="h-4 w-4" />
                  <span>Cetak / Simpan PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyReport}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ClipboardCopy className="h-4 w-4" />
                  <span>Salin Hasil untuk Guru</span>
                </button>
              </div>
              <button
                type="button"
                disabled={!feeling || !hardestPart}
                onClick={() => {
                  audioEngine.unlockAudioFromGesture();
                  audioEngine.playChampionAnthem();
                  goToScreen(9);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-base font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trophy className="h-5 w-5" />
                <span>Selesaikan Misiku</span>
              </button>
            </div>
          </section>
        )}

        {screen === 9 && bestResult && (
          <section className="relative overflow-hidden rounded-3xl border-2 border-amber-300 bg-white p-8 sm:p-10 shadow-sm text-center space-y-5">
            <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
              {[
                'bg-amber-400',
                'bg-emerald-400',
                'bg-sky-400',
                'bg-rose-400',
                'bg-violet-400',
              ].map((colorClass, idx) => (
                <React.Fragment key={idx}>
                  <span
                    className={`confetti-piece absolute top-0 h-3 w-3 rounded-sm ${colorClass}`}
                    style={{ left: `${8 + idx * 19}%`, animationDelay: `${idx * 0.3}s` }}
                  />
                  <span
                    className={`confetti-piece absolute top-0 h-2.5 w-2.5 rounded-full ${colorClass}`}
                    style={{ left: `${16 + idx * 18}%`, animationDelay: `${0.6 + idx * 0.25}s` }}
                  />
                </React.Fragment>
              ))}
            </div>

            {(() => {
              const tier = REWARD_TIERS[bestResult.metCount] ?? REWARD_TIERS[0];
              return (
                <div className="relative z-10 space-y-5">
                  <div className="mx-auto w-48 h-48 rounded-3xl overflow-hidden border-2 border-amber-200 bg-amber-50 shadow-md">
                    {tier.imagePath ? (
                      <img
                        src={tier.imagePath}
                        alt={tier.imageAlt}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover animate-float-slow"
                      />
                    ) : (
                      <div className="h-full w-full flex items-center justify-center text-6xl">
                        🦉
                      </div>
                    )}
                  </div>

                  <div className="flex justify-center gap-1.5">
                    {Array.from({ length: 5 }).map((_, idx) => (
                      <Star
                        key={idx}
                        className={`h-7 w-7 ${
                          idx < tier.starsCount
                            ? 'fill-amber-400 text-amber-500'
                            : 'fill-slate-100 text-slate-300'
                        }`}
                      />
                    ))}
                  </div>

                  <div>
                    <h1 className="text-3xl sm:text-4xl font-bold text-indigo-950">
                      Juara Panggung! Selamat, {nama}!
                    </h1>
                    <p className="mt-1 text-lg font-bold text-indigo-700">{tier.title}</p>
                    <p className="mt-2 mx-auto max-w-xl text-base text-slate-600">
                      Kamu telah menyelesaikan misi berbicara teks eksposisi untuk topik{' '}
                      <strong>{topicDisplay}</strong> dengan skor terbaik{' '}
                      <strong className="tabular-nums">
                        {bestResult.total.toFixed(1).replace('.0', '')} / 5
                      </strong>
                      .
                    </p>
                  </div>

                  {anthemPlaying && (
                    <div className="inline-flex items-center gap-2.5 rounded-xl bg-amber-100/90 border border-amber-300 px-4 py-2 text-xs font-bold text-amber-950">
                      <Music className="h-4 w-4 text-amber-700 animate-bounce" />
                      <span>Lagu Kemenangan Juara sedang berkumandang!</span>
                    </div>
                  )}

                  <div className="flex flex-wrap justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (anthemPlaying) {
                          audioEngine.stopChampionAnthem();
                        } else {
                          audioEngine.unlockAudioFromGesture();
                          audioEngine.playChampionAnthem();
                        }
                      }}
                      className={`inline-flex items-center gap-2 rounded-xl border px-5 py-3 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        anthemPlaying
                          ? 'border-rose-300 bg-rose-50 text-rose-900 hover:bg-rose-100'
                          : 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                      }`}
                    >
                      {anthemPlaying ? (
                        <>
                          <Square className="h-4 w-4 fill-current text-rose-600" />
                          <span>Hentikan Lagu Juara</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4 text-amber-600" />
                          <span>Putar Lagu Kemenangan Juara</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handlePlayAgain}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-base font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="h-5 w-5" />
                      <span>Main Lagi (Topik Baru)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.stopChampionAnthem();
                        audioEngine.playPop();
                        goToScreen(10);
                      }}
                      className="inline-flex items-center gap-2 rounded-xl border-2 border-amber-400 bg-amber-300 px-6 py-3 text-base font-bold text-[#1c1340] shadow-sm hover:bg-amber-200 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Award className="h-5 w-5" />
                      <span>Selesai · Halaman Penutup</span>
                      <ArrowRight className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              );
            })()}
          </section>
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="no-print fixed bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
