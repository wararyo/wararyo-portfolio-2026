import * as THREE from 'three';
import type { Flock } from '../hero/flock/Flock.ts';

/*
 * 開発用: 導入の曲線を重ねて表示する（`?introDebug=1`。開発サーバーでだけ読み込む）。
 *
 * - 曲線: 速めている区間 = 橙、遅くしていく区間 = 黄、周回の力へ移る区間 = 緑
 * - 制御点: コードの上の名前（start / exit / waypoints[n]）と、Orb の中心のローカル座標をラベルで出す
 * - 白い点: 進み具合（先頭の個体が曲線のどこまで来たか）
 * - 灰色の輪: 周回の殻（半径 shellRadius）を、Orb のまわりに水平に描いたもの
 *
 * 曲線と制御点は root のローカル座標なので、root の行列をそのまま使う。
 * 屈折のパスに映り込まないよう、本体とは別のシーンに入れて、最後に重ねて描く。
 */

type IntroDebugInfo = NonNullable<Flock['introDebugInfo']>;

const COLOR_FAST = new THREE.Color('#ff5a1f');
const COLOR_DECELERATE = new THREE.Color('#e6b800');
const COLOR_ORBIT = new THREE.Color('#1f9d4a');
const controlNames = (count: number) => [
  '(start の手前・自動)',
  'start',
  'exit',
  ...Array.from({ length: Math.max(count - 3, 0) }, (_, i) => `waypoints[${i}]`),
];

export class IntroDebugOverlay {
  readonly scene = new THREE.Scene();
  private readonly group = new THREE.Group();
  private readonly labelLayer: HTMLDivElement;
  private readonly labels: HTMLDivElement[] = [];
  private readonly marker: THREE.Points;
  private readonly projected = new THREE.Vector3();
  private controls: ReadonlyArray<readonly [number, number, number]> = [];
  private pathLine: THREE.Line | null = null;
  private controlPoints: THREE.Points | null = null;

  constructor(shellRadius: number) {
    this.group.matrixAutoUpdate = false;
    this.scene.add(this.group);

    // 背景（HomeBackdrop）はぼかしをかけるので、ラベルは画面に固定した別の層に出す
    this.labelLayer = document.createElement('div');
    Object.assign(this.labelLayer.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '1000',
      pointerEvents: 'none',
      overflow: 'hidden',
      font: '11px/1.35 ui-monospace, SFMono-Regular, Consolas, monospace',
      color: '#1d2a22',
    });
    const hint = document.createElement('div');
    hint.textContent = 'introDebug: R で導入をやり直す / 橙=速めている 黄=遅くしていく 緑=周回へ移る 白=進み具合（先頭）';
    Object.assign(hint.style, {
      position: 'absolute',
      left: '50%',
      bottom: '12px',
      transform: 'translateX(-50%)',
      padding: '4px 8px',
      background: 'rgba(255, 255, 255, 0.82)',
      borderRadius: '4px',
      whiteSpace: 'nowrap',
    });
    this.labelLayer.appendChild(hint);
    document.body.appendChild(this.labelLayer);

