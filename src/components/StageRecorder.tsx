import {
  AlertCircle,
  BookOpen,
  Mic,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  audioEngine,
  detectAudioMimeFromBlob,
  encodeWavBlob,
  getSupportedRecordingMimeType,
  isMobileDevice,
  isWebKitSafari,
  normalizePlaybackMimeType,
} from '../utils/audioEngine';

export interface CueCard {
  title: string;
  prompt: string;
  toneClass: string;
}

interface StageRecorderProps {
  topicDisplay: string;
  transcript: string;
  audioUrl: string | null;
  durationSeconds: number;
  cueCards: CueCard[];
  onTranscriptReady: (transcript: string, audioUrl: string, durationSeconds: number) => void;
  onResetRecording: () => void;
  onAssessClick: () => void;
  assessButtonLabel?: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Gagal membaca berkas audio.'));
        return;
      }
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca rekaman audio.'));
    reader.readAsDataURL(blob);
  });
}

export const StageRecorder: React.FC<StageRecorderProps> = ({
  topicDisplay,
  transcript,
  audioUrl,
  durationSeconds,
  cueCards,
  onTranscriptReady,
  onResetRecording,
  onAssessClick,
  assessButtonLabel = 'Periksa Presentasiku',
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [elapsed, setElapsed] = useState(durationSeconds);
  const [statusMessage, setStatusMessage] = useState(
    'Tekan tombol merah, lalu berbicaralah dengan suara yang jelas!'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [audioPlayError, setAudioPlayError] = useState<string | null>(null);
  const [allowManualFallback, setAllowManualFallback] = useState(false);
  const [showCueCards, setShowCueCards] = useState(true);
  const [bars, setBars] = useState<number[]>(() => Array(18).fill(12));

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const pcmSampleRateRef = useRef<number>(44100);
  const processorNodeRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const blobRef = useRef<Blob | null>(null);
  const audioUrlRef = useRef<string | null>(audioUrl);
  const timerRef = useRef<number | null>(null);
  const elapsedRef = useRef(durationSeconds);
  const finalSpeechRef = useRef('');
  const interimSpeechRef = useRef('');
  const rafRef = useRef<number | null>(null);
  const stopTimeoutRef = useRef<number | null>(null);
  const fallbackSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const recordingFlagRef = useRef(false);
  const stoppingFlagRef = useRef(false);
  const finalizedSessionRef = useRef(0);
  const [isFallbackPlaying, setIsFallbackPlaying] = useState(false);

  useEffect(() => {
    setElapsed(durationSeconds);
    elapsedRef.current = durationSeconds;
  }, [durationSeconds]);

  useEffect(() => {
    audioUrlRef.current = audioUrl;
  }, [audioUrl]);

  const stopFallbackAudioPlayback = () => {
    if (fallbackSourceRef.current) {
      try {
        fallbackSourceRef.current.onended = null;
        fallbackSourceRef.current.stop();
        fallbackSourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      fallbackSourceRef.current = null;
    }
    setIsFallbackPlaying(false);
  };

  const stopAudioMonitor = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (processorNodeRef.current) {
      try {
        processorNodeRef.current.disconnect();
        processorNodeRef.current.onaudioprocess = null;
      } catch {
        // Ignore
      }
      processorNodeRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      sourceNodeRef.current = null;
    }
    setBars(Array(18).fill(12));
  };

  const releaseMediaStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      });
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      recordingFlagRef.current = false;
      stopFallbackAudioPlayback();
      stopAudioMonitor();
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
      if (stopTimeoutRef.current !== null) {
        window.clearTimeout(stopTimeoutRef.current);
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.onstop = null;
          recorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      releaseMediaStream();
      audioEngine.setAudioSessionMode('playback');
    };
  }, []);

  const transcribeBlob = async (blob: Blob, url: string, dur: number) => {
    setIsTranscribing(true);
    setErrorMessage(null);
    setAudioPlayError(null);
    setAllowManualFallback(false);
    setStatusMessage('Owi sedang mendengarkan rekamanmu dan menuliskan transkripnya...');

    const liveFallback = (finalSpeechRef.current + ' ' + interimSpeechRef.current).trim();
    const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';

    if (isFileProtocol) {
      if (liveFallback) {
        onTranscriptReady(liveFallback, url, dur);
        setStatusMessage('Rekaman tersimpan & transkrip langsung siap diperiksa!');
      } else {
        setAllowManualFallback(true);
        setStatusMessage(
          'Rekaman suara tersimpan! Pada mode file offline, kamu bisa menuliskan ringkasan ucapanmu di bawah untuk diperiksa.'
        );
      }
      setIsTranscribing(false);
      return;
    }

    try {
      const audioBase64 = await blobToBase64(blob);
      const mimeType = blob.type || 'audio/webm';

      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, mimeType }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        transcript?: string;
        error?: string;
      };

      if (!res.ok) {
        if (liveFallback) {
          onTranscriptReady(liveFallback, url, dur);
          setStatusMessage('Transkrip langsung dari mikrofon siap diperiksa!');
          setErrorMessage(null);
        } else {
          setAllowManualFallback(true);
          setErrorMessage(
            res.status === 404 || res.status === 405
              ? 'Mode HTML statis aktif (tanpa server transkripsi). Kamu tetap bisa mendengarkan rekaman suaramu dan mengetikkan teks ucapanmu di bawah untuk diperiksa.'
              : data?.error || 'Gagal mentranskripsi audio. Kamu juga bisa menuliskan transkrip secara manual di bawah.'
          );
          setStatusMessage('Rekaman tersimpan — silakan ketik atau perbaiki transkrip di bawah.');
        }
        return;
      }

      const finalTranscript =
        (typeof data.transcript === 'string' ? data.transcript.trim() : '') || liveFallback;

      if (!finalTranscript) {
        setAllowManualFallback(true);
        setErrorMessage(
          'Owi belum mendengar suara dengan jelas pada rekaman ini. Kamu bisa rekam ulang lebih dekat ke mikrofon, atau ketikkan ucapanmu di bawah.'
        );
        setStatusMessage('Rekaman selesai, belum ada ucapan terdengar — silakan rekam ulang atau ketik.');
        onTranscriptReady('', url, dur);
        return;
      }

      onTranscriptReady(finalTranscript, url, dur);
      setStatusMessage(
        'Hore! Suaramu berhasil direkam dan ditranskripsi. Dengarkan ulang lalu periksa!'
      );
    } catch {
      if (liveFallback) {
        onTranscriptReady(liveFallback, url, dur);
        setStatusMessage('Transkrip langsung dari mikrofon siap diperiksa!');
        setErrorMessage(null);
      } else {
        setAllowManualFallback(true);
        setErrorMessage(
          "Tidak dapat terhubung ke layanan transkripsi otomatis. Kamu bisa klik 'Transkripsi Ulang Audio' atau ketik ucapanmu di kolom bawah."
        );
        setStatusMessage('Rekaman tersimpan — silakan lengkapi transkrip di bawah.');
      }
    } finally {
      setIsTranscribing(false);
    }
  };

  const finalizeRecordingBlob = async (rawBlob: Blob | null, dur: number, sessionId: number) => {
    if (finalizedSessionRef.current >= sessionId) return;
    finalizedSessionRef.current = sessionId;

    if (stopTimeoutRef.current !== null) {
      window.clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }

    let finalBlob = rawBlob;

    // Fallback to WAV if MediaRecorder returned empty blob or was unavailable
    if ((!finalBlob || finalBlob.size < 64) && pcmChunksRef.current.length > 0) {
      finalBlob = encodeWavBlob(pcmChunksRef.current, pcmSampleRateRef.current);
    }
    pcmChunksRef.current = [];

    stopAudioMonitor();
    releaseMediaStream();
    audioEngine.setAudioSessionMode('playback');
    stoppingFlagRef.current = false;

    if (!finalBlob || finalBlob.size < 32) {
      setErrorMessage(
        'Rekaman suara belum tertangkap oleh mikrofon perangkatmu. Pastikan mikrofon tidak dipakai aplikasi lain, lalu coba lagi.'
      );
      setStatusMessage('Rekaman kosong.');
      return;
    }

    const detectedMime = await detectAudioMimeFromBlob(
      finalBlob,
      finalBlob.type || (isWebKitSafari() ? 'audio/mp4' : 'audio/webm')
    );
    if (finalBlob.type !== detectedMime) {
      finalBlob = new Blob([finalBlob], { type: detectedMime });
    }

    blobRef.current = finalBlob;
    if (audioUrlRef.current && audioUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(audioUrlRef.current);
    }
    const url = URL.createObjectURL(finalBlob);
    audioUrlRef.current = url;
    await transcribeBlob(finalBlob, url, dur);
  };

  const startRecording = async () => {
    if (recordingFlagRef.current || isTranscribing || stoppingFlagRef.current) return;

    audioEngine.unlockAudioFromGesture();
    audioEngine.stopSpeaking();
    audioEngine.stopChampionAnthem();
    stopFallbackAudioPlayback();

    setErrorMessage(null);
    setAudioPlayError(null);
    setAllowManualFallback(false);
    setLiveTranscript('');
    finalSpeechRef.current = '';
    interimSpeechRef.current = '';
    chunksRef.current = [];
    pcmChunksRef.current = [];
    onResetRecording();

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setAllowManualFallback(true);
      setErrorMessage(
        'Akses mikrofon memerlukan koneksi HTTPS yang aman. Kamu tetap bisa mengetikkan teks presentasimu di kolom bawah.'
      );
      setStatusMessage('Koneksi tidak aman untuk mikrofon — mode ketik tersedia.');
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setAllowManualFallback(true);
      setErrorMessage(
        'Browser ini belum mendukung akses mikrofon langsung. Coba gunakan Chrome, Safari, atau Firefox terbaru, atau ketikkan teks presentasimu di bawah.'
      );
      setStatusMessage('Mikrofon tidak didukung — mode ketik tersedia.');
      return;
    }

    // Resume the shared AudioContext synchronously inside user gesture before awaiting getUserMedia
    const sharedCtx = await audioEngine.getMicAudioContext();
    audioEngine.setAudioSessionMode('play-and-record');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (innerErr) {
        audioEngine.setAudioSessionMode('playback');
        const name = innerErr instanceof Error ? innerErr.name : err instanceof Error ? err.name : '';
        setAllowManualFallback(true);
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMessage(
            'Mikrofon tidak ditemukan pada perangkat ini. Kamu bisa menyambungkan mikrofon atau mengetikkan teks presentasimu di bawah.'
          );
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setErrorMessage(
            'Mikrofon sedang digunakan oleh aplikasi lain. Tutup aplikasi lain terlebih dahulu lalu coba lagi.'
          );
        } else {
          setErrorMessage(
            'Mikrofon belum diizinkan. Izinkan akses mikrofon pada pengaturan browsermu, atau ketikkan teks presentasimu di kolom bawah.'
          );
        }
        setStatusMessage('Mikrofon tidak dapat diakses.');
        return;
      }
    }

    const recSessionId = finalizedSessionRef.current + 1;
    streamRef.current = stream;
    recordingFlagRef.current = true;

    // Setup MediaRecorder first so we only attach ScriptProcessor PCM fallback if MediaRecorder fails/missing
    let mediaRecorderActive = false;
    if (typeof MediaRecorder !== 'undefined') {
      try {
        const selectedMime = getSupportedRecordingMimeType();
        const recorder = selectedMime
          ? new MediaRecorder(stream, { mimeType: selectedMime })
          : new MediaRecorder(stream);

        recorderRef.current = recorder;
        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            chunksRef.current.push(event.data);
          }
        };

        recorder.onstop = () => {
          const fallbackMime = isWebKitSafari() ? 'audio/mp4' : 'audio/webm';
          const rawType = recorder.mimeType || selectedMime || fallbackMime;
          const cleanType = normalizePlaybackMimeType(rawType);
          const blob =
            chunksRef.current.length > 0
              ? new Blob(chunksRef.current, { type: cleanType })
              : null;
          void finalizeRecordingBlob(blob, elapsedRef.current, recSessionId);
        };

        recorder.onerror = () => {
          // If MediaRecorder errors while stopping, let safety timeout or onstop finalize
        };

        // Safari / iOS WebKit produces corrupted MP4 fragments if given a small timeslice (250ms).
        if (isWebKitSafari()) {
          recorder.start();
        } else {
          recorder.start(250);
        }
        mediaRecorderActive = true;
      } catch {
        recorderRef.current = null;
        mediaRecorderActive = false;
      }
    }

    // Connect live visualizer using the shared AudioContext (never closed on stop);
    // only attach ScriptProcessorNode -> destination if MediaRecorder is unavailable!
    if (sharedCtx) {
      try {
        if ((sharedCtx.state as string) === 'suspended' || (sharedCtx.state as string) === 'interrupted') {
          await sharedCtx.resume();
        }
        pcmSampleRateRef.current = sharedCtx.sampleRate || 44100;
        const source = sharedCtx.createMediaStreamSource(stream);
        sourceNodeRef.current = source;

        const analyser = sharedCtx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);

        if (!mediaRecorderActive && typeof sharedCtx.createScriptProcessor === 'function') {
          const processor = sharedCtx.createScriptProcessor(4096, 1, 1);
          const muteGain = sharedCtx.createGain();
          muteGain.gain.value = 0;
          processor.onaudioprocess = (ev) => {
            if (!recordingFlagRef.current) return;
            const channel = ev.inputBuffer.getChannelData(0);
            pcmChunksRef.current.push(new Float32Array(channel));
          };
          source.connect(processor);
          processor.connect(muteGain);
          muteGain.connect(sharedCtx.destination);
          processorNodeRef.current = processor;
        }

        const freqData = new Uint8Array(analyser.frequencyBinCount);
        const renderBars = () => {
          if (!recordingFlagRef.current) return;
          analyser.getByteFrequencyData(freqData);
          const nextBars: number[] = [];
          for (let i = 0; i < 18; i++) {
            const val = freqData[i % freqData.length] ?? 0;
            const pct = Math.max(14, Math.min(100, Math.round((val / 255) * 100) + 12));
            nextBars.push(pct);
          }
          setBars(nextBars);
          rafRef.current = requestAnimationFrame(renderBars);
        };
        rafRef.current = requestAnimationFrame(renderBars);
      } catch {
        // Visualizer optional; recording still proceeds
      }
    }

    // Optional live captioning via SpeechRecognition ONLY on desktop browsers;
    // on iOS and Android it conflicts exclusively with MediaRecorder hardware and causes system beeps.
    const SpeechRecCtor =
      !isMobileDevice() &&
      ((window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike })
        .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
          .webkitSpeechRecognition);

    if (SpeechRecCtor) {
      try {
        const rec = new SpeechRecCtor();
        rec.lang = 'id-ID';
        rec.continuous = true;
        rec.interimResults = true;
        let blockedByError = false;
        let restartCount = 0;

        rec.onresult = (event) => {
          let interim = '';
          let addedFinal = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const text = event.results[i][0]?.transcript ?? '';
            if (event.results[i].isFinal) {
              addedFinal += text + ' ';
            } else {
              interim += text;
            }
          }
          if (addedFinal) {
            finalSpeechRef.current += addedFinal;
          }
          interimSpeechRef.current = interim;
          setLiveTranscript((finalSpeechRef.current + ' ' + interimSpeechRef.current).trim());
        };

        rec.onerror = (ev) => {
          if (
            ev?.error === 'not-allowed' ||
            ev?.error === 'service-not-allowed' ||
            ev?.error === 'aborted' ||
            ev?.error === 'audio-capture' ||
            ev?.error === 'network'
          ) {
            blockedByError = true;
          }
        };

        rec.onend = () => {
          if (recordingFlagRef.current && !blockedByError && restartCount < 3) {
            restartCount += 1;
            try {
              rec.start();
            } catch {
              blockedByError = true;
            }
          }
        };

        rec.start();
        recognitionRef.current = rec;
      } catch {
        recognitionRef.current = null;
      }
    }

    setIsRecording(true);
    setElapsed(0);
    elapsedRef.current = 0;
    setStatusMessage('Sedang merekam... Owi sedang mendengarkan suaramu!');

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
    }
    timerRef.current = window.setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
    }, 1000);
  };

  const stopRecording = () => {
    if (!recordingFlagRef.current) return;

    const targetSessionId = finalizedSessionRef.current + 1;
    recordingFlagRef.current = false;
    stoppingFlagRef.current = true;
    setIsRecording(false);
    void audioEngine.playStopRec();

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }

    // Do NOT release stream tracks before MediaRecorder.onstop fires;
    // finalizeRecordingBlob will stop the stream tracks after collecting the final data chunk.
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        stopTimeoutRef.current = window.setTimeout(() => {
          const fallbackMime = isWebKitSafari() ? 'audio/mp4' : 'audio/webm';
          const blob =
            chunksRef.current.length > 0
              ? new Blob(chunksRef.current, { type: fallbackMime })
              : null;
          void finalizeRecordingBlob(blob, elapsedRef.current, targetSessionId);
        }, 1200);
        recorderRef.current.stop();
        return;
      } catch {
        if (stopTimeoutRef.current !== null) {
          window.clearTimeout(stopTimeoutRef.current);
          stopTimeoutRef.current = null;
        }
      }
    }

    void finalizeRecordingBlob(null, elapsedRef.current, targetSessionId);
  };

  const retryTranscribe = () => {
    if (blobRef.current && audioUrlRef.current && !isTranscribing) {
      audioEngine.playPop();
      void transcribeBlob(blobRef.current, audioUrlRef.current, elapsedRef.current);
    }
  };

  const playRecordedAudioFallback = async () => {
    if (isFallbackPlaying) {
      stopFallbackAudioPlayback();
      return;
    }
    if (!blobRef.current) return;
    try {
      const ctx = await audioEngine.getMicAudioContext();
      if (!ctx) return;
      const arr = await blobRef.current.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arr);
      const src = ctx.createBufferSource();
      src.buffer = audioBuf;
      src.connect(ctx.destination);
      fallbackSourceRef.current = src;
      setIsFallbackPlaying(true);
      src.onended = () => {
        if (fallbackSourceRef.current === src) {
          fallbackSourceRef.current = null;
        }
        setIsFallbackPlaying(false);
      };
      src.start(0);
    } catch {
      setIsFallbackPlaying(false);
    }
  };

  const handleReset = () => {
    audioEngine.playPop();
    stopFallbackAudioPlayback();
    setLiveTranscript('');
    setErrorMessage(null);
    setAudioPlayError(null);
    setAllowManualFallback(false);
    setElapsed(0);
    elapsedRef.current = 0;
    blobRef.current = null;
    if (audioUrlRef.current && audioUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(audioUrlRef.current);
    }
    audioUrlRef.current = null;
    setStatusMessage('Tekan tombol merah, lalu berbicaralah dengan suara yang jelas!');
    onResetRecording();
  };

  const formatTimer = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  const displayedTranscript = isRecording ? liveTranscript : transcript || liveTranscript;
  const canAssess = !isRecording && !isTranscribing && transcript.trim().length > 0;

  return (
    <div className="space-y-5">
      {cueCards.length > 0 && (
        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
              <BookOpen className="h-4 w-4 text-indigo-600" />
              <span>Kartu Bantu Saat Berbicara · Topik: {topicDisplay}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                audioEngine.playPop();
                setShowCueCards((v) => !v);
              }}
              className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showCueCards ? 'Sembunyikan Kartu' : 'Tampilkan Kartu Bantu'}
            </button>
          </div>
          {showCueCards && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {cueCards.map((card, idx) => (
                <div key={idx} className={`rounded-xl border p-3 text-sm ${card.toneClass}`}>
                  <div className="font-bold text-slate-900">{card.title}</div>
                  <div className="mt-0.5 text-slate-700 leading-snug">{card.prompt}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-700">
            <span
              className={`inline-block h-3 w-3 rounded-full ${
                isRecording
                  ? 'bg-rose-500 animate-pulse'
                  : isTranscribing
                  ? 'bg-amber-500 animate-pulse'
                  : transcript
                  ? 'bg-emerald-500'
                  : 'bg-slate-300'
              }`}
            />
            <span>{statusMessage}</span>
          </div>
          <div className="font-mono text-xl font-bold text-indigo-700 tabular-nums">
            {formatTimer(elapsed)}
          </div>
        </div>

        <div
          className="my-5 flex h-20 items-center justify-center gap-1.5 rounded-2xl bg-slate-50 px-4 border border-slate-100"
          aria-hidden="true"
        >
          {bars.map((height, idx) => (
            <div
              key={idx}
              className={`w-2 rounded-full transition-all duration-100 ${
                isRecording
                  ? idx % 3 === 0
                    ? 'bg-rose-500'
                    : idx % 3 === 1
                    ? 'bg-amber-400'
                    : 'bg-indigo-500'
                  : isTranscribing
                  ? 'bg-amber-300 animate-pulse'
                  : 'bg-slate-200'
              }`}
              style={{
                height: `${isRecording ? height : isTranscribing ? 36 + (idx % 4) * 12 : 14}%`,
              }}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isRecording ? (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-2.5 rounded-xl bg-slate-900 px-6 py-3.5 text-base font-bold text-white shadow-sm hover:bg-slate-800 active:translate-y-0.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>Berhenti Berbicara</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={startRecording}
              disabled={isTranscribing}
              className="inline-flex items-center gap-2.5 rounded-xl bg-rose-600 px-6 py-3.5 text-base font-bold text-white shadow-sm hover:bg-rose-700 active:translate-y-0.5 disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Mic className="h-5 w-5" />
              <span>{transcript ? 'Rekam Ulang Sekarang' : 'Mulai Berbicara'}</span>
            </button>
          )}

          {audioUrl && !isRecording && (
            <button
              type="button"
              onClick={handleReset}
              disabled={isTranscribing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Hapus & Ulangi</span>
            </button>
          )}

          {blobRef.current && !isRecording && !isTranscribing && (
            <button
              type="button"
              onClick={retryTranscribe}
              className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-bold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Transkripsi Ulang Audio</span>
            </button>
          )}
        </div>

        {errorMessage && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-medium text-rose-900">
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {audioUrl && !isRecording && (
          <div className="mt-4 rounded-xl bg-amber-50/70 border border-amber-200 p-3.5">
            <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-amber-900">
              <Volume2 className="h-4 w-4 text-amber-600" />
              <span>Dengarkan Rekaman Suaramu</span>
            </div>
            <audio
              src={audioUrl}
              controls
              playsInline
              preload="auto"
              onPlay={() => {
                audioEngine.setAudioSessionMode('playback');
                setAudioPlayError(null);
              }}
              onError={() =>
                setAudioPlayError(
                  'Pemutar audio perangkat mengalami kendala format, tetapi rekamanmu tetap dapat ditranskripsi.'
                )
              }
              className="w-full h-10"
            />
            {audioPlayError && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-amber-800">{audioPlayError}</p>
                {blobRef.current && (
                  <button
                    type="button"
                    onClick={() => void playRecordedAudioFallback()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 border border-amber-300 px-3 py-1 text-xs font-bold text-amber-950 hover:bg-amber-200 cursor-pointer"
                  >
                    {isFallbackPlaying ? (
                      <>
                        <Square className="h-3 w-3 fill-current" />
                        <span>Hentikan Putar</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Putar Alternatif</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-bold text-slate-600">
              {allowManualFallback
                ? 'Hasil Transkrip Suaramu (mode ketik / lengkapi teks)'
                : 'Hasil Transkrip Suaramu (otomatis dari rekaman audio · hanya dibaca)'}
            </label>
            {transcript && !isRecording && !isTranscribing && (
              <span className="text-xs font-semibold text-emerald-700">
                {transcript.trim().split(/\s+/).filter(Boolean).length} kata tercatat
              </span>
            )}
          </div>
          {allowManualFallback && !isRecording && !isTranscribing ? (
            <textarea
              value={transcript}
              onChange={(e) =>
                onTranscriptReady(e.target.value, audioUrlRef.current || '', elapsedRef.current)
              }
              rows={4}
              placeholder="Dengarkan rekaman suaramu di atas, lalu tuliskan ucapanmu di sini agar Owi dapat memeriksanya..."
              className="w-full rounded-xl border-2 border-indigo-200 bg-white p-4 text-base leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          ) : (
            <div
              className={`min-h-[110px] max-h-56 overflow-y-auto rounded-xl border p-4 text-base leading-relaxed ${
                isTranscribing
                  ? 'border-amber-300 bg-amber-50/50 text-amber-900'
                  : displayedTranscript
                  ? 'border-slate-200 bg-slate-50 text-slate-900'
                  : 'border-dashed border-slate-300 bg-slate-50/60 text-slate-400'
              }`}
            >
              {isTranscribing
                ? 'Sedang mengubah rekaman suara menjadi teks... tunggu sebentar ya!'
                : displayedTranscript ||
                  'Kata-katamu akan muncul di sini setelah kamu berbicara...'}
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            {canAssess
              ? 'Sudah siap? Klik tombol di kanan agar Owi memeriksa 5 kriteriamu!'
              : 'Rekam suaramu terlebih dahulu sampai hasil transkrip muncul.'}
          </p>
          <button
            type="button"
            onClick={() => {
              audioEngine.playPop();
              onAssessClick();
            }}
            disabled={!canAssess}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3.5 text-base font-bold text-white shadow-sm hover:bg-indigo-700 active:translate-y-0.5 disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-5 w-5" />
            <span>{assessButtonLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
