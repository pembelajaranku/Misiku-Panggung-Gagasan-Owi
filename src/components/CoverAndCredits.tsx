import React, { useState } from 'react';
import { TEAM_CARD_TONES, TEAM_MEMBERS } from '../data/topics';

export const CoverPage: React.FC<{ onStart: () => void }> = ({ onStart }) => {
  const [downloadingHtml, setDownloadingHtml] = useState(false);

  const handleDownloadHtml = async () => {
    if (downloadingHtml) return;
    setDownloadingHtml(true);
    try {
      const res = await fetch('/api/download-html');
      if (!res.ok) throw new Error('Download unavailable');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Misiku-Panggung-Gagasan.html';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch {
      window.location.assign('/api/download-html');
    } finally {
      setDownloadingHtml(false);
    }
  };
  return (
    <section
      aria-label="Halaman Cover"
      className="relative min-h-screen w-full overflow-hidden flex items-center justify-center px-4 py-8 sm:px-6 text-[#2B2240]"
      style={{
        background: 'linear-gradient(160deg, #f3ecfa 0%, #eef7f2 52%, #fffbf2 100%)',
      }}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="absolute -top-28 left-1/2 -translate-x-1/2 w-[min(880px,120vw)] h-[480px] blur-md"
          style={{
            background:
              'radial-gradient(ellipse at top, rgba(249,224,135,0.45) 0%, rgba(247,184,134,0.18) 45%, transparent 75%)',
          }}
        />
        <div
          className="absolute -bottom-24 left-1/2 -translate-x-1/2 w-[140%] h-48 rounded-[50%] border-t-2 border-[#8b6bb8]/20"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(232,223,245,0.7) 0%, rgba(200,230,217,0.45) 55%, transparent 80%)',
          }}
        />
        <span className="absolute top-[10%] left-[8%] text-xl opacity-80 animate-pulse">⭐</span>
        <span className="absolute top-[18%] right-[10%] text-2xl opacity-80 animate-pulse">⭐</span>
        <span className="absolute bottom-[20%] left-[10%] text-lg opacity-70 animate-pulse">✨</span>
        <span className="absolute bottom-[18%] right-[12%] text-2xl opacity-45 animate-float-slow">
          💬
        </span>
        <span className="absolute top-[25%] left-[12%] text-2xl opacity-45 animate-float-slow">
          🎤
        </span>
      </div>

      <div className="relative z-10 w-full max-w-3xl rounded-[30px] border-2 border-[#8b6bb8]/25 bg-[#fffdf9]/95 px-6 py-9 sm:px-12 sm:py-11 text-center shadow-xl">
        <div className="mx-auto mb-4 max-w-[230px]" aria-hidden="true">
          <svg viewBox="0 0 260 140" className="w-full h-auto drop-shadow-sm">
            <polygon points="130,6 45,126 215,126" fill="rgba(249,224,135,0.35)" />
            <rect
              x="20"
              y="28"
              width="64"
              height="36"
              rx="14"
              fill="#f9e9a8"
              stroke="#e6c86e"
              strokeWidth="2"
            />
            <polygon points="48,64 60,64 46,74" fill="#f9e9a8" />
            <circle cx="38" cy="46" r="4" fill="#7455a8" />
            <circle cx="52" cy="46" r="4" fill="#7455a8" />
            <circle cx="66" cy="46" r="4" fill="#7455a8" />
            <rect
              x="176"
              y="22"
              width="64"
              height="36"
              rx="14"
              fill="#f7c9a3"
              stroke="#e5a673"
              strokeWidth="2"
            />
            <polygon points="196,58 208,58 212,68" fill="#f7c9a3" />
            <path d="M192 40 L224 40" stroke="#2b2240" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M198 48 L218 48" stroke="#5c4d73" strokeWidth="3" strokeLinecap="round" />
            <rect x="86" y="108" width="88" height="20" rx="10" fill="#b79ed6" />
            <rect x="96" y="116" width="68" height="12" rx="6" fill="#7455a8" />
            <rect x="127" y="64" width="6" height="46" rx="3" fill="#8b6bb8" />
            <rect
              x="115"
              y="22"
              width="30"
              height="42"
              rx="15"
              fill="#ffffff"
              stroke="#8b6bb8"
              strokeWidth="3.5"
            />
            <line x1="121" y1="34" x2="139" y2="34" stroke="#b79ed6" strokeWidth="3" strokeLinecap="round" />
            <line x1="121" y1="42" x2="139" y2="42" stroke="#b79ed6" strokeWidth="3" strokeLinecap="round" />
            <line x1="121" y1="50" x2="139" y2="50" stroke="#b79ed6" strokeWidth="3" strokeLinecap="round" />
          </svg>
        </div>

        <p className="text-xs sm:text-sm font-bold tracking-wider text-[#7455a8] mb-2.5">
          TUGAS PROYEK PEMBELAJARAN BAHASA INDONESIA DI SD
        </p>
        <h1 className="font-display text-4xl sm:text-6xl font-bold leading-[1.1] tracking-wide mb-6 bg-gradient-to-br from-[#5d3f94] via-[#8b6bb8] to-[#e07b42] bg-clip-text text-transparent">
          MISIKU: PANGGUNG GAGASAN
        </h1>

        <div className="mx-auto mb-7 max-w-xl rounded-2xl border border-[#8b6bb8]/25 bg-gradient-to-br from-[#f6f1fc] to-[#fdf6ea] px-5 py-4 space-y-2.5">
          <div>
            <div className="text-xs font-bold text-[#7455a8]">Mata Kuliah</div>
            <div className="text-sm sm:text-base font-semibold text-[#2B2240]">
              PEMBELAJARAN BAHASA INDONESIA DI SD
            </div>
          </div>
          <div className="h-px bg-[#8b6bb8]/15" />
          <div>
            <div className="text-xs font-bold text-[#7455a8]">Dosen Pengampu</div>
            <div className="text-sm sm:text-base font-semibold text-[#2B2240]">
              DRS. DADAN DJUANDA, M.PD.
            </div>
          </div>
          <div className="h-px bg-[#8b6bb8]/15" />
          <div>
            <div className="text-xs font-bold text-[#7455a8]">Universitas</div>
            <div className="text-sm sm:text-base font-semibold text-[#2B2240]">
              UNIVERSITAS PENDIDIKAN INDONESIA KAMPUS DI SUMEDANG
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={onStart}
            className="inline-flex items-center justify-center gap-3 rounded-full border-[3px] border-white bg-gradient-to-br from-[#ffe89e] to-[#f7b886] px-12 py-4 font-display text-xl sm:text-2xl font-bold tracking-wider text-[#2B2240] shadow-lg hover:scale-105 hover:brightness-105 active:scale-95 transition-all cursor-pointer"
          >
            <span aria-hidden="true">🎤</span>
            <span>MULAI</span>
          </button>

          {typeof window !== 'undefined' &&
            window.location.protocol !== 'file:' &&
            !(window as unknown as { __MISIKU_STANDALONE__?: boolean }).__MISIKU_STANDALONE__ && (
              <button
                type="button"
                onClick={() => void handleDownloadHtml()}
                disabled={downloadingHtml}
                className="inline-flex items-center gap-2 rounded-xl border border-[#8b6bb8]/30 bg-white/85 px-4 py-2 text-xs sm:text-sm font-bold text-[#5d3f94] hover:bg-[#f6f1fc] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <span aria-hidden="true">⬇️</span>
                <span>
                  {downloadingHtml ? 'Menyiapkan File HTML...' : 'Unduh Versi HTML (.html)'}
                </span>
              </button>
            )}
        </div>
      </div>
    </section>
  );
};

