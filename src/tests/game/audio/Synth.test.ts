import { describe, it, expect, vi } from 'vitest';

import { Synth } from '../../../game/audio/Synth';

describe('Synth', () => {
  it('createImpulseResponse produces a buffer-like object', () => {
    const s = new Synth();
    s.resume();
    const imp = s.createImpulseResponse(0.1, 1.0);
    // Mocked AudioBuffer returns an object with getChannelData
    expect(typeof imp.getChannelData).toBe('function');
    expect(imp.getChannelData(0).length).toBeGreaterThan(0);
  });

  it('defers context and impulse creation and applies cached settings on playback', () => {
    const create = vi.fn();
    class TrackedContext extends AudioContext {
      constructor() {
        super();
        create();
      }
    }
    vi.stubGlobal('AudioContext', TrackedContext);
    try {
      const s = new Synth();
      s.setReverbMix(1.5);
      s.setMasterVolume(0.25);
      s.setSFXVolume(0.33);
      s.setMusicVolume(0.1);
      expect(create).not.toHaveBeenCalled();
      expect(s.convolver).toBeNull();

      s.playSFX('click');
      expect(create).toHaveBeenCalledTimes(1);
      expect(s.convolver?.buffer).toBeTruthy();
      expect(s.reverbSend?.gain.value).toBe(1);
      expect(s.masterGain?.gain.value).toBe(0.25);
      expect(s.sfxGain?.gain.value).toBe(0.33);
      expect(s.musicGain?.gain.value).toBe(0.1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('routes master output through a compressor', () => {
    const connectGain = vi.fn();
    const compressor = {
      connect: vi.fn(),
      threshold: { value: 0 },
      ratio: { value: 0 },
    };
    class TrackedContext extends AudioContext {
      createGain() {
        return { gain: { value: 0 }, connect: connectGain } as unknown as GainNode;
      }
      createDynamicsCompressor() {
        return compressor as unknown as DynamicsCompressorNode;
      }
    }
    vi.stubGlobal('AudioContext', TrackedContext);
    try {
      const s = new Synth();
      s.resume();
      expect(connectGain).toHaveBeenCalledWith(compressor);
      expect(compressor.connect).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('throttles combat sounds, caps active voices and recycles ended voices', () => {
    const s = new Synth();
    s.resume();
    const ctx = s.ctx;
    if (!ctx) throw new Error('Expected initialized audio context');
    const clock = vi.spyOn(ctx, 'currentTime', 'get');
    clock.mockReturnValue(0);
    const createSource = vi.spyOn(ctx, 'createBufferSource');

    s.playSFX('shoot');
    s.playSFX('shoot');
    expect(createSource).toHaveBeenCalledTimes(1);
    const first = createSource.mock.results[0].value as AudioBufferSourceNode;
    expect(first.playbackRate.value).toBeGreaterThanOrEqual(0.94);
    expect(first.playbackRate.value).toBeLessThanOrEqual(1.06);

    for (const time of [0.03, 0.06, 0.09]) {
      clock.mockReturnValue(time);
      s.playSFX('shoot');
    }
    expect(createSource).toHaveBeenCalledTimes(3);
    first.onended?.(new Event('ended'));
    s.playSFX('shoot');
    expect(createSource).toHaveBeenCalledTimes(4);
  });

  it('playSFX does not throw for known buffer names and no buffer names', () => {
    const s = new Synth();
    expect(() => s.playSFX('click')).not.toThrow();
    expect(() => s.playSFX('unknown')).not.toThrow();
  });

  it('startMusic and stopMusic toggle isPlayingMusic', () => {
    const s = new Synth();
    expect(s.isPlayingMusic).toBe(false);
    s.startMusic();
    expect(s.isPlayingMusic).toBe(true);
    s.stopMusic();
    expect(s.isPlayingMusic).toBe(false);
  });
});

describe('Synth spatial and safeguards', () => {
  it('applies stereo panning when StereoPannerNode is available and falls back safely when absent', () => {
    const panValues: number[] = [];
    class PannerContext extends AudioContext {
      createStereoPanner() {
        const panner = {
          pan: { value: 0 },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        return new Proxy(panner, {
          set(target, prop, value) {
            if (prop === 'pan') return true;
            return Reflect.set(target, prop, value);
          },
          get(target, prop) {
            if (prop === 'pan') {
              return {
                get value() {
                  return panner.pan.value;
                },
                set value(v: number) {
                  panner.pan.value = v;
                  panValues.push(v);
                },
              };
            }
            return Reflect.get(target, prop);
          },
        }) as unknown as StereoPannerNode;
      }
    }

    vi.stubGlobal('AudioContext', PannerContext);
    try {
      const s = new Synth();
      s.playSFX('shoot', { position: [0, 0, 7], intensity: 0.8 });
      expect(panValues).toEqual([-1]);
    } finally {
      vi.unstubAllGlobals();
    }

    // Default test AudioContext has no createStereoPanner — should still play without throwing
    const fallbackSynth = new Synth();
    expect(() => fallbackSynth.playSFX('impact', { position: [22, 0, 7] })).not.toThrow();
  });

  it('steals lowest-priority voice when global polyphony cap is reached', () => {
    const stopSpies: ReturnType<typeof vi.fn>[] = [];
    class TrackedVoiceContext extends AudioContext {
      private clock = 0;
      get currentTime() {
        return this.clock;
      }
      set currentTime(val: number) {
        this.clock = val;
      }
      createBufferSource() {
        const src = super.createBufferSource();
        const stopSpy = vi.fn();
        stopSpies.push(stopSpy);
        src.stop = stopSpy;
        return src;
      }
    }

    vi.stubGlobal('AudioContext', TrackedVoiceContext);
    try {
      const s = new Synth();
      s.resume();
      const ctx = s.ctx as unknown as TrackedVoiceContext;

      // Fill 8 global voice slots: 3 shoot + 3 impact + 2 click (duration 0.05..0.1)
      ctx.currentTime = 0;
      s.playSFX('shoot');
      s.playSFX('impact');
      s.playSFX('click');

      ctx.currentTime = 0.03;
      s.playSFX('shoot');
      s.playSFX('impact');

      ctx.currentTime = 0.06;
      s.playSFX('shoot');
      s.playSFX('impact');
      s.playSFX('click');

      expect(stopSpies).toHaveLength(8);

      // High-priority lifeLost arrives at t=0.07 while 8 voices are active -> steals oldest low-priority voice
      ctx.currentTime = 0.07;
      s.playSFX('lifeLost');
      expect(stopSpies).toHaveLength(9);
      expect(stopSpies[0]).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('skips playback when muted and degrades gracefully when WebAudio is unavailable', () => {
    const create = vi.fn();
    class TrackedContext extends AudioContext {
      constructor() {
        super();
        create();
      }
    }
    vi.stubGlobal('AudioContext', TrackedContext);
    try {
      const muted = new Synth();
      muted.setMasterVolume(0);
      muted.playSFX('click');
      expect(create).not.toHaveBeenCalled();

      muted.setMasterVolume(0.5);
      muted.setSFXVolume(0);
      muted.playSFX('shoot');
      expect(create).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('AudioContext', undefined);
    try {
      const headless = new Synth();
      expect(() => headless.playSFX('shoot', { position: [5, 0, 5], intensity: 1 })).not.toThrow();
      expect(() => headless.startMusic()).not.toThrow();
      expect(headless.isPlayingMusic).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
