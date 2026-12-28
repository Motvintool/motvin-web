/**
 * Effects on the graphics card, as Figma draws them: a layer with a blur, shadow or glow (or a see-through group) is
 * drawn into its own picture, only as big as it and its effects reach; the effects are worked out on that picture
 * (blurs at a smaller size when they're wide, so a big blur costs no more than a small one); then the picture is put
 * back where the layer sits, faded by its opacity. The steps follow the SVG filters the editor makes (warp's
 * filterChain), in sRGB like them, so the card and the exported SVG look the same.
 */
import type { CardEffect, FxLayer } from './scene';

/**
 * A picture on the card: `ox`, `oy` the device pixel (from the canvas's bottom left) of its first texel, `s` its
 * scale, `vw` × `vh` the device pixels it covers (it may lie past the canvas: the tiles round the screen do).
 */
export type Target = {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture | null;
  rbs: WebGLRenderbuffer[];
  tw: number;
  th: number;
  ox: number;
  oy: number;
  s: number;
  vw: number;
  vh: number;
  busy: boolean;
};

/** A box of device pixels, from the canvas's bottom left: [x0, y0, x1, y1]. */
export type Rect = [number, number, number, number];

const VS = `#version 300 es
in vec2 a_pos;
uniform vec4 u_rect;
out vec2 v_px;
void main() {
  v_px = a_pos;
  gl_Position = vec4((a_pos - u_rect.xy) / u_rect.zw * 2.0 - 1.0, 0.0, 1.0);
}`;

