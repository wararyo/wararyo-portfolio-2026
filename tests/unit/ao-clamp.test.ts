import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { clampAoMap, clampAoMapsIn, clampedAoMapFragment } from '../../src/webgl/featured/ao-clamp.ts';

// AO を 0〜1 に収める（2026-12-11。AO の強さ 3 で、暗い所がマイナスになって白く見えていた）

describe('AO の clamp', () => {
  it('three の aomap_fragment に clamp を足せる（three を上げて形が変わったら、ここで気づく）', () => {
    const chunk = clampedAoMapFragment();
    expect(chunk).toMatch(/float ambientOcclusion = clamp\( .+, 0\.0, 1\.0 \);/);
    expect(() => clampedAoMapFragment('// ambientOcclusion の行がない')).toThrow();
  });

  it('aoMap を持つ材質だけに掛け、元の onBeforeCompile も残す', () => {
    const ao = new THREE.Texture();
    const withAo = new THREE.MeshStandardMaterial({ aoMap: ao });
    const calls: string[] = [];
    withAo.onBeforeCompile = (shader) => {
      calls.push('previous');
      shader.fragmentShader += '\n// previous';
    };
    withAo.customProgramCacheKey = () => 'previous-key';
    const withoutAo = new THREE.MeshStandardMaterial();
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), withAo), new THREE.Mesh(new THREE.BoxGeometry(), [withoutAo, withAo]));
    clampAoMapsIn(root);
    // 同じ材質に2回掛けても、重ならない
    clampAoMap(withAo);

    const shader = { fragmentShader: '#include <aomap_fragment>', vertexShader: '', uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    withAo.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(calls).toEqual(['previous']);
    expect(shader.fragmentShader).toContain('clamp(');
    expect(shader.fragmentShader).toContain('// previous');
    expect(shader.fragmentShader).not.toContain('#include <aomap_fragment>');
    expect(withAo.customProgramCacheKey()).toBe('previous-key|featured-ao-clamp-v1');
    expect(withoutAo.customProgramCacheKey()).not.toContain('featured-ao-clamp');
  });
});
