import { describe, expect, it } from 'vitest';
import { isPlayingMessage } from '../../src/scripts/media-playback.ts';

describe('プレーヤーのメッセージ（差分整理D48）', () => {
  const youtube = 'https://www.youtube-nocookie.com';
  const soundcloud = 'https://w.soundcloud.com';

  it('YouTube: 状態が「再生中」（1）になったら、再生が始まった', () => {
    expect(isPlayingMessage(youtube, JSON.stringify({ event: 'onStateChange', info: 1 }))).toBe(true);
    expect(isPlayingMessage(youtube, JSON.stringify({ event: 'infoDelivery', info: { playerState: 1, currentTime: 3 } }))).toBe(true);
    expect(isPlayingMessage('https://www.youtube.com', JSON.stringify({ event: 'onStateChange', info: 1 }))).toBe(true);
  });

  it('YouTube: 一時停止・終了・読み込み中などは、再生が始まったことにしない', () => {
    for (const state of [-1, 0, 2, 3, 5]) expect(isPlayingMessage(youtube, JSON.stringify({ event: 'onStateChange', info: state }))).toBe(false);
    expect(isPlayingMessage(youtube, JSON.stringify({ event: 'infoDelivery', info: { currentTime: 3 } }))).toBe(false);
    expect(isPlayingMessage(youtube, JSON.stringify({ event: 'onReady' }))).toBe(false);
  });

  it('SoundCloud: play のイベントで、再生が始まった', () => {
    expect(isPlayingMessage(soundcloud, JSON.stringify({ method: 'play', value: {} }))).toBe(true);
    expect(isPlayingMessage(soundcloud, { method: 'play' })).toBe(true);
    expect(isPlayingMessage(soundcloud, JSON.stringify({ method: 'pause' }))).toBe(false);
  });

  it('ほかのサイトからのメッセージと、読めないメッセージは無視する', () => {
    expect(isPlayingMessage('https://example.com', JSON.stringify({ event: 'onStateChange', info: 1 }))).toBe(false);
    expect(isPlayingMessage(soundcloud, JSON.stringify({ event: 'onStateChange', info: 1 }))).toBe(false);
    expect(isPlayingMessage(youtube, 'not json')).toBe(false);
    expect(isPlayingMessage(youtube, null)).toBe(false);
  });
});