// Modes: 0 copy (× u_alpha), 1 blur along u_dir, 2 grow (u_alpha > 0) or shrink the alpha, 3 glow, 4 drop shadow,
// 5 inner shadow, 6 noise, 7 texture. A is the picture so far, B the blurred alpha, S the layer as drawn. Noise and
// texture use SVG's own turbulence (feTurbulence, as the SVG spec writes it, from the same seed), worked out at each
// pixel's place in the layer's own units, so the grain is the one the exported SVG shows.
const FS = `#version 300 es
precision highp float;
in vec2 v_px;
uniform sampler2D u_a;
uniform vec4 u_am;
uniform sampler2D u_b;
uniform vec4 u_bm;
uniform sampler2D u_s;
uniform vec4 u_sm;
uniform int u_mode;
uniform vec2 u_dir;
uniform int u_taps;
uniform float u_sigma;
uniform vec4 u_color;
uniform vec2 u_off;
uniform float u_alpha;
uniform highp sampler2D u_noise;
uniform vec3 u_ux;
uniform vec3 u_uy;
uniform vec4 u_fwd;
uniform float u_freq;
uniform int u_oct;
uniform float u_clip;
out vec4 o;
vec2 grad(int ch, int i) {
  vec4 t = texelFetch(u_noise, ivec2(i, ch / 2), 0);
  return ch % 2 == 0 ? t.xy : t.zw;
}
int lat(int i) { return int(texelFetch(u_noise, ivec2(i, 2), 0).x + 0.5); }
float noise2(int ch, vec2 v) {
  float tx = v.x + 4096.0;
  float ty = v.y + 4096.0;
  int bx0 = int(tx) & 255;
  int bx1 = (bx0 + 1) & 255;
  int by0 = int(ty) & 255;
  int by1 = (by0 + 1) & 255;
  float rx0 = tx - float(int(tx));
  float ry0 = ty - float(int(ty));
  float rx1 = rx0 - 1.0;
  float ry1 = ry0 - 1.0;
  int i = lat(bx0);
  int j = lat(bx1);
  int b00 = lat(i + by0);
  int b10 = lat(j + by0);
  int b01 = lat(i + by1);
  int b11 = lat(j + by1);
  float sx = rx0 * rx0 * (3.0 - 2.0 * rx0);
  float sy = ry0 * ry0 * (3.0 - 2.0 * ry0);
  vec2 q = grad(ch, b00);
  float u = rx0 * q.x + ry0 * q.y;
  q = grad(ch, b10);
  float w = rx1 * q.x + ry0 * q.y;
  float a = mix(u, w, sx);
  q = grad(ch, b01);
  u = rx0 * q.x + ry1 * q.y;
  q = grad(ch, b11);
  w = rx1 * q.x + ry1 * q.y;
  float b = mix(u, w, sx);
  return mix(a, b, sy);
}
float turb(int ch, vec2 p) {
  float s = 0.0;
  float r = 1.0;
  vec2 v = p * u_freq;
  for (int k = 0; k < u_oct; k++) {
    s += noise2(ch, v) / r;
    v *= 2.0;
    r *= 2.0;
  }
  return clamp((s + 1.0) / 2.0, 0.0, 1.0);
}
vec4 A(vec2 p) { return texture(u_a, (p - u_am.xy) * u_am.zw); }
vec4 B(vec2 p) { return texture(u_b, (p - u_bm.xy) * u_bm.zw); }
vec4 S(vec2 p) { return texture(u_s, (p - u_sm.xy) * u_sm.zw); }
void main() {
  if (u_mode == 0) { o = A(v_px) * u_alpha; return; }
  if (u_mode == 1) {
    vec4 sum = vec4(0.0);
    float ws = 0.0;
    float k = -1.0 / (2.0 * u_sigma * u_sigma);
    for (int i = -u_taps; i <= u_taps; i++) {
      float w = exp(float(i * i) * k);
      sum += A(v_px + float(i) * u_dir) * w;
      ws += w;
    }
    o = sum / ws;
    return;
  }
  if (u_mode == 2) {
    float v = u_alpha > 0.0 ? 0.0 : 1.0;
    for (int i = -u_taps; i <= u_taps; i++) {
      float a = A(v_px + float(i) * u_dir).a;
      v = u_alpha > 0.0 ? max(v, a) : min(v, a);
    }
    o = vec4(v);
    return;
  }
  vec4 c = A(v_px);
  // The pixel's place in the layer's own units (the turbulence's space).
  // (The browser's turbulence sits half a unit further along both ways; matched here.)
  vec2 pu = vec2(dot(u_ux, vec3(v_px, 1.0)), dot(u_uy, vec3(v_px, 1.0))) + 0.5;
  if (u_mode == 6) {
    float k = clamp(u_alpha * 1.6 * turb(0, pu) - u_alpha * 0.5, 0.0, 1.0);
    vec4 m = vec4(u_color.rgb * k, k) * S(v_px).a;
    o = m + c * (1.0 - m.a);
    return;
  }
  if (u_mode == 7) {
    vec2 d = u_alpha * (vec2(turb(0, pu), turb(1, pu)) - 0.5);
    // The nearest pixel, as the browser takes it (not blended), so the edges stay as rough.
    vec2 at = v_px + vec2(u_fwd.x * d.x + u_fwd.z * d.y, u_fwd.y * d.x + u_fwd.w * d.y);
    vec4 t = A(floor(at - 0.5) + 0.5);
    o = u_clip > 0.5 ? t * S(v_px).a : t;
    return;
  }
  if (u_mode == 3) {
    vec4 e = u_color * B(v_px).a;
    vec4 g = e + e * (1.0 - e.a);
    o = c + g * (1.0 - c.a);
    return;
  }
  if (u_mode == 4) {
    vec4 e = u_color * B(v_px - u_off).a;
    o = c + e * (1.0 - c.a);
    return;
  }
  float i = clamp(S(v_px).a - B(v_px - u_off).a, 0.0, 1.0);
  vec4 e = u_color * i;
  o = e + c * (1.0 - e.a);
}`;

/** How far a layer's effects reach past its shapes, in its own units (a blur reaches about three deviations). */
export function effectsReach(effects: CardEffect[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const e of effects) {
    if (e.kind === 'blur' || e.kind === 'glow') {
      x += 3 * e.r;
      y += 3 * e.r;
    } else if (e.kind === 'texture') {
      x += e.radius;
      y += e.radius;
    } else if (e.kind === 'soft') {
      const g = 3 * e.r + Math.max(0, e.spread);
      x += g + Math.abs(e.dx);
      y += g + Math.abs(e.dy);
    }
  }
  return { x, y };
}

/**
 * The view, for the effects: drawing units → CSS pixels, device pixels per CSS pixel, and the slide the layer is
 * moved by (a 3 × 3 matrix by columns), if any.
 */
export type FxView = { a: number; b: number; c: number; d: number; e: number; f: number; dpr: number; glide?: number[] | null };

type Affine = [number, number, number, number, number, number];
/** `p` then `q`. */
const then = (p: Affine, q: Affine): Affine => [
  q[0] * p[0] + q[2] * p[1],
  q[1] * p[0] + q[3] * p[1],
  q[0] * p[2] + q[2] * p[3],
  q[1] * p[2] + q[3] * p[3],
  q[0] * p[4] + q[2] * p[5] + q[4],
  q[1] * p[4] + q[3] * p[5] + q[5],
];