export const BackCoverPage: React.FC<{ onBackToCover: () => void }> = ({ onBackToCover }) => {
  return (
    <section
      aria-label="Halaman Belakang Penutup"
      className="relative min-h-screen w-full overflow-hidden flex items-center justify-center px-4 py-8 sm:px-6 text-[#2B2240]"
      style={{
        background: 'linear-gradient(160deg, #f3ecfa 0%, #eef7f2 52%, #fffbf2 100%)',
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-y-0 left-0 w-6 sm:w-16 md:w-20 border-r-4 border-[#f9e087] shadow-lg z-20"
        style={{
          background:
            'repeating-linear-gradient(90deg, #e5a9bc 0px, #e5a9bc 16px, #cf8ca1 26px, #e5a9bc 36px)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-y-0 right-0 w-6 sm:w-16 md:w-20 border-l-4 border-[#f9e087] shadow-lg z-20"
        style={{
          background:
            'repeating-linear-gradient(-90deg, #e5a9bc 0px, #e5a9bc 16px, #cf8ca1 26px, #e5a9bc 36px)',
        }}
      />

      <div className="relative z-10 w-full max-w-3xl rounded-[30px] border-2 border-[#8b6bb8]/25 bg-[#fffdf9]/95 px-6 py-8 sm:px-12 sm:py-10 text-center shadow-xl">
        <div className="mb-5">
          <div className="text-3xl sm:text-4xl mb-2 animate-bounce" aria-hidden="true">
            👏 ⭐ 👏
          </div>
          <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#7455a8] tracking-wide">
            DIBUAT OLEH: KELOMPOK 5
          </h2>
        </div>

        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 my-6 text-left">
          {TEAM_MEMBERS.map((member, idx) => (
            <li
              key={member}
              className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${TEAM_CARD_TONES[idx]}`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#ffe89e] to-[#f7b886] font-display text-sm font-bold text-[#2B2240] tabular-nums">
                {idx + 1}
              </span>
              <span className="text-sm font-semibold text-[#2B2240]">{member}</span>
            </li>
          ))}
        </ul>

        <div className="mb-6 rounded-2xl border border-[#e6a935]/40 bg-[#fef7db] px-5 py-4 text-sm sm:text-base font-medium text-[#2B2240] leading-relaxed">
          Terima kasih kepada Bapak Drs. Dadan Djuanda, M.Pd. selaku dosen pengampu atas bimbingan
          dan arahannya.
        </div>

        <button
          type="button"
          onClick={onBackToCover}
          className="inline-flex items-center justify-center gap-2.5 rounded-full border-2 border-[#b79ed6] bg-[#7455a8] px-8 py-3.5 font-display text-base sm:text-lg font-bold tracking-wide text-white shadow-md hover:bg-[#5f4291] hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer"
        >
          <span aria-hidden="true">⬅️</span>
          <span>KEMBALI KE COVER</span>
        </button>

        <footer className="mt-6 pt-4 border-t border-[#8b6bb8]/20 space-y-1">
          <div className="font-display text-base sm:text-lg font-bold text-[#7455a8]">
            MISIKU: PANGGUNG GAGASAN
          </div>
          <div className="text-xs sm:text-sm font-medium text-[#5c4d73]">
            Universitas Pendidikan Indonesia Kampus di Sumedang
          </div>
        </footer>
      </div>
    </section>
  );
};
