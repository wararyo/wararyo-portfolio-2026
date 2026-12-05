import { FixedStepper, MAX_FRAME_DELTA } from '../../core/frame-clock.ts';
import { smoothstep } from '../../core/math.ts';
import { makeGaussian, mulberry32 } from '../../core/random.ts';
import { buildIntroPath, INTRO_SAMPLES_PER_SEGMENT, type IntroPath, nearestPathSample, type Point3 } from './intro-path.ts';
import { FLOCK_INTRO_PARAMS, FLOCK_PARAMS, RIBBON_PARAMS } from './params.ts';

/*
 * boids の群れ（CPU）。flock_boids.py の simulate() / orientation() を1ステップずつ実行し、
 * 頭の位置・side・bank を履歴のリングバッファへ積む。three に依存しない。
 * 近傍は総当たり（48体なので十分速い）。
 */

export interface FlockOptions {
  /**
   * 導入の曲線の制御点（start、exit、waypoints。intro-path.ts の resolveIntroControls）。
   * 指定すると、曲線の手前の端から始め、startIntro() を呼ぶまで待つ。null なら最初から周回する
   */
  introControls?: readonly Point3[] | null;
}

export class Flock {
  readonly count: number;
  readonly dt: number;
  /** Ribbon ごとの 0..1 の乱数（Blender の curve 属性 `seed`） */
  readonly seeds: Float32Array;
  /** 最新のステップのシミュレーションの時刻（秒） */
  time: number;

  private readonly params = FLOCK_PARAMS;
  private readonly hz: number;
  private readonly position: Float32Array;
  private readonly velocity: Float32Array;
  private readonly previousVelocity: Float32Array;
  private readonly acceleration: Float32Array;
  private readonly axis: Float32Array;
  private readonly speed: Float32Array;
  private readonly wander: Float32Array;
  private readonly bankWindow: Float32Array;
  private readonly bankWindowSize: number;
  private bankWindowIndex = 0;
  private readonly gaussian: () => number;
  /** 時間を速めて進めるので、打ち切りは advance() で速める前に行う */
  private readonly stepper: FixedStepper;

  private readonly historyLength: number;
  private readonly historyPosition: Float32Array;
  private readonly historySide: Float32Array;
  private readonly historyBank: Float32Array;
  private historyHead = -1;
  private historyFilled = 0;

  /** 実時間の累計（うねり・ロールの位相に使う） */
  private realTime = 0;

  // 導入
  private path: IntroPath | null = null;
  private introActive = false;
  /** 導入を始めたか（始めるまでは曲線の手前の端で止めておく） */
  private introStarted = false;
  /** 曲線の上の進み具合（m、前にしか進めない）と、それに対応する折れ線のサンプル */
  private pathProgressValue = 0;
  private pathIndex = 0;
  /** 各個体に最も近い折れ線のサンプル（曲線をたどっている間だけ更新） */
  private boidPathIndex: Int32Array;
  private currentTimeScale = 1;
  /** 群れをほどき始めてからの実時間（負 = まだ始めていない） */
  private disperseElapsed = -1;

