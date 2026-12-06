'use client';

export function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export function downsampleTo16k(
  float32: Float32Array,
  inputSampleRate: number
): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / 16000;
  const newLength = Math.round(float32.length / ratio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (
      let i = offsetBuffer;
      i < nextOffsetBuffer && i < float32.length;
      i++
    ) {
      accum += float32[i];
      count++;
    }
    const avg = count > 0 ? accum / count : 0;
    const s = Math.max(-1, Math.min(1, avg));
    result[offsetResult] = s < 0 ? s * 0x8000 : s * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

export class RingtoneController {
  private audioEl: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private playing = false;

  start() {
    if (this.playing) return;
    this.playing = true;

    try {
      this.audioEl = new Audio('/sounds/ringtone.wav');
      this.audioEl.loop = true;
      this.audioEl.volume = 0.45;
      void this.audioEl.play().catch(() => {
        // Browser may block autoplay before gesture; fallback synth on next interaction
        this.startSynthLoop();
      });
    } catch {
      this.startSynthLoop();
    }
  }

  private startSynthLoop() {
    if (this.timer) return;
    const pulse = () => {
      if (!this.playing) return;
      try {
        if (!this.ctx) {
          this.ctx = new AudioContext();
        }
        if (this.ctx.state === 'suspended') {
          void this.ctx.resume();
        }
        const now = this.ctx.currentTime;
        const osc1 = this.ctx.createOscillator();
        const osc2 = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc1.frequency.value = 523.25;
        osc2.frequency.value = 659.25;
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.08, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(this.ctx.destination);
        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.35);
        osc2.stop(now + 0.35);
      } catch {
        // ignore audio context block
      }
    };
    pulse();
    this.timer = setInterval(pulse, 1400);
  }

  stop() {
    this.playing = false;
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
      this.audioEl = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export class VoiceAudioEngine {
  private playbackCtx: AudioContext | null = null;
  private micCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private micMuteGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private recognition: {
    start: () => void;
    stop: () => void;
    abort: () => void;
  } | null = null;
  private recognitionActive = false;
  private activeSources: AudioBufferSourceNode[] = [];
  private nextPlayTime = 0;

  private ensurePlaybackCtx(): AudioContext {
    if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
      this.playbackCtx = new AudioContext({ sampleRate: 24000 });
    }
    if (this.playbackCtx.state === 'suspended') {
      void this.playbackCtx.resume();
    }
    return this.playbackCtx;
  }

  playPcm24kChunk(base64: string) {
    try {
      const ctx = this.ensurePlaybackCtx();
      const int16 = base64ToInt16(base64);
      if (int16.length === 0) return;

      const float32 = new Float32Array(int16.length);
      for (let i = 0; i < int16.length; i++) {
        float32[i] = int16[i] / 32768;
      }

      const buffer = ctx.createBuffer(1, float32.length, 24000);
      buffer.copyToChannel(float32, 0);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);

      const now = ctx.currentTime;
      if (this.nextPlayTime < now) {
        this.nextPlayTime = now + 0.02;
      }
      source.start(this.nextPlayTime);
      this.nextPlayTime += buffer.duration;

      this.activeSources.push(source);
      source.onended = () => {
        this.activeSources = this.activeSources.filter((s) => s !== source);
      };
    } catch {
      // ignore decode errors
    }
  }

  interruptPlayback() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    this.activeSources = [];
    if (this.playbackCtx) {
      this.nextPlayTime = this.playbackCtx.currentTime;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  speakFallback(
    text: string,
    onStart?: () => void,
    onEnd?: () => void
  ) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.06;
      utterance.pitch = 1.0;
      utterance.lang = 'en-IN';
      utterance.onstart = () => onStart?.();
      utterance.onend = () => onEnd?.();
      utterance.onerror = () => onEnd?.();
      window.speechSynthesis.speak(utterance);
    } catch {
      onEnd?.();
    }
  }

  async startMic(onPcmBase64: (base64: string) => void): Promise<boolean> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      return false;
    }
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      this.micCtx = new AudioContext();
      const source = this.micCtx.createMediaStreamSource(this.micStream);
      this.analyser = this.micCtx.createAnalyser();
      this.analyser.fftSize = 64;

      this.micProcessor = this.micCtx.createScriptProcessor(2048, 1, 1);
      this.micProcessor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16k(input, this.micCtx?.sampleRate || 48000);
        onPcmBase64(int16ToBase64(pcm16));
      };

      this.micMuteGain = this.micCtx.createGain();
      this.micMuteGain.gain.value = 0;

      source.connect(this.analyser);
      this.analyser.connect(this.micProcessor);
      this.micProcessor.connect(this.micMuteGain);
      this.micMuteGain.connect(this.micCtx.destination);
      return true;
    } catch {
      return false;
    }
  }

  getMicLevels(bars = 24): number[] {
    if (!this.analyser) {
      return Array.from({ length: bars }, () => 0.14);
    }
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    const out: number[] = [];
    for (let i = 0; i < bars; i++) {
      const val = data[i % data.length] ?? 0;
      out.push(Math.max(0.12, Math.min(1, val / 210)));
    }
    return out;
  }

  startSpeechRecognition(callbacks: {
    onSpeechStart?: () => void;
    onFinalTranscript: (text: string) => void;
    onError?: (err: string) => void;
  }): boolean {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onstart: (() => void) | null;
        onspeechstart: (() => void) | null;
        onresult:
          | ((evt: {
              resultIndex: number;
              results: ArrayLike<{
                isFinal: boolean;
                0: { transcript: string };
              }>;
            }) => void)
          | null;
        onerror: ((evt: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onstart: (() => void) | null;
        onspeechstart: (() => void) | null;
        onresult:
          | ((evt: {
              resultIndex: number;
              results: ArrayLike<{
                isFinal: boolean;
                0: { transcript: string };
              }>;
            }) => void)
          | null;
        onerror: ((evt: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return false;

    this.stopSpeechRecognition();
    this.recognitionActive = true;

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-IN';
    rec.onspeechstart = () => {
      callbacks.onSpeechStart?.();
    };
    rec.onresult = (evt) => {
      for (let i = evt.resultIndex; i < evt.results.length; i++) {
        const res = evt.results[i];
        if (res.isFinal) {
          const text = res[0]?.transcript?.trim();
          if (text) {
            callbacks.onFinalTranscript(text);
          }
        }
      }
    };
    rec.onerror = (evt) => {
      if (evt?.error && evt.error !== 'no-speech' && evt.error !== 'aborted') {
        callbacks.onError?.(evt.error);
      }
    };
    rec.onend = () => {
      if (this.recognitionActive) {
        try {
          rec.start();
        } catch {
          // ignore restart race
        }
      }
    };

    try {
      rec.start();
      this.recognition = rec;
      return true;
    } catch {
      this.recognitionActive = false;
      return false;
    }
  }

  stopSpeechRecognition() {
    this.recognitionActive = false;
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
  }

  stopMic() {
    this.stopSpeechRecognition();
    if (this.micProcessor) {
      this.micProcessor.disconnect();
      this.micProcessor.onaudioprocess = null;
      this.micProcessor = null;
    }
    if (this.micMuteGain) {
      this.micMuteGain.disconnect();
      this.micMuteGain = null;
    }
    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    if (this.micCtx) {
      void this.micCtx.close().catch(() => {});
      this.micCtx = null;
    }
  }

  dispose() {
    this.stopMic();
    this.interruptPlayback();
    if (this.playbackCtx) {
      void this.playbackCtx.close().catch(() => {});
      this.playbackCtx = null;
    }
  }
}
