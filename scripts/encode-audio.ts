// BGM と SE の元の WAV を、配信用の Opus（Ogg）と AAC（m4a）に変換する（実装計画 5-2）。
//
//   npm run encode:audio -- --src <WAV のフォルダー>
//
// 元の WAV はこのリポジトリに入れない（容量が大きいため）。変換したものを src/assets/audio/ に書き、
// 元の WAV の長さと「最初の音の位置」を src/assets/audio/source-info.json に書く。
// 最初の音の位置は、デコードした後に頭がずれていないかを E2E で確かめるのに使う
// （ループの位置は BPM から計算するので、頭がずれるとループの境目がずれる）。
// ffmpeg（libopus と aac のエンコーダー）を使う。

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MUSIC_FILES, MUSIC_SAMPLE_RATE } from '../src/scripts/music/files.ts';

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const sourceDir = option('--src');
if (!sourceDir) throw new Error('--src に元の WAV のフォルダーを指定する');

const outDir = resolve('src', 'assets', 'audio');
mkdirSync(outDir, { recursive: true });

/** 最初の音とみなす大きさ（-40dB）。小さすぎると、圧縮による小さな揺れで位置が変わる */
const ONSET_THRESHOLD = 0.01;

/**
 * WAV をデコードして、長さ（サンプル数）と最初の音の位置（サンプル）を測る。
 * 最初の音は、左右のどちらかが ONSET_THRESHOLD を越えた最初の位置（E2E のブラウザーでも同じ測り方をする）
 */
function measure(path: string) {
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', String(MUSIC_SAMPLE_RATE), '-'], {
    maxBuffer: 1024 * 1024 * 1024,
  });
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
  const length = samples.length / 2;
  let onset = -1;
  for (let i = 0; i < length; i++) {
    if (Math.max(Math.abs(samples[2 * i]), Math.abs(samples[2 * i + 1])) > ONSET_THRESHOLD) {
      onset = i;
      break;
    }
  }
  return { length, onset };
}

const info: Record<string, { length: number; onset: number }> = {};
for (const [id, file] of Object.entries(MUSIC_FILES)) {
  const source = join(sourceDir, file.source);
  info[id] = measure(source);
  // Opus は 48kHz が本来の標本化周波数なので、変換しない
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, '-c:a', 'libopus', '-b:a', '128k', '-ar', '48000', join(outDir, `${id}.ogg`)]);
  // AAC は Safari で Opus を再生できないときのため。エンコーダーが頭に足す無音は、m4a の編集リストで取り除かれる
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart', join(outDir, `${id}.m4a`)]);
  console.log(`${id}: ${file.source}（${info[id].length} サンプル、最初の音 ${info[id].onset}）`);
}

writeFileSync(join(outDir, 'source-info.json'), `${JSON.stringify({ sampleRate: MUSIC_SAMPLE_RATE, files: info }, null, 2)}\n`);