  constructor(options: FlockOptions = {}) {
    const introControls = options.introControls ?? null;
    const p = this.params;
    const n = p.n;
    this.count = n;
    this.hz = p.simulationHz;
    this.dt = 1 / this.hz;
    this.stepper = new FixedStepper(this.dt, Infinity);
    this.time = -p.preRollSec;

    const uniform = mulberry32(p.seed);
    this.gaussian = makeGaussian(uniform);

    this.position = new Float32Array(n * 3);
    this.velocity = new Float32Array(n * 3);
    this.previousVelocity = new Float32Array(n * 3);
    this.acceleration = new Float32Array(n * 3);
    this.axis = new Float32Array(n * 3);
    this.speed = new Float32Array(n);
    this.wander = new Float32Array(n * 3);
    this.seeds = new Float32Array(n);
    this.boidPathIndex = new Int32Array(n);
    this.bankWindowSize = Math.max(1, Math.round(p.bankSmoothSec * this.hz));
    this.bankWindow = new Float32Array(n * this.bankWindowSize);

    this.historyLength = Math.ceil(RIBBON_PARAMS.bodySeconds * this.hz) + 4;
    this.historyPosition = new Float32Array(n * this.historyLength * 3);
    this.historySide = new Float32Array(n * this.historyLength * 3);
    this.historyBank = new Float32Array(n * this.historyLength);

    // 各 Ribbon の周回の軸: 主軸に直交するゆらぎを加える
    const [mx0, my0, mz0] = p.orbitAxis;
    const mainLength = Math.hypot(mx0, my0, mz0);
    const mx = mx0 / mainLength;
    const my = my0 / mainLength;
    const mz = mz0 / mainLength;
    const jitterScale = ((p.axisJitterDeg * Math.PI) / 180) * 0.6;

    for (let i = 0; i < n; i += 1) {
      const i3 = i * 3;
      let jx = this.gaussian() * jitterScale;
      let jy = this.gaussian() * jitterScale;
      let jz = this.gaussian() * jitterScale;
      const along = jx * mx + jy * my + jz * mz;
      jx -= along * mx;
      jy -= along * my;
      jz -= along * mz;
      let ax = mx + jx;
      let ay = my + jy;
      let az = mz + jz;
      const axisLength = Math.hypot(ax, ay, az);
      ax /= axisLength;
      ay /= axisLength;
      az /= axisLength;
      this.axis[i3] = ax;
      this.axis[i3 + 1] = ay;
      this.axis[i3 + 2] = az;

      const speed = p.speed * (1 + (uniform() * 2 - 1) * p.speedJitter);
      this.speed[i] = speed;

      // 殻の上から、周回の方向に泳ぎ始める
      let dx = this.gaussian();
      let dy = this.gaussian();
      let dz = this.gaussian();
      const dLength = Math.max(Math.hypot(dx, dy, dz), 1e-9);
      dx /= dLength;
      dy /= dLength;
      dz /= dLength;
      const radius = p.shellRadius + (uniform() * 2 - 1) * 0.2;
      this.position[i3] = dx * radius;
      this.position[i3 + 1] = dy * radius;
      this.position[i3 + 2] = dz * radius;

      let vx = ay * dz - az * dy;
      let vy = az * dx - ax * dz;
      let vz = ax * dy - ay * dx;
      const vLength = Math.max(Math.hypot(vx, vy, vz), 1e-9);
      vx = (vx / vLength) * speed;
      vy = (vy / vLength) * speed;
      vz = (vz / vLength) * speed;
      this.velocity.set([vx, vy, vz], i3);
      this.previousVelocity.set([vx, vy, vz], i3);
    }

    for (let i = 0; i < n; i += 1) this.seeds[i] = uniform();

    // 乱数の消費の順番は、導入の有無で変えない（seed や周回の軸が同じになるように）
    if (introControls) {
      const q = FLOCK_INTRO_PARAMS;
      this.path = buildIntroPath(introControls, q.preRollSec * p.speed + q.leadIn);
      this.introActive = true;
      this.currentTimeScale = q.timeScale;
      this.placeForIntro();
    }

    const preRollSec = introControls ? FLOCK_INTRO_PARAMS.preRollSec : p.preRollSec;
    this.time = -preRollSec;
    const preRollSteps = Math.round(preRollSec * this.hz);
    for (let step = 0; step < preRollSteps; step += 1) this.step();
    this.time = 0;
  }

  /** 導入を始める（導入なしで作ったときは何もしない） */
  startIntro() {
    this.introStarted = true;
  }

  /** 導入を始めたか、導入がないか（群れが動いているか） */
  get moving() {
    return this.introStarted || !this.path;
  }

  private get pathTotal() {
    return this.path ? this.path.lengths[this.path.samples - 1] : 0;
  }

  /**
   * 導入の強さ（1 = 横切っている最中、0 = 通常）。画面を抜けてから曲線の終わりまでで 0 へ戻る。
   * ポインターの影響と、うねり・ロールを弱めるのに使う。
   */
  get introAmount() {
    if (!this.introActive || !this.path) return 0;
    return 1 - smoothstep(this.path.exitLength, this.pathTotal, this.pathProgressValue);
  }

  /** 導入の進み具合（0 = 始点、1 = 曲線の終わり）。導入がなければ 1 */
  get introProgress() {
    if (!this.path) return 1;
    return this.pathProgressValue / Math.max(this.pathTotal, 1e-9);
  }

  /** 画面の上へ抜ける点（exit）での introProgress */
  get introExitProgress() {
    if (!this.path) return 1;
    return this.path.exitLength / Math.max(this.pathTotal, 1e-9);
  }

