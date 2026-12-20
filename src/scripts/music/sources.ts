// 音源の読み込み（実装計画 5-2・5-4）。ブラウザーが再生できる形式（Opus、だめなら AAC）を選び、デコードする。
//
// AAC はデコードすると末尾が数サンプル短くなるので、曲の長さ（小節と BPM から計算した長さ）まで無音で補う。
// 補わないと、ループの終わり（loopEnd）がバッファーの終わりで切られ、ループのたびに数サンプルずつ早くなる。

import cymbalM4a from '../../assets/audio/cymbal.m4a?url';
import cymbalOgg from '../../assets/audio/cymbal.ogg?url';
import heroM4a from '../../assets/audio/hero.m4a?url';
import heroOgg from '../../assets/audio/hero.ogg?url';
import introM4a from '../../assets/audio/intro.m4a?url';
import introOgg from '../../assets/audio/intro.ogg?url';
import mainM4a from '../../assets/audio/main.m4a?url';
import mainOgg from '../../assets/audio/main.ogg?url';
import outroM4a from '../../assets/audio/outro.m4a?url';
import outroOgg from '../../assets/audio/outro.ogg?url';
import { MUSIC_FILES, type MusicId, barsToSeconds } from './files.ts';

const URLS: Record<MusicId, { ogg: string; m4a: string }> = {
  intro: { ogg: introOgg, m4a: introM4a },
  hero: { ogg: heroOgg, m4a: heroM4a },
  main: { ogg: mainOgg, m4a: mainM4a },
  outro: { ogg: outroOgg, m4a: outroM4a },
  cymbal: { ogg: cymbalOgg, m4a: cymbalM4a },
};

type Format = 'ogg' | 'm4a';

/** 再生を試す形式の順。Opus を再生できると言うブラウザーでは Opus を先に試す */
function formats(): Format[] {
  const opus = new Audio().canPlayType('audio/ogg; codecs="opus"') !== '';
  return opus ? ['ogg', 'm4a'] : ['m4a'];
}

/** 曲の長さに足りなければ、無音で補った新しいバッファーにする */
function padToLength(context: BaseAudioContext, buffer: AudioBuffer, seconds: number): AudioBuffer {
  const length = Math.ceil(seconds * buffer.sampleRate);
  if (buffer.length >= length) return buffer;
  const padded = context.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) padded.copyToChannel(buffer.getChannelData(channel), channel);
  return padded;
}

async function decode(context: BaseAudioContext, url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`音源を読み込めなかった: ${url}（${response.status}）`);
  return context.decodeAudioData(await response.arrayBuffer());
}

/**
 * 音源を読み込んでデコードする。形式を順に試し、デコードできた最初のものを使う。
 * AudioBuffer は AudioContext に結び付かないので、ユーザーの操作の前でも、別の context（OfflineAudioContext）でデコードしておける
 */
export async function loadMusic(context: BaseAudioContext, id: MusicId): Promise<AudioBuffer> {
  let lastError: unknown;
  for (const format of formats()) {
    try {
      const buffer = await decode(context, URLS[id][format]);
      return MUSIC_FILES[id].loop ? padToLength(context, buffer, barsToSeconds(MUSIC_FILES[id].bars)) : buffer;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