/**
 * SVG's turbulence tables for a seed (the SVG spec's own init: its random numbers, gradients and lattice), as a
 * 514 × 3 float picture: rows 0 and 1 the four channels' gradients, row 2 the lattice.
 */
export function turbulenceTable(seed: number): Float32Array {
  const B = 256;
  const M = 2147483647;
  const rnd = (s: number) => {
    const r = 16807 * (s % 127773) - 2836 * Math.floor(s / 127773);
    return r <= 0 ? r + M : r;
  };
  let s = seed <= 0 ? -(seed % (M - 1)) + 1 : seed;
  if (s > M - 1) s = M - 1;
  const lat = new Array<number>(B + B + 2).fill(0);
  const g = [0, 1, 2, 3].map(() => Array.from({ length: B + B + 2 }, () => [0, 0]));
  let i = 0;
  for (let k = 0; k < 4; k++)
    for (i = 0; i < B; i++) {
      lat[i] = i;
      for (let j = 0; j < 2; j++) {
        s = rnd(s);
        g[k][i][j] = ((s % (B + B)) - B) / B;
      }
      const l = Math.hypot(g[k][i][0], g[k][i][1]);
      g[k][i][0] /= l;
      g[k][i][1] /= l;
    }
  while (--i) {
    const k = lat[i];
    s = rnd(s);
    const j = s % B;
    lat[i] = lat[j];
    lat[j] = k;
  }
  for (i = 0; i < B + 2; i++) {
    lat[B + i] = lat[i];
    for (let k = 0; k < 4; k++) g[k][B + i] = [...g[k][i]];
  }
  const W = B + B + 2;
  const out = new Float32Array(W * 3 * 4);
  for (i = 0; i < W; i++) {
    out.set([g[0][i][0], g[0][i][1], g[1][i][0], g[1][i][1]], i * 4);
    out.set([g[2][i][0], g[2][i][1], g[3][i][0], g[3][i][1]], (W + i) * 4);
    out[(2 * W + i) * 4] = lat[i];
  }
  return out;
}

export class FxPass {
  private prog: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private pool: Target[] = [];
  private samples: number;
  private noise = new Map<number, WebGLTexture>();
  private maxSize: number;