  /** 開発用: 導入の曲線の表示に使う情報（導入なしで作ったときは null） */
  get introDebugInfo() {
    const path = this.path;
    if (!path) return null;
    const total = this.pathTotal;
    return {
      points: path.points,
      lengths: path.lengths,
      controls: path.controls,
      exitLength: path.exitLength,
      orbitBlendStart: total - FLOCK_INTRO_PARAMS.orbitBlendLength,
      total,
      progressIndex: this.pathIndex,
      active: this.introActive,
    };
  }

  /** 各個体の頭の位置（Orb の中心のローカル座標。xyz を並べたもの。書き換えないこと） */
  get headPositions(): Readonly<Float32Array> {
    return this.position;
  }

  /** 各個体の速度（シミュレーションの時間 1 秒あたり。書き換えないこと） */
  get headVelocities(): Readonly<Float32Array> {
    return this.velocity;
  }

  /** 実時間の 1 秒あたりに進めるシミュレーションの時間 */
  get timeScale() {
    return this.currentTimeScale;
  }

  /** 周回の力の重み（曲線の終わりの orbitBlendLength m で 0 → 1） */
  private get orbitWeight() {
    if (!this.introActive) return 1;
    const total = this.pathTotal;
    return smoothstep(total - FLOCK_INTRO_PARAMS.orbitBlendLength, total, this.pathProgressValue);
  }

  /** 群れをほどく強さ（周回へ移り始めてから disperseSec の間。導入の間は周回の力の重みに合わせて強める） */
  private get disperseAmount() {
    const duration = FLOCK_INTRO_PARAMS.disperseSec;
    if (this.disperseElapsed < 0 || duration <= 0) return 0;
    const remaining = duration - this.disperseElapsed;
    const fade = smoothstep(0, Math.min(3, duration), remaining);
    return (this.introActive ? this.orbitWeight : 1) * fade;
  }

  /** 曲線の手前の端に群れを固めて置き、曲線の向きに泳がせる */
  private placeForIntro() {
    const q = FLOCK_INTRO_PARAMS;
    const pts = this.path!.points;
    let dx = pts[3] - pts[0];
    let dy = pts[4] - pts[1];
    let dz = pts[5] - pts[2];
    const length = Math.max(Math.hypot(dx, dy, dz), 1e-9);
    dx /= length;
    dy /= length;
    dz /= length;
    for (let i = 0; i < this.count; i += 1) {
      const i3 = i * 3;
      const speed = this.speed[i];
      this.position[i3] = pts[0] + this.gaussian() * q.spread;
      this.position[i3 + 1] = pts[1] + this.gaussian() * q.spread;
      this.position[i3 + 2] = pts[2] + this.gaussian() * q.spread;
      for (const target of [this.velocity, this.previousVelocity]) {
        target[i3] = dx * speed;
        target[i3 + 1] = dy * speed;
        target[i3 + 2] = dz * speed;
      }
    }
  }

  /**
   * 先頭の個体の最寄りの点から曲線の上の進み具合を更新し、時間の速さを決める（シミュレーションの1ステップごと）。
   * 進み具合は 1 ステップあたり progressMinRate〜progressMaxRate × 基準の速さ × dt の範囲でしか動かさない。
   */
  private updateIntroProgress(tracked: boolean) {
    const q = FLOCK_INTRO_PARAMS;
    // 時間を速めている間も、ほどく時間は実時間で数える
    if (this.disperseElapsed >= 0) this.disperseElapsed += this.dt / this.currentTimeScale;
    const path = this.path;
    if (!this.introActive || !path) return;

    const lengths = path.lengths;
    const total = this.pathTotal;
    const previous = this.pathProgressValue;
    let lead = previous;
    if (tracked) {
      for (let i = 0; i < this.count; i += 1) lead = Math.max(lead, lengths[this.boidPathIndex[i]]);
    }
    const unit = this.params.speed * this.dt;
    const progress = Math.min(Math.max(lead, previous + q.progressMinRate * unit), previous + q.progressMaxRate * unit, total);
    this.pathProgressValue = progress;
    while (this.pathIndex < path.samples - 1 && lengths[this.pathIndex + 1] <= progress) this.pathIndex += 1;

    this.currentTimeScale = 1 + (q.timeScale - 1) * (1 - smoothstep(path.exitLength, total, progress));
    if (this.orbitWeight > 0 && this.disperseElapsed < 0) this.disperseElapsed = 0;
    // 周回の力へ移り終えたら導入を終える
    if (progress >= total - 1e-4) {
      this.introActive = false;
      this.currentTimeScale = 1;
    }
  }

