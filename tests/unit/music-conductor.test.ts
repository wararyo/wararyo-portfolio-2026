import { describe, expect, it } from 'vitest';
import {
  type ConductorInputs,
  type ConductorState,
  applyTransition,
  decideTransition,
  dueBoundary,
  nextCommitBoundary,
  onModalClose,
  onModalOpen,
  SILENT,
  startFromSilence,
} from '../../src/scripts/music/conductor.ts';
import { barsToSamples, barsToSeconds } from '../../src/scripts/music/files.ts';
import { Transport } from '../../src/scripts/music/transport.ts';
import { zoneForView } from '../../src/scripts/music/zone.ts';

const at = (zone: ConductorInputs['zone'], modalOpen = false): ConductorInputs => ({ zone, modalOpen });
const playing = (track: ConductorState['track'], startBeat = 0, modalOutro = false): ConductorState => ({ track, startBeat, modalOutro });

/** 境目ごとに決めて進める。各境目の後の曲を返す */
function run(state: ConductorState, inputsAtEachBoundary: ConductorInputs[]) {
  const tracks: Array<ConductorState['track']> = [];
  let current = state;
  let beat = state.startBeat;
  for (const inputs of inputsAtEachBoundary) {
    const boundary = nextCommitBoundary(current, beat);
    if (boundary === null) break;
    current = applyTransition(current, decideTransition(current, inputs, boundary), boundary, inputs);
    beat = boundary;
    tracks.push(current.track);
  }
  return tracks;
}

describe('素材の長さ', () => {
  it('1小節は 240/102 秒、4小節は 48kHz で 451765 サンプル', () => {
    expect(barsToSeconds(1)).toBeCloseTo(240 / 102, 10);
    expect(barsToSamples(4)).toBe(451765);
    expect(barsToSamples(16)).toBe(1807059);
  });
});

describe('拍の時計', () => {
  it('拍と時刻を相互に変える', () => {
    const transport = new Transport(10);
    expect(transport.beatToTime(0)).toBe(10);
    expect(transport.beatToTime(4)).toBeCloseTo(10 + 240 / 102, 10);
    expect(transport.timeToBeat(transport.beatToTime(17.5))).toBeCloseTo(17.5, 10);
  });
});

describe('境目', () => {
  it('Hero と Outro は曲の頭から2小節（8拍）ごと、Main は4小節（16拍）ごと', () => {
    expect(nextCommitBoundary(playing('hero'), 0)).toBe(8);
    expect(nextCommitBoundary(playing('outro', 8), 8)).toBe(16);
    expect(nextCommitBoundary(playing('main'), 0)).toBe(16);
    expect(nextCommitBoundary(playing('main'), 20)).toBe(32);
    expect(nextCommitBoundary(playing('main', 8), 21)).toBe(40);
  });

  it('境目まで1小節（4拍）を切っていたら、次の境目に回す', () => {
    expect(nextCommitBoundary(playing('hero'), 4)).toBe(8);
    expect(nextCommitBoundary(playing('hero'), 4.01)).toBe(16);
    expect(nextCommitBoundary(playing('main'), 28)).toBe(32);
    expect(nextCommitBoundary(playing('main'), 28.01)).toBe(48);
  });

  it('無音には境目がない', () => {
    expect(nextCommitBoundary(SILENT, 0)).toBeNull();
  });
});

describe('決める時刻', () => {
  // 早めに決める幅を 0.5 拍とする
  const lead = 0.5;

  it('境目の1小節前の、少し前になったら、その境目を返す', () => {
    expect(dueBoundary(playing('hero'), 3, -Infinity, lead)).toBeNull();
    expect(dueBoundary(playing('hero'), 3.5, -Infinity, lead)).toBe(8);
    expect(dueBoundary(playing('hero'), 4, -Infinity, lead)).toBe(8);
  });

  it('時間が進んでも、決める時刻が近づいた境目を返す（次の境目へ逃げない）', () => {
    for (let beat = 0; beat <= 4; beat += 0.05) {
      const due = dueBoundary(playing('hero'), beat, -Infinity, lead);
      expect(due === null || due === 8).toBe(true);
    }
    expect(dueBoundary(playing('hero'), 3.9, -Infinity, lead)).toBe(8);
  });

  it('決めた境目は二度返さず、次の境目を待つ', () => {
    expect(dueBoundary(playing('hero'), 4, 8, lead)).toBeNull();
    expect(dueBoundary(playing('hero'), 11.6, 8, lead)).toBe(16);
  });

  it('決める時刻を過ぎていたら（タイマーの遅れ）、その境目は飛ばす', () => {
    expect(dueBoundary(playing('hero'), 5, -Infinity, lead)).toBeNull();
    expect(dueBoundary(playing('hero'), 11.8, -Infinity, lead)).toBe(16);
  });
});