  private constructor(
    private gl: WebGL2RenderingContext,
    prog: WebGLProgram,
  ) {
    this.prog = prog;
    this.vao = gl.createVertexArray()!;
    this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    for (const n of [
      'u_noise',
      'u_ux',
      'u_uy',
      'u_fwd',
      'u_freq',
      'u_oct',
      'u_clip',
      'u_rect',
      'u_a',
      'u_am',
      'u_b',
      'u_bm',
      'u_s',
      'u_sm',
      'u_mode',
      'u_dir',
      'u_taps',
      'u_sigma',
      'u_color',
      'u_off',
      'u_alpha',
    ])
      this.u[n] = gl.getUniformLocation(prog, n);
    gl.useProgram(prog);
    gl.uniform1i(this.u.u_a, 3);
    gl.uniform1i(this.u.u_b, 4);
    gl.uniform1i(this.u.u_s, 5);
    gl.uniform1i(this.u.u_noise, 6);
    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    this.maxSize = Math.min(8192, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
  }

  static create(gl: WebGL2RenderingContext): FxPass | null {
    const sh = (type: number, src: string) => {
      const x = gl.createShader(type)!;
      gl.shaderSource(x, src);
      gl.compileShader(x);
      return gl.getShaderParameter(x, gl.COMPILE_STATUS) ? x : null;
    };
    const v = sh(gl.VERTEX_SHADER, VS);
    const f = sh(gl.FRAGMENT_SHADER, FS);
    if (!v || !f) return null;
    const p = gl.createProgram()!;
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.bindAttribLocation(p, 0, 'a_pos');
    gl.linkProgram(p);
    return gl.getProgramParameter(p, gl.LINK_STATUS) ? new FxPass(gl, p) : null;
  }

  /** The biggest picture side the card takes. */
  get max() {
    return this.maxSize;
  }

  /**
   * A free picture at least `w` × `h`: smooth-edged (many samples a pixel, for drawing shapes into) or plain; a plain
   * one with `stencil` can have shapes drawn into it too (with rough edges).
   */
  take(w: number, h: number, msaa: boolean, ox: number, oy: number, s = 1, stencil = false): Target {
    const gl = this.gl;
    let t = this.pool.find((p) => !p.busy && !!p.tex !== msaa && (msaa || p.rbs.length > 0 === stencil) && p.tw >= w && p.th >= h);
    if (!t) {
      const tw = Math.min(this.maxSize, Math.ceil(w / 128) * 128);
      const th = Math.min(this.maxSize, Math.ceil(h / 128) * 128);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      const rbs: WebGLRenderbuffer[] = [];
      let tex: WebGLTexture | null = null;
      if (msaa) {
        const color = gl.createRenderbuffer()!;
        gl.bindRenderbuffer(gl.RENDERBUFFER, color);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, tw, th);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
        const ds = gl.createRenderbuffer()!;
        gl.bindRenderbuffer(gl.RENDERBUFFER, ds);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH24_STENCIL8, tw, th);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, ds);
        rbs.push(color, ds);
      } else {
        tex = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        gl.activeTexture(gl.TEXTURE0);
        if (stencil) {
          const ds = gl.createRenderbuffer()!;
          gl.bindRenderbuffer(gl.RENDERBUFFER, ds);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, tw, th);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, ds);
          rbs.push(ds);
        }
      }
      t = { fbo, tex, rbs, tw, th, ox: 0, oy: 0, s: 1, vw: 0, vh: 0, busy: false };
      this.pool.push(t);
    }
    t.busy = true;
    t.ox = ox;
    t.oy = oy;
    t.s = s;
    t.vw = w / s;
    t.vh = h / s;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | (t.rbs.length ? gl.STENCIL_BUFFER_BIT : 0));
    return t;
  }

  give(t: Target | null) {
    if (t) t.busy = false;
  }

  /**
   * Draws into `t` (null: the canvas). Returns how the canvas's clip space maps onto it (x, y scale, then offset):
   * what's drawn in the canvas's device pixels lands in place, even past the canvas's edges.
   */
  bind(t: Target | null, pw: number, ph: number): [number, number, number, number] {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t?.fbo ?? null);
    if (!t) {
      gl.viewport(0, 0, pw, ph);
      return [1, 1, 0, 0];
    }
    gl.viewport(0, 0, Math.round(t.vw * t.s), Math.round(t.vh * t.s));
    return [pw / t.vw, ph / t.vh, (pw - 2 * t.ox) / t.vw - 1, (ph - 2 * t.oy) / t.vh - 1];
  }

  /** The smooth-edged picture `src` (covering `r`) as a plain one, to work on. */
  resolve(src: Target, r: Rect): Target {
    const gl = this.gl;
    const w = r[2] - r[0];
    const h = r[3] - r[1];
    const out = this.take(w, h, false, src.ox, src.oy);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, out.fbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  /** The passes' program, drawing in the canvas's device pixels into `into` (null: the canvas). */
  private use(into: Target | null, pw: number, ph: number) {
    const gl = this.gl;
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    if (into) gl.uniform4f(this.u.u_rect, into.ox, into.oy, into.vw, into.vh);
    else gl.uniform4f(this.u.u_rect, 0, 0, pw, ph);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    // Nothing left on the picture units (a picture being drawn into can't also be read).
    for (const unit of [3, 4, 5, 6]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  private source(unit: number, name: 'a' | 'b' | 's', t: Target) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.uniform4f(this.u[`u_${name}m`], t.ox, t.oy, t.s / t.tw, t.s / t.th);
  }

  private quad(r: Rect) {
    const gl = this.gl;
    const [x0, y0, x1, y1] = r;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0, y0, x1, y0, x1, y1, x0, y0, x1, y1, x0, y1]), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /** One step from `a` into a new picture at scale `s` covering `r` (blending off: it's written, not laid over). */
  private step(a: Target, r: Rect, s: number, pw: number, ph: number, set: () => void): Target {
    const gl = this.gl;
    const w = Math.ceil((r[2] - r[0]) * s);
    const h = Math.ceil((r[3] - r[1]) * s);
    const out = this.take(Math.max(1, w), Math.max(1, h), false, r[0], r[1], s);
    this.bind(out, pw, ph);
    this.use(out, pw, ph);
    gl.disable(gl.BLEND);
    this.source(3, 'a', a);
    set();
    this.quad(r);
    return out;
  }

  /** `src` blurred by `sigma` device pixels (smaller first when wide). */
  private blur(src: Target, r: Rect, sigma: number, pw: number, ph: number): Target {
    const gl = this.gl;
    if (sigma < 0.3) return src;
    let cur = src;
    let s = src.s;
    // Halved till the blur is at most 6 texels wide: as smooth, far fewer taps.
    while (sigma * s > 6 && s > 1 / 64) {
      const prev = cur;
      s /= 2;
      cur = this.step(prev, r, s, pw, ph, () => {
        gl.uniform1i(this.u.u_mode, 0);
        gl.uniform1f(this.u.u_alpha, 1);
      });
      if (prev !== src) this.give(prev);
    }
    const st = sigma * s;
    const taps = Math.min(64, Math.ceil(3 * st));
    for (const dir of [
      [1 / s, 0],
      [0, 1 / s],
    ]) {
      const prev = cur;
      cur = this.step(prev, r, s, pw, ph, () => {
        gl.uniform1i(this.u.u_mode, 1);
        gl.uniform2f(this.u.u_dir, dir[0], dir[1]);
        gl.uniform1i(this.u.u_taps, taps);
        gl.uniform1f(this.u.u_sigma, st);
      });
      if (prev !== src) this.give(prev);
    }
    return cur;
  }

  /** The alpha of `src` grown (`px` > 0) or shrunk by `px` device pixels, as a square (as SVG's feMorphology does). */
  private morph(src: Target, r: Rect, px: number, pw: number, ph: number): Target {
    const gl = this.gl;
    const rad = Math.abs(px);
    if (rad < 0.5) return src;
    const taps = Math.min(64, Math.round(rad));
    const stepPx = rad / taps;
    let cur = src;
    for (const dir of [
      [stepPx, 0],
      [0, stepPx],
    ]) {
      const prev = cur;
      cur = this.step(prev, r, src.s, pw, ph, () => {
        gl.uniform1i(this.u.u_mode, 2);
        gl.uniform2f(this.u.u_dir, dir[0], dir[1]);
        gl.uniform1i(this.u.u_taps, taps);
        gl.uniform1f(this.u.u_alpha, px);
      });
      if (prev !== src) this.give(prev);
    }
    return cur;
  }

  /**
   * The layer's effects on its drawn picture `src` (covering `r`), in order, as the SVG filter chain runs them: a
   * blur blurs what's there so far; glows and shadows are cast by the layer as drawn. Returns the result (`src`
   * itself when there are none).
   */
  apply(src: Target, r: Rect, layer: FxLayer, v: FxView, pw: number, ph: number): Target {
    const gl = this.gl;
    const zoom = Math.sqrt(Math.abs(v.a * v.d - v.b * v.c)) * v.dpr;
    const px = (n: number) => n * layer.unit * zoom;
    // An offset in the layer's units → device pixels (from the bottom left, so y turns over).
    const off = (dx: number, dy: number): [number, number] => {
      const [la, lb, lc, ld] = layer.lin;
      const x = la * dx + lc * dy;
      const y = lb * dx + ld * dy;
      return [(v.a * x + v.c * y) * v.dpr, -(v.b * x + v.d * y) * v.dpr];
    };
    let cur = src;
    for (const e of layer.effects) {
      if (e.kind === 'grain' || e.kind === 'texture') {
        const next = this.grain(cur, src, r, e, layer, v, pw, ph);
        if (next !== cur && cur !== src) this.give(cur);
        cur = next;
        continue;
      }
      if (e.kind === 'blur') {
        const next = this.blur(cur, r, px(e.r), pw, ph);
        if (next !== cur && cur !== src) this.give(cur);
        cur = next;
        continue;
      }
      let shape = src;
      if (e.kind !== 'glow' && e.spread) shape = this.morph(src, r, (e.kind === 'soft' ? 1 : -1) * px(e.spread), pw, ph);
      const b = this.blur(shape, r, px(e.r), pw, ph);
      if (shape !== src && shape !== b) this.give(shape);
      const prev = cur;
      const o = e.kind === 'glow' ? [0, 0] : off(e.dx, e.dy);
      cur = this.step(prev, r, 1, pw, ph, () => {
        gl.uniform1i(this.u.u_mode, e.kind === 'glow' ? 3 : e.kind === 'soft' ? 4 : 5);
        this.source(4, 'b', b);
        this.source(5, 's', src);
        gl.uniform4f(this.u.u_color, e.color[0], e.color[1], e.color[2], e.color[3]);
        gl.uniform2f(this.u.u_off, o[0], o[1]);
      });
      if (b !== src) this.give(b);
      if (prev !== src) this.give(prev);
    }
    gl.activeTexture(gl.TEXTURE0);
    return cur;
  }

  /** A seed's turbulence tables on the card (made once). */
  private noiseFor(seed: number): WebGLTexture {
    const gl = this.gl;
    let t = this.noise.get(seed);
    if (t) return t;
    t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 514, 3, 0, gl.RGBA, gl.FLOAT, turbulenceTable(seed));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    this.noise.set(seed, t);
    return t;
  }

  /** Noise or texture on `cur` (with the layer as drawn, `src`), as the editor's filter makes them. */
  private grain(cur: Target, src: Target, r: Rect, e: Extract<CardEffect, { kind: 'grain' | 'texture' }>, layer: FxLayer, v: FxView, pw: number, ph: number) {
    const gl = this.gl;
    // The layer's units → device pixels from the canvas's bottom left (through its slide, if it's sliding), and back.
    const g = v.glide;
    let f: Affine = layer.m;
    if (g) f = then(f, [g[0], g[1], g[3], g[4], g[6], g[7]]);
    f = then(f, [v.a, v.b, v.c, v.d, v.e, v.f]);
    f = then(f, [v.dpr, 0, 0, -v.dpr, 0, ph]);
    const det = f[0] * f[3] - f[1] * f[2];
    if (!det) return cur;
    const iv: Affine = [f[3] / det, -f[1] / det, -f[2] / det, f[0] / det, (f[2] * f[5] - f[3] * f[4]) / det, (f[1] * f[4] - f[0] * f[5]) / det];
    const tex = this.noiseFor(e.kind === 'grain' ? 7 : 3);
    return this.step(cur, r, 1, pw, ph, () => {
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      this.source(5, 's', src);
      gl.uniform3f(this.u.u_ux, iv[0], iv[2], iv[4]);
      gl.uniform3f(this.u.u_uy, iv[1], iv[3], iv[5]);
      gl.uniform4f(this.u.u_fwd, f[0], f[1], f[2], f[3]);
      if (e.kind === 'grain') {
        gl.uniform1i(this.u.u_mode, 6);
        gl.uniform1f(this.u.u_freq, 0.85 / (e.size || 1));
        gl.uniform1i(this.u.u_oct, 3);
        gl.uniform1f(this.u.u_alpha, e.amount);
        gl.uniform4f(this.u.u_color, e.color[0], e.color[1], e.color[2], 1);
      } else {
        gl.uniform1i(this.u.u_mode, 7);
        gl.uniform1f(this.u.u_freq, 1 / Math.max(0.1, e.size));
        gl.uniform1i(this.u.u_oct, 2);
        gl.uniform1f(this.u.u_alpha, e.radius * 2);
        gl.uniform1f(this.u.u_clip, e.clip ? 1 : 0);
      }
    });
  }

  /** Lays `src` over what's bound, faded by `alpha`, in `r` (cut to `cut` when given). */
  put(src: Target, r: Rect, alpha: number, into: Target | null, pw: number, ph: number, cut: Rect | null) {
    const gl = this.gl;
    const box: Rect = cut ? [Math.max(r[0], cut[0]), Math.max(r[1], cut[1]), Math.min(r[2], cut[2]), Math.min(r[3], cut[3])] : r;
    if (box[2] <= box[0] || box[3] <= box[1]) return;
    this.bind(into, pw, ph);
    this.use(into, pw, ph);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.source(3, 'a', src);
    gl.uniform1i(this.u.u_mode, 0);
    gl.uniform1f(this.u.u_alpha, alpha);
    this.quad(box);
    gl.activeTexture(gl.TEXTURE0);
  }

  dispose() {
    const gl = this.gl;
    for (const t of this.pool) {
      gl.deleteFramebuffer(t.fbo);
      if (t.tex) gl.deleteTexture(t.tex);
      for (const rb of t.rbs) gl.deleteRenderbuffer(rb);
    }
    this.pool = [];
    for (const t of this.noise.values()) gl.deleteTexture(t);
    this.noise.clear();
    gl.deleteBuffer(this.buf);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.prog);
  }
}
