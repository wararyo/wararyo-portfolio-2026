// WebGL2 のコンテキストの作り方。three に依存しない（起動の判定から使うため）。

/** 能力判定と renderer で同じ属性を使う（MSAA などは、コンテキストを作るときにしか決められない） */
export const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: false,
  antialias: true,
  depth: true,
  stencil: false,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
};

/**
 * WebGL2 のコンテキストを作る。使えなければ null。判定に使ったコンテキストを、そのまま描画に使う。
 * @param overrides 属性を変えるとき（Featured の canvas は、カードの上に重ねるので alpha: true にする）
 */
export function createWebGL2Context(
  canvas: HTMLCanvasElement,
  overrides: Partial<WebGLContextAttributes> = {},
): WebGL2RenderingContext | null {
  try {
    return canvas.getContext('webgl2', { ...CONTEXT_ATTRIBUTES, ...overrides });
  } catch {
    return null;
  }
}