describe('位置に応じた遷移', () => {
  it('同じ位置なら遷移しない', () => {
    expect(decideTransition(playing('hero'), at('hero'), 8)).toBeNull();
    expect(decideTransition(playing('main'), at('main'), 16)).toBeNull();
  });

  it('Hero → Main は、シンバルを鳴らし、クロスフェードしない。ループの途中（2小節目の後）でも移る', () => {
    expect(decideTransition(playing('hero'), at('main'), 8)).toEqual({ to: 'main', cymbal: true, crossfade: false });
    expect(decideTransition(playing('hero'), at('main'), 16)).toEqual({ to: 'main', cymbal: true, crossfade: false });
  });

  it('Main から移るときは、クロスフェードする', () => {
    expect(decideTransition(playing('main'), at('outro'), 16)).toEqual({ to: 'outro', cymbal: true, crossfade: true });
    expect(decideTransition(playing('main'), at('hero'), 32)).toEqual({ to: 'hero', cymbal: true, crossfade: true });
  });

  it('Hero から Outro へ直接移れる（Main を経なくてよい）', () => {
    expect(decideTransition(playing('hero'), at('outro'), 8)).toEqual({ to: 'outro', cymbal: true, crossfade: false });
  });

  it('遷移した曲は、境目を頭にして鳴らす', () => {
    const next = applyTransition(playing('hero'), decideTransition(playing('hero'), at('main'), 8), 8, at('main'));
    expect(next).toEqual({ track: 'main', startBeat: 8, modalOutro: false });
    // Main の境目は、Main の頭から4小節ごと
    expect(nextCommitBoundary(next, 8)).toBe(24);
  });
});

describe('無音から', () => {
  it('Main の位置でも Hero から始め、Hero の2小節の後に Main へ移る', () => {
    const start = startFromSilence(at('main'), 0);
    expect(start.track).toBe('hero');
    expect(run(start, [at('main'), at('main')])).toEqual(['main', 'main']);
  });

  it('ヒーローと Archive の位置では、その曲から始める', () => {
    expect(startFromSilence(at('hero'), 0).track).toBe('hero');
    expect(startFromSilence(at('outro'), 0).track).toBe('outro');
  });

  it('モーダルの中では Outro から始め、1ループ（4小節）で終わる', () => {
    const start = startFromSilence(at('main', true), 0);
    expect(start).toEqual({ track: 'outro', startBeat: 0, modalOutro: true });
    expect(run(start, [at('main', true), at('main', true)])).toEqual(['outro', null]);
  });
});

describe('作品のモーダル', () => {
  it('Hero の最中に開くと、次の境目で Outro に移り、1ループ（4小節）で無音になる', () => {
    expect(run(playing('hero'), [at('hero', true), at('hero', true), at('hero', true), at('hero', true)])).toEqual(['outro', 'outro', null]);
  });

  it('Main の最中に開くと、4小節の境目でクロスフェードして Outro に移る', () => {
    expect(decideTransition(playing('main'), at('main', true), 16)).toEqual({ to: 'outro', cymbal: true, crossfade: true });
  });

  it('Outro の最中に開くと、今のループの終わりで止める（2小節目の境目では止めない。シンバルは鳴らさない）', () => {
    const state = onModalOpen(playing('outro'));
    expect(decideTransition(state, at('outro', true), 8)).toBeNull();
    expect(decideTransition(state, at('outro', true), 16)).toEqual({ to: null, cymbal: false, crossfade: false });
  });

  it('Outro の途中で閉じたら、止める予定を取り消し、次の境目で位置の曲へ移る', () => {
    const inModal = applyTransition(playing('hero'), decideTransition(playing('hero'), at('main', true), 8), 8, at('main', true));
    expect(inModal.modalOutro).toBe(true);
    const closed = onModalClose(inModal);
    expect(decideTransition(closed, at('main'), 16)).toEqual({ to: 'main', cymbal: true, crossfade: false });
    expect(decideTransition(closed, at('outro'), 16)).toBeNull();
  });

  it('Hero や Main の最中に開いて閉じても、状態は変わらない', () => {
    expect(onModalOpen(playing('hero'))).toEqual(playing('hero'));
    expect(onModalClose(playing('main'))).toEqual(playing('main'));
  });
});

describe('位置の判定', () => {
  const sections = [
    { zone: 'hero' as const, top: 0 },
    { zone: 'main' as const, top: 900 },
    { zone: 'main' as const, top: 2000 },
    { zone: 'outro' as const, top: 3000 },
  ];

  it('画面の中央の線にかかっているセクションの曲', () => {
    expect(zoneForView(sections, 400, 'hero', 48)).toBe('hero');
    expect(zoneForView(sections, 1500, 'hero', 48)).toBe('main');
    expect(zoneForView(sections, 2010, 'main', 48)).toBe('main');
    expect(zoneForView(sections, 3500, 'main', 48)).toBe('outro');
  });

  it('境目の近くでは、今の曲を変えない', () => {
    expect(zoneForView(sections, 920, 'hero', 48)).toBe('hero');
    expect(zoneForView(sections, 880, 'main', 48)).toBe('main');
    expect(zoneForView(sections, 960, 'hero', 48)).toBe('main');
  });

  it('最初のセクションより上は最初の、最後より下は最後の曲', () => {
    expect(zoneForView(sections, -100, 'main', 48)).toBe('hero');
    expect(zoneForView(sections, 9000, 'hero', 48)).toBe('outro');
  });
});