  /** 群れをほどく間は、個体ごとに速さの差を広げる（-spread..+spread を均等に割り振る） */
  private speedOf(index: number, disperse: number) {
    if (disperse <= 0) return this.speed[index];
    const offset = (index / Math.max(this.count - 1, 1)) * 2 - 1;
    return this.speed[index] * (1 + offset * FLOCK_INTRO_PARAMS.disperseSpeedSpread * disperse);
  }

  /**
   * 経過時間の分、固定の dt で進める。タブの復帰のときなどの大きな飛びは打ち切る。
   * 導入の間は timeScale 倍の速さでシミュレーションの時間を進める。導入を始める前は止めておく。
   */
  advance(deltaSeconds: number) {
    if (!this.moving) return;
    const delta = Math.min(Math.max(deltaSeconds, 0), MAX_FRAME_DELTA);
    this.realTime += delta;
    this.stepper.advance(delta * this.timeScale, () => this.step());
  }

  /** 描画用の時刻。最新の2ステップの間を補間し、表示の fps によらずなめらかにする */
  get renderTime() {
    return this.time - this.dt + this.stepper.remainder;
  }

  /** うねり・ロールの位相に使う実時間（導入で時間を速めても、うねりは速くしない） */
  get animationTime() {
    return this.realTime;
  }

  /**
   * 時刻 `time` に頭が通った位置・side・bank を、履歴から線形補間で取り出す。
   * 履歴の範囲の外は端の値に丸める。`stride` は書き出し先の1点あたりの要素の数（RGBA のテクスチャなら 4）。
   */
  sampleHistory(index: number, time: number, outPosition: Float32Array, outSide: Float32Array, outOffset: number, stride = 3) {
    const back = Math.min(Math.max((this.time - time) * this.hz, 0), this.historyFilled - 1.000001);
    const i0 = Math.floor(back);
    const t = back - i0;
    const length = this.historyLength;
    const slotA = (this.historyHead - i0 + length * 2) % length;
    const slotB = (this.historyHead - i0 - 1 + length * 2) % length;
    const base = index * length;
    const a3 = (base + slotA) * 3;
    const b3 = (base + slotB) * 3;
    const o3 = outOffset * stride;
    for (let c = 0; c < 3; c += 1) {
      outPosition[o3 + c] = this.historyPosition[a3 + c] + (this.historyPosition[b3 + c] - this.historyPosition[a3 + c]) * t;
      outSide[o3 + c] = this.historySide[a3 + c] + (this.historySide[b3 + c] - this.historySide[a3 + c]) * t;
    }
    return this.historyBank[base + slotA] + (this.historyBank[base + slotB] - this.historyBank[base + slotA]) * t;
  }

