// 小さな数学の関数。three に依存しない。

/** edge0 から edge1 の間で 0 から 1 へなめらかに変わる値 */
export function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.min(Math.max((x - edge0) / Math.max(edge1 - edge0, 1e-9), 0), 1);
  return t * t * (3 - 2 * t);
}
