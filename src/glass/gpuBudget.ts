// Non-blocking GPU time samples; no gl.finish(), forced sync, or idle timer.
export function budgetAfter(scale: number, ms: number, target: number) {
  if (!Number.isFinite(ms) || ms <= 0) return scale;
  if (ms > target * 1.5) return Math.max(0.6, scale - 0.12);
  if (ms < target * 0.55) return Math.min(1, scale + 0.04);
  return scale;
}
interface TimerExt {
  TIME_ELAPSED_EXT: number;
  QUERY_RESULT_AVAILABLE_EXT: number;
  QUERY_RESULT_EXT: number;
  GPU_DISJOINT_EXT: number;
  createQueryEXT(): object | null;
  deleteQueryEXT(q: object): void;
  beginQueryEXT(kind: number, q: object): void;
  endQueryEXT(kind: number): void;
  getQueryObjectEXT(q: object, param: number): unknown;
}
export function gpuBudget(gl: WebGLRenderingContext) {
  const ext = gl.getExtension("EXT_disjoint_timer_query") as TimerExt | null;
  let query: object | null = null,
    active = false,
    frames = 0,
    resolution = 1;
  const clear = () => {
    if (query && ext) ext.deleteQueryEXT(query);
    query = null;
  };
  return {
    factor() {
      return resolution;
    },
    begin(ultra: boolean) {
      if (!ext) return;
      if (
        query &&
        ext.getQueryObjectEXT(query, ext.QUERY_RESULT_AVAILABLE_EXT)
      ) {
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT))
          resolution = budgetAfter(
            resolution,
            Number(ext.getQueryObjectEXT(query, ext.QUERY_RESULT_EXT)) / 1e6,
            ultra ? 5 : 3.5,
          );
        clear();
      }
      if (++frames % 16 !== 0 || query) return;
      query = ext.createQueryEXT();
      if (query) {
        ext.beginQueryEXT(ext.TIME_ELAPSED_EXT, query);
        active = true;
      }
    },
    end() {
      if (ext && active) {
        ext.endQueryEXT(ext.TIME_ELAPSED_EXT);
        active = false;
      }
    },
    close() {
      clear();
    },
  };
}