  private step() {
    const p = this.params;
    const n = this.count;
    const dt = this.dt;
    const pos = this.position;
    const vel = this.velocity;
    const acc = this.acceleration;
    const neighborR2 = p.neighborR * p.neighborR;
    const sepR2 = p.sepR * p.sepR;
    const avoidLimit = p.coreRadius + p.avoidMargin;
    const wanderDecay = dt / p.wanderTau;
    const wanderNoise = Math.sqrt(2 * wanderDecay);
    const orbitWeight = this.orbitWeight;
    const path = this.path;
    const followWeight = this.introActive && path ? 1 - orbitWeight : 0;
    const searchFrom = this.pathIndex - INTRO_SAMPLES_PER_SEGMENT * 2;
    const searchTo = this.pathIndex + INTRO_SAMPLES_PER_SEGMENT * 2;
    const disperse = this.disperseAmount;
    const flocking = 1 - FLOCK_INTRO_PARAMS.disperseFlocking * disperse;

    for (let i = 0; i < n; i += 1) {
      const i3 = i * 3;
      const px = pos[i3];
      const py = pos[i3 + 1];
      const pz = pos[i3 + 2];
      const vx = vel[i3];
      const vy = vel[i3 + 1];
      const vz = vel[i3 + 2];
      const speed = this.speedOf(i, disperse);

      const distanceToCenter = Math.hypot(px, py, pz);
      const inverseDistance = 1 / Math.max(distanceToCenter, 1e-9);
      const rx = px * inverseDistance;
      const ry = py * inverseDistance;
      const rz = pz * inverseDistance;

      let sepX = 0;
      let sepY = 0;
      let sepZ = 0;
      let alignX = 0;
      let alignY = 0;
      let alignZ = 0;
      let cohX = 0;
      let cohY = 0;
      let cohZ = 0;
      let neighbors = 0;
      let close = false;

      for (let j = 0; j < n; j += 1) {
        if (j === i) continue;
        const j3 = j * 3;
        const dx = px - pos[j3];
        const dy = py - pos[j3 + 1];
        const dz = pz - pos[j3 + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < neighborR2) {
          neighbors += 1;
          alignX += vel[j3];
          alignY += vel[j3 + 1];
          alignZ += vel[j3 + 2];
          cohX += pos[j3];
          cohY += pos[j3 + 1];
          cohZ += pos[j3 + 2];
        }
        if (d2 < sepR2) {
          close = true;
          const inverseSquare = 1 / Math.max(d2, 1e-12);
          sepX += dx * inverseSquare;
          sepY += dy * inverseSquare;
          sepZ += dz * inverseSquare;
        }
      }

      let ax = 0;
      let ay = 0;
      let az = 0;
      // steer(): 望む向き × 自分の速さ − 今の速度
      const steer = (x: number, y: number, z: number, weight: number) => {
        const length = Math.max(Math.hypot(x, y, z), 1e-9);
        ax += ((x / length) * speed - vx) * weight;
        ay += ((y / length) * speed - vy) * weight;
        az += ((z / length) * speed - vz) * weight;
      };

      // 分離
      if (close) steer(sepX, sepY, sepZ, p.wSep);
      if (neighbors > 0) {
        // 整列
        steer(alignX / neighbors, alignY / neighbors, alignZ / neighbors, p.wAlign * flocking);
        // 結合
        steer(cohX / neighbors - px, cohY / neighbors - py, cohZ / neighbors - pz, p.wCoh * flocking);
      }
      // Orb のまわりを周回する（導入の間は弱める）
      const kx = this.axis[i3];
      const ky = this.axis[i3 + 1];
      const kz = this.axis[i3 + 2];
      if (orbitWeight > 0) steer(ky * rz - kz * ry, kz * rx - kx * rz, kx * ry - ky * rx, p.wOrbit * orbitWeight);
      // 好みの殻の半径に留まる（導入の間は弱める）
      const shell = (distanceToCenter - p.shellRadius) * p.wShell * orbitWeight;
      ax -= rx * shell;
      ay -= ry * shell;
      az -= rz * shell;
      // Orb の中へ入らない
      const push = Math.max((avoidLimit - distanceToCenter) / p.avoidMargin, 0) * p.wAvoid * speed;
      ax += rx * push;
      ay += ry * push;
      az += rz * push;
      // なめらかな wander（Ornstein-Uhlenbeck）
      for (let c = 0; c < 3; c += 1) {
        this.wander[i3 + c] = this.wander[i3 + c] * (1 - wanderDecay) + this.gaussian() * wanderNoise;
      }
      ax += this.wander[i3] * p.wWander;
      ay += this.wander[i3 + 1] * p.wWander;
      az += this.wander[i3 + 2] * p.wWander;
      // 導入: 曲線の接線の方向へ泳ぎ、曲線から離れすぎないようにする
      if (followWeight > 0 && path) {
        const pts = path.points;
        const nearest = nearestPathSample(path, px, py, pz, searchFrom, searchTo);
        this.boidPathIndex[i] = nearest;
        const ahead = Math.min(nearest + FLOCK_INTRO_PARAMS.lookAhead, path.samples - 1);
        const behind = Math.max(Math.min(nearest, ahead - 1), 0);
        steer(
          pts[ahead * 3] - pts[behind * 3],
          pts[ahead * 3 + 1] - pts[behind * 3 + 1],
          pts[ahead * 3 + 2] - pts[behind * 3 + 2],
          FLOCK_INTRO_PARAMS.wFollow * followWeight,
        );
        const pull = FLOCK_INTRO_PARAMS.wPath * followWeight;
        ax += (pts[nearest * 3] - px) * pull;
        ay += (pts[nearest * 3 + 1] - py) * pull;
        az += (pts[nearest * 3 + 2] - pz) * pull;
      }

      const accLength = Math.hypot(ax, ay, az);
      if (accLength > p.maxAcc) {
        const scale = p.maxAcc / accLength;
        ax *= scale;
        ay *= scale;
        az *= scale;
      }
      acc[i3] = ax;
      acc[i3 + 1] = ay;
      acc[i3 + 2] = az;
    }

    for (let i = 0; i < n; i += 1) {
      const i3 = i * 3;
      const speed = this.speedOf(i, disperse);
      this.previousVelocity[i3] = vel[i3];
      this.previousVelocity[i3 + 1] = vel[i3 + 1];
      this.previousVelocity[i3 + 2] = vel[i3 + 2];
      let vx = vel[i3] + acc[i3] * dt;
      let vy = vel[i3 + 1] + acc[i3 + 1] * dt;
      let vz = vel[i3 + 2] + acc[i3 + 2] * dt;
      const currentSpeed = Math.hypot(vx, vy, vz);
      const clampedSpeed = Math.min(Math.max(currentSpeed, 0.6 * speed), 1.4 * speed);
      const scale = clampedSpeed / Math.max(currentSpeed, 1e-9);
      vx *= scale;
      vy *= scale;
      vz *= scale;
      vel[i3] = vx;
      vel[i3 + 1] = vy;
      vel[i3 + 2] = vz;
      pos[i3] += vx * dt;
      pos[i3 + 1] += vy * dt;
      pos[i3 + 2] += vz * dt;
    }

    this.time += dt;
    this.recordHistory();
    this.updateIntroProgress(followWeight > 0);
  }

