import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeAudioMimeType(rawMime?: string): string {
  const base = (rawMime || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (base === 'video/mp4' || base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'audio/aac') {
    return 'audio/mp4';
  }
  if (base === 'audio/x-wav' || base === 'audio/wave') {
    return 'audio/wav';
  }
  if (base === 'video/webm') {
    return 'audio/webm';
  }
  if (
    base === 'audio/webm' ||
    base === 'audio/mp4' ||
    base === 'audio/ogg' ||
    base === 'audio/wav' ||
    base === 'audio/mpeg' ||
    base === 'audio/mp3' ||
    base === 'audio/flac'
  ) {
    return base;
  }
  return 'audio/webm';
}

const ttsCache = new Map<string, string>();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()) });
  });

  app.get('/api/download-html', (_req, res) => {
    const htmlCandidates = [
      path.resolve(__dirname, 'public', 'misiku-panggung-gagasan.html'),
      path.resolve(__dirname, 'dist', 'misiku-panggung-gagasan.html'),
    ];
    const htmlPath = htmlCandidates.find((p) => fs.existsSync(p));
    if (!htmlPath) {
      res.status(404).send('Berkas HTML mandiri belum tersedia. Jalankan npm run build:html.');
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="Misiku-Panggung-Gagasan.html"');
    res.sendFile(htmlPath);
  });

  app.post('/api/transcribe', async (req, res) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Layanan transkripsi server belum aktif karena kunci API belum tersedia.',
      });
      return;
    }

    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const rawMimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';

    if (!audioBase64 || audioBase64.length < 32) {
      res.status(400).json({ error: 'Berkas rekaman audio kosong atau terlalu pendek.' });
      return;
    }

    const mimeType = normalizeAudioMimeType(rawMimeType);

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text:
                'Transkripsikan ucapan bahasa Indonesia dalam rekaman audio ini secara akurat dan verbatim. ' +
                'Pertahankan kata asli yang diucapkan siswa SD (termasuk kata tidak baku jika memang diucapkan). ' +
                'Jika tidak ada suara ucapan yang jelas atau hanya hening, kembalikan string kosong.',
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      res.json({ transcript });
    } catch (err) {
      console.error('Transcription error:', err);
      const message = err instanceof Error ? err.message : 'Gagal mentranskripsi audio.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/tts', async (req, res) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Layanan suara server belum tersedia.',
      });
      return;
    }

    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'Teks untuk dibacakan tidak boleh kosong.' });
      return;
    }

    const clipped = text.slice(0, 1200);
    const cached = ttsCache.get(clipped);
    if (cached) {
      res.json({ audioBase64: cached, mimeType: 'audio/wav' });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: clipped,
                speechMetadata: {
                  style: 'Warm, cheerful Indonesian elementary school teacher voice speaking clearly in Bahasa Indonesia',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const rawBase64Audio = inlineData?.data;
      if (!rawBase64Audio) {
        res.status(500).json({ error: 'Audio suara gagal dibuat.' });
        return;
      }

      let base64Audio = rawBase64Audio;
      const rawBuf = Buffer.from(rawBase64Audio, 'base64');
      if (rawBuf.length >= 4 && rawBuf.subarray(0, 4).toString('ascii') !== 'RIFF') {
        const rateMatch = /rate=(\d+)/i.exec(inlineData?.mimeType || '');
        const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
        const wavHeader = Buffer.alloc(44);
        wavHeader.write('RIFF', 0);
        wavHeader.writeUInt32LE(36 + rawBuf.length, 4);
        wavHeader.write('WAVE', 8);
        wavHeader.write('fmt ', 12);
        wavHeader.writeUInt32LE(16, 16);
        wavHeader.writeUInt16LE(1, 20);
        wavHeader.writeUInt16LE(1, 22);
        wavHeader.writeUInt32LE(sampleRate, 24);
        wavHeader.writeUInt32LE(sampleRate * 2, 28);
        wavHeader.writeUInt16LE(2, 32);
        wavHeader.writeUInt16LE(16, 34);
        wavHeader.write('data', 36);
        wavHeader.writeUInt32LE(rawBuf.length, 40);
        base64Audio = Buffer.concat([wavHeader, rawBuf]).toString('base64');
      }

      if (ttsCache.size >= 40) {
        const firstKey = ttsCache.keys().next().value;
        if (firstKey) ttsCache.delete(firstKey);
      }
      ttsCache.set(clipped, base64Audio);

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      console.error('TTS error:', err);
      const message = err instanceof Error ? err.message : 'Gagal membuat suara.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Misiku: Panggung Gagasan server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