    const ring = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 96 }, (_, i) => {
          const angle = (i / 96) * Math.PI * 2;
          return new THREE.Vector3(Math.cos(angle) * shellRadius, 0, Math.sin(angle) * shellRadius);
        }),
      ),
      new THREE.LineBasicMaterial({ color: 0x6f7d72, transparent: true, opacity: 0.6, depthTest: false }),
    );
    ring.renderOrder = 10;
    this.group.add(ring);

    this.marker = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)),
      new THREE.PointsMaterial({ color: 0xffffff, size: 12, sizeAttenuation: false, depthTest: false }),
    );
    this.marker.renderOrder = 12;
    this.group.add(this.marker);
  }

  /** 曲線を作り直す（導入をやり直したとき） */
  setPath(info: IntroDebugInfo | null) {
    for (const object of [this.pathLine, this.controlPoints]) {
      if (!object) continue;
      this.group.remove(object);
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    }
    this.pathLine = null;
    this.controlPoints = null;
    for (const label of this.labels) label.remove();
    this.labels.length = 0;
    this.controls = [];
    if (!info) return;

    const count = info.lengths.length;
    const colors = new Float32Array(count * 3);
    const color = new THREE.Color();
    for (let i = 0; i < count; i += 1) {
      const s = info.lengths[i];
      if (s >= info.orbitBlendStart) color.copy(COLOR_ORBIT);
      else if (s <= info.exitLength) color.copy(COLOR_FAST);
      else {
        const t = (s - info.exitLength) / Math.max(info.orbitBlendStart - info.exitLength, 1e-6);
        color.copy(COLOR_FAST).lerp(COLOR_DECELERATE, Math.min(t * 1.6, 1));
      }
      color.toArray(colors, i * 3);
    }
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', new THREE.BufferAttribute(info.points.slice(), 3));
    lineGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.pathLine = new THREE.Line(lineGeometry, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }));
    this.pathLine.renderOrder = 11;
    this.group.add(this.pathLine);

    this.controls = info.controls;
    const controlPositions = new Float32Array(info.controls.flat());
    this.controlPoints = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(controlPositions, 3)),
      new THREE.PointsMaterial({ color: 0x1d2a22, size: 9, sizeAttenuation: false, depthTest: false }),
    );
    this.controlPoints.renderOrder = 12;
    this.group.add(this.controlPoints);

    const names = controlNames(info.controls.length);
    info.controls.forEach((point, index) => {
      const label = document.createElement('div');
      label.textContent = `${names[index]}  [${point.map((v) => v.toFixed(2)).join(', ')}]`;
      Object.assign(label.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        padding: '2px 6px',
        background: 'rgba(255, 255, 255, 0.82)',
        borderRadius: '3px',
        whiteSpace: 'nowrap',
        opacity: index === 0 ? '0.55' : '1',
      });
      this.labelLayer.appendChild(label);
      this.labels.push(label);
    });

    console.info(
      '[introDebug] 曲線の制御点（Orb の中心のローカル座標）',
      Object.fromEntries(info.controls.map((point, i) => [names[i], point.map((v) => Number(v.toFixed(3)))])),
    );
  }

  /** root の行列に合わせ、ラベルと進み具合の印を動かす。width・height は canvas の CSS のピクセル */
  update(root: THREE.Object3D, camera: THREE.Camera, flock: Flock | null, width: number, height: number) {
    this.group.matrix.copy(root.matrixWorld);
    this.group.matrixWorldNeedsUpdate = true;

    const info = flock?.introDebugInfo ?? null;
    const markerPosition = this.marker.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.marker.visible = Boolean(info?.active);
    if (info) {
      const i = info.progressIndex;
      markerPosition.setXYZ(0, info.points[i * 3], info.points[i * 3 + 1], info.points[i * 3 + 2]);
      markerPosition.needsUpdate = true;
    }

    this.controls.forEach((point, index) => {
      const label = this.labels[index];
      this.projected.set(point[0], point[1], point[2]).applyMatrix4(root.matrixWorld).project(camera);
      label.style.display = this.projected.z < 1 && this.projected.z > -1 ? 'block' : 'none';
      const x = ((this.projected.x + 1) / 2) * width;
      const y = ((1 - this.projected.y) / 2) * height;
      // 画面の外の点は、端に寄せて点線の枠で出す
      const clampedX = Math.min(Math.max(x, 8), width - 8);
      const clampedY = Math.min(Math.max(y, 8), height - 8);
      const offscreen = clampedX !== x || clampedY !== y;
      // 隣り合う点のラベルが重ならないよう、上下交互に出す
      const offsetY = index % 2 === 0 ? '-140%' : '40%';
      label.style.transform = `translate(${clampedX}px, ${clampedY}px) translate(-50%, ${offsetY})`;
      label.style.outline = offscreen ? '1px dashed rgba(29, 42, 34, 0.5)' : 'none';
    });
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.scene, camera);
    renderer.autoClear = autoClear;
  }

  dispose() {
    this.setPath(null);
    this.scene.traverse((object) => {
      if (object instanceof THREE.Line || object instanceof THREE.Points) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
    this.labelLayer.remove();
  }
}
