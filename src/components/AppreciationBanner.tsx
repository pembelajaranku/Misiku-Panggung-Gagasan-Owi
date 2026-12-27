import {
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Music,
  Sparkles,
  Square,
  Star,
  Volume2,
  Wrench,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { REWARD_TIERS } from '../data/topics';
import type { AssessmentResult, LampResult } from '../utils/assessment';
import { audioEngine } from '../utils/audioEngine';

const CONFETTI_COLORS = [
  'bg-amber-400',
  'bg-emerald-400',
  'bg-sky-400',
  'bg-rose-400',
  'bg-violet-400',
];

export const AppreciationBanner: React.FC<{
  result: AssessmentResult;
  studentName: string;
}> = ({ result, studentName }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const tier = REWARD_TIERS[result.metCount] ?? REWARD_TIERS[0];
  const passedLamps = result.lamps.filter((lamp) => lamp.status === 'ok');

  useEffect(() => {
    return audioEngine.subscribeSpeech(setIsSpeaking);
  }, []);

  useEffect(() => {
    setImgFailed(false);
    const timer = window.setTimeout(() => {
      audioEngine.playAppreciationMelody(result.metCount);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [result]);

  const handleSpeakPraise = () => {
    if (isSpeaking) {
      audioEngine.stopSpeaking();
      return;
    }
    audioEngine.unlockAudioFromGesture();
    const praiseText =
      result.metCount > 0
        ? `Hore ${studentName}! ${tier.title}! Kamu berhasil memenuhi ${result.metCount} dari 5 indikator! ${tier.cheerfulMessage}`
        : `Semangat ${studentName}! ${tier.cheerfulMessage}`;

    // Start speech fetch & unlock synchronously inside gesture while delaying playback by 750ms after melody
    audioEngine.playAppreciationMelody(result.metCount);
    audioEngine.speakIndonesian(praiseText, { delayMs: 750 });
  };

  return (
    <div className={`relative overflow-hidden rounded-3xl border-2 p-6 ${tier.bannerBg} shadow-sm`}>
      {tier.hasConfetti && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {Array.from({ length: 14 }).map((_, idx) => (
            <span
              key={idx}
              className={`confetti-piece absolute top-0 h-2.5 w-2.5 rounded-sm ${
                CONFETTI_COLORS[idx % CONFETTI_COLORS.length]
              }`}
              style={{
                left: `${6 + ((idx * 7) % 88)}%`,
                animationDelay: `${(idx % 5) * 0.35}s`,
              }}
            />
          ))}
        </div>
      )}

      <div className="relative z-10 flex flex-col md:flex-row items-center gap-6">
        <div className="w-40 h-40 sm:w-44 sm:h-44 shrink-0 rounded-2xl bg-white/90 border border-white shadow-md overflow-hidden flex items-center justify-center">
          {tier.imagePath && !imgFailed ? (
            <img
              src={tier.imagePath}
              alt={tier.imageAlt}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover animate-float-slow"
            />
          ) : (
            <svg
              viewBox="0 0 160 160"
              className="h-full w-full p-2 animate-float-slow"
              role="img"
              aria-label={tier.imageAlt}
            >
              <rect width="160" height="160" rx="24" fill="#FEF3C7" />
              <circle cx="80" cy="84" r="46" fill="#7C5AC2" />
              <ellipse cx="80" cy="96" rx="30" ry="30" fill="#EDE9FE" />
              <circle cx="64" cy="70" r="11" fill="#FFFFFF" />
              <circle cx="96" cy="70" r="11" fill="#FFFFFF" />
              <circle cx="65" cy="70" r="5" fill="#1E1B4B" />
              <circle cx="95" cy="70" r="5" fill="#1E1B4B" />
              <polygon points="75,78 85,78 80,87" fill="#F59E0B" />
              <path d="M35 84 Q24 98 40 108" stroke="#6D48B6" strokeWidth="10" strokeLinecap="round" fill="none" />
              <path d="M125 84 Q136 98 120 108" stroke="#6D48B6" strokeWidth="10" strokeLinecap="round" fill="none" />
              <circle cx="126" cy="50" r="14" fill="#FDE68A" />
              <path d="M126 38 L126 62 M114 50 L138 50" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
            </svg>
          )}
        </div>

        <div className="flex-1 text-center md:text-left">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-1.5 mb-2">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Star
                key={idx}
                className={`h-6 w-6 transition-transform ${
                  idx < tier.starsCount
                    ? 'fill-amber-400 text-amber-500 scale-105'
                    : 'fill-white/60 text-slate-300'
                }`}
              />
            ))}
            <span className="ml-2 text-sm font-bold text-slate-600 tabular-nums">
              {result.metCount}/5 Indikator Penuh · Skor {result.total.toFixed(1).replace('.0', '')} / 5
            </span>
          </div>

          <h3 className={`text-2xl sm:text-3xl font-bold ${tier.accentColor}`}>{tier.title}</h3>
          <p className="mt-0.5 text-sm font-bold text-slate-700">{tier.subtitle}</p>
          <p className="mt-2.5 text-base leading-relaxed text-slate-800">{tier.cheerfulMessage}</p>

          {passedLamps.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-center md:justify-start gap-2">
              {passedLamps.map((lamp) => (
                <span
                  key={lamp.key}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/90 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800 shadow-xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{lamp.label}</span>
                </span>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-center md:justify-start gap-2.5">
            <button
              type="button"
              onClick={() => {
                audioEngine.unlockAudioFromGesture();
                audioEngine.playAppreciationMelody(result.metCount);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-bold text-slate-800 border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Music className="h-4 w-4 text-indigo-600" />
              <span>Putar Musik Apresiasi</span>
            </button>

            <button
              type="button"
              onClick={handleSpeakPraise}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isSpeaking ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'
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
                  <span>Dengar Pujian Owi</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const RepairWorkshop: React.FC<{
  lamps: LampResult[];
  topicDisplay: string;
  pinnedKeys: string[];
  onTogglePin: (key: string) => void;
  onStartRepair: () => void;
}> = ({ lamps, topicDisplay, pinnedKeys, onTogglePin, onStartRepair }) => {
  const toRepair = lamps.filter((lamp) => lamp.status !== 'ok');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    return audioEngine.subscribeSpeech(setIsSpeaking);
  }, []);

  if (toRepair.length === 0) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
        <div className="inline-flex items-center gap-2 text-lg font-bold text-emerald-900">
          <Sparkles className="h-5 w-5 text-emerald-600" />
          <span>Semua 5 Kriteria Sudah Terpenuhi dengan Sangat Baik!</span>
        </div>
        <p className="mt-1 text-sm text-emerald-800">
          Kamu bisa langsung lanjut ke halaman Refleksi atau mencoba topik baru lainnya.
        </p>
      </div>
    );
  }

  const activeIdx = Math.min(selectedIdx, toRepair.length - 1);
  const activeLamp = toRepair[activeIdx];
  const isPinned = pinnedKeys.includes(activeLamp.key);

  return (
    <div className="rounded-3xl border-2 border-amber-200 bg-amber-50/70 p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-lg font-bold text-amber-950 font-display">
            <Wrench className="h-5 w-5 text-amber-600" />
            <span>Bengkel Kalimat Owi — Panduan Langkah demi Langkah</span>
          </div>
          <p className="mt-0.5 text-sm text-amber-900">
            Ada {toRepair.length} bagian yang bisa kita perbaiki bersama untuk topik{' '}
            <strong>{topicDisplay}</strong>. Pilih satu per satu ya!
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {toRepair.map((lamp, idx) => (
          <button
            key={lamp.key}
            type="button"
            onClick={() => {
              audioEngine.playPop();
              setSelectedIdx(idx);
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              idx === activeIdx
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-amber-200 hover:bg-amber-100'
            }`}
          >
            <span>
              {lamp.status === 'half' ? '◎ Hampir:' : '✕ Perbaiki:'} {lamp.label}
            </span>
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-amber-200 bg-white p-5 space-y-4">
        <div className="rounded-xl bg-rose-50/80 border border-rose-200 p-3.5">
          <div className="text-xs font-bold text-rose-800">Apa yang perlu diperbaiki?</div>
          <p className="mt-1 text-sm font-semibold text-slate-900">{activeLamp.detail}</p>
        </div>

        {activeLamp.kataPerbaikan.length > 0 && (
          <div className="rounded-xl bg-orange-50 border border-orange-200 p-4">
            <div className="text-xs font-bold text-orange-900 mb-2">
              Daftar Kata yang Perlu Diganti:
            </div>
            <div className="flex flex-wrap gap-2">
              {activeLamp.kataPerbaikan.map((item, idx) => (
                <div
                  key={idx}
                  className="inline-flex items-center gap-2 rounded-lg bg-white border border-orange-200 px-3 py-1.5 text-sm"
                >
                  <span className="font-bold text-rose-600 line-through">{item.wrong}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                  <span className="font-bold text-emerald-700">{item.correct}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="text-xs font-bold text-slate-500 mb-2">Ikuti 3 Langkah Mudah Ini:</div>
          <ul className="space-y-2">
            {activeLamp.scaffoldingSteps.map((step, idx) => (
              <li
                key={idx}
                className="rounded-xl bg-slate-50 border border-slate-100 px-3.5 py-2.5 text-sm font-medium text-slate-800"
              >
                {step}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-bold text-indigo-900">
              Contoh Kalimat Bagus untuk Topik “{topicDisplay}”:
            </span>
            <button
              type="button"
              onClick={() => {
                audioEngine.playPop();
                if (isSpeaking) {
                  audioEngine.stopSpeaking();
                } else {
                  audioEngine.speakIndonesian(activeLamp.contohKalimat);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSpeaking ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current text-rose-600" />
                  <span>Hentikan Suara</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Dengarkan Contoh</span>
                </>
              )}
            </button>
          </div>
          <p className="text-sm sm:text-base font-semibold text-indigo-950 leading-relaxed">
            “{activeLamp.contohKalimat}”
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              audioEngine.playPop();
              onTogglePin(activeLamp.key);
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isPinned
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {isPinned ? (
              <BookmarkCheck className="h-4 w-4 text-emerald-600" />
            ) : (
              <Bookmark className="h-4 w-4 text-slate-400" />
            )}
            <span>
              {isPinned ? 'Tersimpan di Kartu Latihan' : 'Simpan Contoh ke Kartu Latihan'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              audioEngine.playPop();
              onStartRepair();
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Latihan & Rekam Perbaikan Sekarang</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