  /** orientation() に当たる: side = r̂ × t、bank = atan(横の加速度·side / bankG) をならす */
  private recordHistory() {
    const p = this.params;
    const n = this.count;
    const length = this.historyLength;
    this.historyHead = (this.historyHead + 1) % length;
    this.historyFilled = Math.min(this.historyFilled + 1, length);
    const windowSize = this.bankWindowSize;
    const windowSlot = this.bankWindowIndex;
    this.bankWindowIndex = (this.bankWindowIndex + 1) % windowSize;

    for (let i = 0; i < n; i += 1) {
      const i3 = i * 3;
      const px = this.position[i3];
      const py = this.position[i3 + 1];
      const pz = this.position[i3 + 2];
      const vx = this.velocity[i3];
      const vy = this.velocity[i3 + 1];
      const vz = this.velocity[i3 + 2];
      const vLength = Math.max(Math.hypot(vx, vy, vz), 1e-9);
      const tx = vx / vLength;
      const ty = vy / vLength;
      const tz = vz / vLength;
      const rLength = Math.max(Math.hypot(px, py, pz), 1e-9);
      const rx = px / rLength;
      const ry = py / rLength;
      const rz = pz / rLength;
      let sx = ry * tz - rz * ty;
      let sy = rz * tx - rx * tz;
      let sz = rx * ty - ry * tx;
      const sLength = Math.max(Math.hypot(sx, sy, sz), 1e-9);
      sx /= sLength;
      sy /= sLength;
      sz /= sLength;

      // Blender は中心差分と前後対称の移動平均。リアルタイムでは後方差分と後方の移動平均で近似する
      const ax = (vx - this.previousVelocity[i3]) / this.dt;
      const ay = (vy - this.previousVelocity[i3 + 1]) / this.dt;
      const az = (vz - this.previousVelocity[i3 + 2]) / this.dt;
      const along = ax * tx + ay * ty + az * tz;
      const lateralSide = (ax - along * tx) * sx + (ay - along * ty) * sy + (az - along * tz) * sz;
      this.bankWindow[i * windowSize + windowSlot] = Math.atan(lateralSide / p.bankG);
      let bank = 0;
      for (let k = 0; k < windowSize; k += 1) bank += this.bankWindow[i * windowSize + k];
      bank /= windowSize;

      const slot = i * length + this.historyHead;
      this.historyPosition[slot * 3] = px;
      this.historyPosition[slot * 3 + 1] = py;
      this.historyPosition[slot * 3 + 2] = pz;
      this.historySide[slot * 3] = sx;
      this.historySide[slot * 3 + 1] = sy;
      this.historySide[slot * 3 + 2] = sz;
      this.historyBank[slot] = bank;
    }
  }
}
