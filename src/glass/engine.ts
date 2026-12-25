import { gpuBudget } from "./gpuBudget";
import { vertexSource, fragmentSource } from "./optics.glsl";

export interface Optics {
  quality: "ultra" | "balanced";
  wallpaper: string;
  bg: string;
  accent: string;
  incoming: string;
  strength: number;
  fringe: number;
  wallBlur: number;
  flat: boolean;
  motion: boolean;
}
type Frame = { x: number; y: number; w: number; h: number; radius: number };
const surfaceNodes = new Set<HTMLElement>();
let onSurfaces: (() => void) | undefined;
export function attachSurface(node: HTMLElement) {
  surfaceNodes.add(node);
  onSurfaces?.();
  return () => {
    surfaceNodes.delete(node);
    onSurfaces?.();
  };
}
const rgb = (s: string) =>
  [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
function shader(gl: WebGLRenderingContext, type: number, code: string) {
  const s = gl.createShader(type);
  if (!s) throw Error("shader");
  gl.shaderSource(s, code);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    throw Error("compile");
  }
  return s;
}
export function openGlass(canvas: HTMLCanvasElement, initial: Optics) {
  const root = document.documentElement;
  const gl = canvas.getContext("webgl", {
    depth: false,
    stencil: false,
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const resources: (() => void)[] = [];
  try {
    const use = <T>(handle: T | null, dispose: (x: T) => void) => {
      if (handle === null) throw Error("WebGL resource");
      resources.push(() => dispose(handle));
      return handle;
    };
    const vs = use(shader(gl, gl.VERTEX_SHADER, vertexSource), (s) =>
        gl.deleteShader(s),
      ),
      fs = use(shader(gl, gl.FRAGMENT_SHADER, fragmentSource), (s) =>
        gl.deleteShader(s),
      );
    const program = use(gl.createProgram(), (p) => gl.deleteProgram(p));
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error("link");
    gl.useProgram(program);
    const u = Object.fromEntries(
      [
        "rect",
        "viewport",
        "pointer",
        "imgSize",
        "base",
        "tint",
        "incoming",
        "photo",
        "hasPhoto",
        "radius",
        "strength",
        "dispersion",
        "pressed",
        "soft",
        "darkFlat",
        "adaptive",
      ].map((n) => [n, gl.getUniformLocation(program, n)]),
    );
    const vbo = use(gl.createBuffer(), (b) => gl.deleteBuffer(b));
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const pos = gl.getAttribLocation(program, "corner");
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(pos);
    const tex = use(gl.createTexture(), (t) => gl.deleteTexture(t));
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, param, gl.CLAMP_TO_EDGE);
    for (const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, param, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 255]),
    );
    const governor = gpuBudget(gl);
    resources.push(() => governor.close());
    const limit = Math.min(
      8192,
      gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    );
    let settings = initial,
      frames: Frame[] = [],
      geometryDirty = true,
      dirty = true,
      disposed = false,
      raf = 0,
      last = 0;
    let x = -400,
      y = -400,
      down = 0,
      image: HTMLImageElement | null = null,
      loaded = false,
      iw = 1,
      ih = 1,
      lastWall: string | undefined;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const canMove = () => !reduce.matches && settings.motion;
    const request = (geometry = false) => {
      dirty = true;
      if (geometry) geometryDirty = true;
      if (!raf && !disposed && !document.hidden)
        raf = requestAnimationFrame(paint);
    };
    function setWallpaper(src: string) {
      if (lastWall === src) return;
      lastWall = src;
      loaded = false;
      if (image) {
        image.onload = null;
        image.onerror = null;
        image = null;
      }
      root.style.removeProperty("--wall-tint");
      // Drop the old profile's texture immediately instead of retaining a photo
      // after its removal or while the next wallpaper is being decoded.
      gl!.bindTexture(gl!.TEXTURE_2D, tex);
      gl!.texImage2D(
        gl!.TEXTURE_2D,
        0,
        gl!.RGBA,
        1,
        1,
        0,
        gl!.RGBA,
        gl!.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 255]),
      );
      if (!src) return;
      const img = new Image();
      image = img;
      img.decoding = "async";
      img.onload = async () => {
        if (
          disposed ||
          image !== img ||
          !img.width ||
          !img.height ||
          img.width > 8192 ||
          img.height > 8192 ||
          img.width * img.height > 24_000_000
        )
          return;
        try {
          // Bound texture memory independently of the CSS wallpaper. Preserve
          // cover UVs using the original image dimensions after resampling.
          const cap = Math.min(
            limit,
            settings.quality === "ultra" ? 3072 : 2048,
          );
          const ratio = Math.min(
            1,
            cap / Math.max(img.width, img.height),
            Math.sqrt(4_000_000 / (img.width * img.height)),
          );
          let scaled: ImageBitmap | undefined;
          if (ratio < 1) {
            if (typeof createImageBitmap !== "function") return;
            scaled = await createImageBitmap(img, {
              resizeWidth: Math.max(1, Math.round(img.width * ratio)),
              resizeHeight: Math.max(1, Math.round(img.height * ratio)),
              resizeQuality: "high",
            });
          }
          try {
            if (disposed || image !== img || gl!.isContextLost()) return;
            gl!.bindTexture(gl!.TEXTURE_2D, tex);
            gl!.texImage2D(
              gl!.TEXTURE_2D,
              0,
              gl!.RGBA,
              gl!.RGBA,
              gl!.UNSIGNED_BYTE,
              scaled || img,
            );
            loaded = gl!.getError() === gl!.NO_ERROR;
            iw = img.width;
            ih = img.height;
          } finally {
            scaled?.close();
          }
          // One deliberately downsampled wallpaper swatch per import. No UI
          // framebuffer capture, no per-frame readback and no Canvas 2D.
          if (loaded && typeof createImageBitmap === "function") {
            void createImageBitmap(img, {
              resizeWidth: 1,
              resizeHeight: 1,
              resizeQuality: "high",
            })
              .then((bitmap) => {
                if (disposed || image !== img || gl!.isContextLost()) {
                  bitmap.close();
                  return;
                }
                const swatch = gl!.createTexture(),
                  fb = gl!.createFramebuffer();
                try {
                  gl!.bindTexture(gl!.TEXTURE_2D, swatch);
                  gl!.texImage2D(
                    gl!.TEXTURE_2D,
                    0,
                    gl!.RGBA,
                    gl!.RGBA,
                    gl!.UNSIGNED_BYTE,
                    bitmap,
                  );
                  gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb);
                  gl!.framebufferTexture2D(
                    gl!.FRAMEBUFFER,
                    gl!.COLOR_ATTACHMENT0,
                    gl!.TEXTURE_2D,
                    swatch,
                    0,
                  );
                  if (
                    gl!.checkFramebufferStatus(gl!.FRAMEBUFFER) ===
                    gl!.FRAMEBUFFER_COMPLETE
                  ) {
                    const pixel = new Uint8Array(4);
                    gl!.readPixels(
                      0,
                      0,
                      1,
                      1,
                      gl!.RGBA,
                      gl!.UNSIGNED_BYTE,
                      pixel,
                    );
                    if (pixel[3] > 127)
                      root.style.setProperty(
                        "--wall-tint",
                        `rgb(${pixel[0]} ${pixel[1]} ${pixel[2]})`,
                      );
                  }
                } finally {
                  gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
                  gl!.bindTexture(gl!.TEXTURE_2D, tex);
                  gl!.deleteFramebuffer(fb);
                  gl!.deleteTexture(swatch);
                  bitmap.close();
                }
              })
              .catch(() => {});
          }
        } catch {
          loaded = false;
        }
        request();
      };
      img.src = src;
    }
    function measure() {
      const all = Array.from(surfaceNodes).filter((n) => n.isConnected);
      const modal = all.filter((n) => n.closest(".overlay,[role=dialog]"));
      const shown = modal.length ? modal : all;
      frames = shown
        .slice(-16)
        .map((n) => {
          const { x, y, width: w, height: h } = n.getBoundingClientRect();
          return {
            x,
            y,
            w,
            h,
            radius: parseFloat(getComputedStyle(n).borderTopLeftRadius) || 0,
          };
        })
        .filter(
          (f) =>
            f.w > 2 &&
            f.h > 2 &&
            f.y < innerHeight &&
            f.x < innerWidth &&
            f.x + f.w > 0 &&
            f.y + f.h > 0,
        );
      geometryDirty = false;
    }
    function paint(now: number) {
      raf = 0;
      if (disposed || document.hidden || gl!.isContextLost()) return;
      // Event-driven rendering, with a ceiling for fast trackpads. No idle loop.
      if (now - last < (settings.quality === "ultra" ? 16 : 32)) {
        raf = requestAnimationFrame(paint);
        return;
      }
      if (!dirty) return;
      dirty = false;
      last = now;
      const w = innerWidth,
        h = innerHeight;
      if (!w || !h) return;
      const d =
        Math.min(
          devicePixelRatio,
          settings.quality === "ultra" ? 1.75 : 1.05,
          Math.sqrt(4_000_000 / (w * h)),
        ) * governor.factor();
      const cw = Math.max(1, Math.round(w * d)),
        ch = Math.max(1, Math.round(h * d));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        geometryDirty = true;
      }
      if (geometryDirty) measure();
      gl!.viewport(0, 0, cw, ch);
      gl!.disable(gl!.SCISSOR_TEST);
      gl!.clearColor(0, 0, 0, 0);
      gl!.clear(gl!.COLOR_BUFFER_BIT);
      if (!frames.length || (settings.wallpaper && !loaded)) return;
      gl!.uniform2f(u.viewport, w, h);
      gl!.uniform2f(
        u.pointer,
        canMove() ? x : w * 0.23,
        canMove() ? y : h * 0.1,
      );
      gl!.uniform3fv(u.base, rgb(settings.bg));
      gl!.uniform3fv(u.tint, rgb(settings.accent));
      gl!.uniform3fv(u.incoming, rgb(settings.incoming));
      gl!.uniform1f(u.darkFlat, +settings.flat);
      gl!.uniform1f(u.adaptive, loaded ? 1 : 0);
      gl!.uniform1f(u.hasPhoto, loaded ? 1 : 0);
      gl!.uniform2f(u.imgSize, iw, ih);
      gl!.uniform1f(u.strength, settings.strength / 100);
      gl!.uniform1f(
        u.dispersion,
        settings.quality === "ultra" ? settings.fringe / 100 : 0,
      );
      gl!.uniform1f(u.soft, settings.wallBlur);
      gl!.uniform1f(u.pressed, canMove() ? down : 0);
      governor.begin(settings.quality === "ultra");
      gl!.enable(gl!.SCISSOR_TEST);
      for (const f of frames) {
        gl!.uniform4f(u.rect, f.x, f.y, f.w, f.h);
        gl!.uniform1f(u.radius, f.radius);
        // Four non-overlapping scissors skip the entire interior of each panel.
        const s = Math.min(f.w / 2, f.h / 2, Math.ceil(13 + f.radius));
        const strips = [
          [0, 0, f.w, s],
          [0, f.h - s, f.w, s],
          [0, s, s, f.h - 2 * s],
          [f.w - s, s, s, f.h - 2 * s],
        ];
        for (const [left, top, ww, hh] of strips) {
          if (ww <= 0 || hh <= 0) continue;
          const l = Math.floor(((f.x + left) * cw) / w),
            r = Math.ceil(((f.x + left + ww) * cw) / w);
          const b = Math.floor(((h - f.y - top - hh) * ch) / h),
            t = Math.ceil(((h - f.y - top) * ch) / h);
          gl!.scissor(l, b, r - l, t - b);
          gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
        }
      }
      gl!.disable(gl!.SCISSOR_TEST);
      governor.end();
    }
    const geometry = () => request(true);
    const observer = new ResizeObserver(geometry);
    function connect() {
      observer.disconnect();
      surfaceNodes.forEach((n) => observer.observe(n));
      geometry();
    }
    onSurfaces = connect;
    connect();
    const pointer = (event: PointerEvent) => {
      if (canMove() && event.pointerType !== "touch") {
        x = event.clientX;
        y = event.clientY;
        request();
      }
    };
    const press = (event: PointerEvent) => {
      if (canMove()) {
        down = event.type === "pointerdown" ? 1 : 0;
        request();
      }
    };
    const leave = () => {
      down = 0;
      x = -400;
      y = -400;
      request();
    };
    window.addEventListener("resize", geometry);
    window.addEventListener("pointermove", pointer, { passive: true });
    window.addEventListener("pointerdown", press, { passive: true });
    window.addEventListener("pointerup", press, { passive: true });
    window.addEventListener("pointercancel", leave);
    window.addEventListener("blur", leave);
    document.addEventListener("visibilitychange", geometry);
    reduce.addEventListener("change", geometry);
    // Pick up final geometry after a compositor-driven entrance or drawer transition.
    const surfaceSettled = (event: Event) => {
      if (event.target instanceof HTMLElement && surfaceNodes.has(event.target))
        geometry();
    };
    document.addEventListener("animationend", surfaceSettled);
    document.addEventListener("transitionend", surfaceSettled);
    const lost = (e: Event) => {
      e.preventDefault();
      canvas.hidden = true;
      root.dataset.glassRenderer = "frosted";
    };
    canvas.addEventListener("webglcontextlost", lost);
    root.dataset.glassRenderer = "webgl";
    canvas.hidden = false;
    setWallpaper(initial.wallpaper);
    request(true);
    return {
      update(next: Optics) {
        settings = next;
        setWallpaper(next.wallpaper);
        request(true);
      },
      close() {
        disposed = true;
        cancelAnimationFrame(raf);
        onSurfaces = undefined;
        observer.disconnect();
        if (image) {
          image.onload = null;
          image.onerror = null;
        }
        window.removeEventListener("resize", geometry);
        window.removeEventListener("pointermove", pointer);
        window.removeEventListener("pointerdown", press);
        window.removeEventListener("pointerup", press);
        window.removeEventListener("pointercancel", leave);
        window.removeEventListener("blur", leave);
        document.removeEventListener("visibilitychange", geometry);
        document.removeEventListener("transitionend", surfaceSettled);
        document.removeEventListener("animationend", surfaceSettled);
        reduce.removeEventListener("change", geometry);
        canvas.removeEventListener("webglcontextlost", lost);
        resources.reverse().forEach((fn) => fn());
        root.style.removeProperty("--wall-tint");
        root.dataset.glassRenderer = "frosted";
      },
    };
  } catch {
    resources.reverse().forEach((fn) => fn());
    return null;
  }
}
