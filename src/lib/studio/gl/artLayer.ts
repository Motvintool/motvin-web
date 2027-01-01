/**
 * The drawing on the graphics card (WebGL 2), like Figma's canvas: every shape's triangles in a few big buffers,
 * drawn in a handful of calls a frame, whatever the number of shapes. Zoom and pan only change one matrix; sliding
 * picked shapes only changes another.
 *
 * Paint modes:
 * - plain: triangles that never overlap (cut fills, opaque strokes), batched with their neighbours;
 * - once: a see-through stroke whose pieces overlap at joins, drawn so each pixel takes it once (stencil);
 * - nonzero / evenodd: a fill whose outline crosses itself, filled by its fill rule through the stencil, as SVG does.
 *
 * Paints: a flat colour per point; a gradient (each one a strip of 256 colours in one texture, looked up per pixel by
 * where the pixel sits along it); a picture (its own texture, drawn in its own call).
 */
import type { Matrix } from './handleLayer';
import { effectsReach, FxPass, type Rect, type Target } from './fxPass';
import { gradientStrip, imageFit } from './paint';
import type { FxLayer, ScenePaint } from './scene';

/**
 * How a paint is drawn: plain triangles; once (a see-through stroke, each pixel taken once); nonzero / evenodd (a fill
 * by its rule through the stencil); inside / outside (a stroke kept to one side of its shape: the shape's windings go
 * in the stencil first, then the stroke draws where they are, or aren't).
 */
export const PAINT = { plain: 0, once: 1, nonzero: 2, evenodd: 3, inside: 4, outside: 5 } as const;

type Run = {
  first: number;
  count: number;
  mode: number;
  coverFirst: number;
  coverCount: number;
  /** For a stroke on one side: the box to wipe the stencil with after, and the shape's fill rule. */
  extraFirst: number;
  extraCount: number;
  evenOdd: boolean;
  clip: boolean;
  image?: ScenePaint['fill'] & { kind: 'image' };
  /** The layers it's drawn inside (see ScenePaint.fx), and their ids as text. */
  fx?: FxLayer[];
  /** Drawn into the innermost masked layer's mask, not its picture (see FxLayer.mask). */
  masker?: boolean;
  fxKey: string;
};

/**
 * A layer drawn as one picture: its vertices, and the box (drawing units) its shapes cover (`own`) and that with the
 * effects of layers inside it (`full`).
 */
type FxInfo = { layer: FxLayer; first: number; end: number; own: [number, number, number, number]; full: [number, number, number, number] };

/**
 * A layer being drawn into its own picture: where (`r`, device pixels), what its effects may cover (`cut`); for a
 * masked layer, its mask's picture too (`mt`), and whether the mask is what's being drawn now (`masking`).
 */
type Level = { info: FxInfo; t: Target | null; r: Rect; cut: Rect | null; clip: boolean; slid?: boolean; mt: Target | null; masking: boolean };

/** From this many layers with effects, a drawing keeps its drawn pictures too (each layer takes a few passes). */
const KEEP_FX_FROM = 24;

/**
 * A drawn picture kept on the card (Figma keeps its drawn tiles the same way): `m` is the view it was drawn at (drawing
 * units → CSS pixels of a `w` × `h` canvas), `view` that view as text, `ver` the drawing it shows, `span` which drag.
 */
type Kept = {
  tex: WebGLTexture;
  pw: number;
  ph: number;
  m: Matrix;
  w: number;
  h: number;
  view: string;
  ver: number;
  span: string;
  /**
   * The whole drawing's kept picture reaches `margin` device pixels past the canvas all round (`big` holds it, `uw` ×
   * `uh` of its texture used): what panning brings in is there already. The part past the canvas is drawn once the
   * view has been still a moment (`edges`: when it was kept, till then), like Figma's tiles round the screen: a few
   * frames' worth at a time into `next` (`at`: how far it has got, in vertices), so no frame stalls; then it takes
   * `big`'s place.
   */
  big?: Target;
  margin?: number;
  dpr?: number;
  uw?: number;
  uh?: number;
  edges?: number;
  next?: Target;
  at?: number;
};

/** How long the view stays still before the kept picture's edges past the canvas are drawn (ms). */
const EDGES_AFTER = 250;
/** How much of the drawing the edges take per frame (vertices), so each frame stays short. */
const EDGE_VERTICES = 240_000;

/** From this many triangles, a drawing keeps its drawn pictures (redrawing it all each frame would be slow). */
export const KEEP_FROM = 60_000;
/** Up to this many (in few enough draws) it's still drawn anew at every step of a zoom, so it stays sharp all through it. */
const LIVE_TO = 500_000;
const LIVE_RUNS = 5_000;

const KEPT_VS = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
uniform mat3 u_view;
out vec2 v_uv;
void main() {
  gl_Position = vec4((u_view * vec3(a_pos, 1.0)).xy, 0.0, 1.0);
  v_uv = a_uv;
}`;
const KEPT_FS = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_tex;
out vec4 o;
void main() { o = texture(u_tex, v_uv); }`;

function keptProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const sh = (type: number, src: string) => {
    const x = gl.createShader(type)!;
    gl.shaderSource(x, src);
    gl.compileShader(x);
    return x;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, sh(gl.VERTEX_SHADER, KEPT_VS));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, KEPT_FS));
  gl.bindAttribLocation(p, 0, 'a_pos');
  gl.bindAttribLocation(p, 1, 'a_uv');
  gl.linkProgram(p);
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
}

/** A picture on the card: its texture once loaded, and its size. */
type Picture = { tex: WebGLTexture | null; w: number; h: number; failed?: boolean };

// Paint kinds per point (a_paint.x; a gradient's spread adds 10 × 0/1/2).
const KIND = { color: 0, linear: 1, radial: 2, image: 3 } as const;

const VS = `#version 300 es
in vec2 a_pos;
in vec4 a_col;
in vec4 a_glide;
in vec4 a_paint;
in vec2 a_anchor;
uniform mat3 u_view;
uniform mat3 u_glide;
// Drawing into a picture that covers another part of the canvas's space (a tile, an effect's layer): clip space moved.
uniform vec4 u_tile;
out vec4 v_col;
out vec4 v_paint;
void main() {
  vec2 p = a_pos;
  if (a_glide.x > 0.5) {
    // Slid, turned or stretched: a line's middle moves, and its edge stays as far from it (Figma keeps a stretched
    // line's width). The way out from the middle turns as the stretch turns the line (its inverse transpose).
    vec2 c = (u_glide * vec3(a_anchor, 1.0)).xy;
    vec2 o = a_pos - a_anchor;
    float a = u_glide[0][0], b = u_glide[0][1], cc = u_glide[1][0], d = u_glide[1][1];
    vec2 n = vec2(d * o.x - b * o.y, -cc * o.x + a * o.y) / (a * d - b * cc);
    float ln = length(n);
    p = c + (ln > 1e-12 ? n * (length(o) / ln) : vec2(0.0));
  }
  gl_Position = vec4((u_view * vec3(p, 1.0)).xy * u_tile.xy + u_tile.zw, 0.0, 1.0);
  v_col = a_col;
  v_paint = a_paint;
}`;
// a_paint: kind (+10 × spread), the point in the paint's space (u, v), and its gradient strip's row.
const FS = `#version 300 es
precision highp float;
in vec4 v_col;
in vec4 v_paint;
uniform sampler2D u_grad;
uniform float u_rows;
uniform sampler2D u_img;
uniform highp sampler2D u_foc;
uniform vec4 u_fit;
out vec4 o;
// SVG's radial gradient with a focal point: the ring through p, from the focal circle (f, fr) out to the edge (0, 1).
float conical(vec2 p, vec3 f) {
  vec2 e = p - f.xy;
  vec2 d = -f.xy;
  float dr = 1.0 - f.z;
  float a = dot(d, d) - dr * dr;
  float b = dot(e, d) + f.z * dr;
  float c = dot(e, e) - f.z * f.z;
  if (abs(a) < 1e-6) return b != 0.0 ? c / (2.0 * b) : 0.0;
  float disc = b * b - a * c;
  if (disc < 0.0) return 0.0;
  float q = sqrt(disc);
  float t1 = (b + q) / a;
  float t2 = (b - q) / a;
  float t = max(t1, t2);
  if (f.z + t * dr < 0.0) t = min(t1, t2);
  return t;
}
void main() {
  float k = mod(v_paint.x, 10.0);
  if (k < 0.5) { o = v_col; return; }
  if (k < 2.5) {
    vec4 foc = texelFetch(u_foc, ivec2(0, int(v_paint.w + 0.5)), 0);
    float t = k < 1.5 ? v_paint.y : foc.w > 0.5 ? conical(v_paint.yz, foc.xyz) : length(v_paint.yz);
    float s = floor(v_paint.x / 10.0 + 0.01);
    t = s < 0.5 ? clamp(t, 0.0, 1.0) : s < 1.5 ? 1.0 - abs(mod(t, 2.0) - 1.0) : fract(t);
    o = texture(u_grad, vec2((t * 255.0 + 0.5) / 256.0, (v_paint.w + 0.5) / u_rows)) * v_col.a;
    return;
  }
  vec2 uv = vec2(v_paint.y * u_fit.x - u_fit.z, v_paint.z * u_fit.y - u_fit.w);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { o = vec4(0.0); return; }
  o = texture(u_img, uv) * v_col.a;
}`;

function compile(gl: WebGL2RenderingContext): WebGLProgram | null {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const v = sh(gl.VERTEX_SHADER, VS);
  const f = sh(gl.FRAGMENT_SHADER, FS);
  if (!v || !f) return null;
  const p = gl.createProgram()!;
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.bindAttribLocation(p, 0, 'a_pos');
  gl.bindAttribLocation(p, 1, 'a_col');
  gl.bindAttribLocation(p, 2, 'a_glide');
  gl.bindAttribLocation(p, 3, 'a_paint');
  gl.bindAttribLocation(p, 4, 'a_anchor');
  gl.linkProgram(p);
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
}

/** How far a layer's effects reach past its shapes, in drawing units (x, y). */
function reachOf(l: FxLayer): [number, number] {
  const r = effectsReach(l.effects);
  // A background blur reads as far past the layer as it blurs (what it shows stays inside its shapes).
  if (l.backdrop) {
    const b = 3 * Math.max(l.backdrop.r, l.backdrop.to ?? 0) + (l.backdrop.glass ? l.backdrop.glass.deep : 0);
    r.x += b;
    r.y += b;
  }
  return [r.x * l.unit + 1e-6, r.y * l.unit + 1e-6];
}

export class ArtLayer {
  private runs: Run[] = [];
  private vertices = 0;
  private paints: ScenePaint[] = [];
  private ranges: { first: number; count: number }[] = [];
  private glideM: number[] | null = null;
  private gradTex: WebGLTexture;
  /** Each strip's focal point (x, y, radius, 1) or none (0, 0, 0, 0), a row each, for the shader's conical solve. */
  private focTex: WebGLTexture;
  private gradRows = 1;
  private pictures = new Map<string, Picture>();
  /** Which drawing is uploaded (a kept picture of an older one is stale). */
  private ver = 0;
  /** The moved paints' vertices and what lies between them, while sliding, and which slide this is. */
  private span: [number, number] = [0, 0];
  private slides = 0;
  private kept: { whole: Kept | null; below: Kept | null; above: Kept | null } = { whole: null, below: null, above: null };
  private keptProg: WebGLProgram | null = null;
  private keptVao: WebGLVertexArrayObject | null = null;
  private keptBuf: WebGLBuffer | null = null;
  private fxInfo = new Map<number, FxInfo>();
  private fx: FxPass | null = null;
  private fxFailed = false;
  /** The layer whose canvas it draws on, when that's another's (see beside). */
  private host: ArtLayer | null = null;
  /** How the last frame was drawn (for tests): live, kept (a moved kept picture) or fresh. */
  lastDraw: 'live' | 'kept' | 'fresh' | 'slide' = 'live';
  /** Called when a picture has loaded (the drawing needs drawing again). */
  onReady: () => void = () => {};
  private constructor(
    private gl: WebGL2RenderingContext,
    private prog: WebGLProgram,
    private vao: WebGLVertexArrayObject,
    private pos: WebGLBuffer,
    private col: WebGLBuffer,
    private glide: WebGLBuffer,
    private paint: WebGLBuffer,
    private anchor: WebGLBuffer,
    private uView: WebGLUniformLocation,
    private uGlide: WebGLUniformLocation,
    private uRows: WebGLUniformLocation,
    private uFit: WebGLUniformLocation,
    private uTile: WebGLUniformLocation,
  ) {
    this.gradTex = gl.createTexture()!;
    this.focTex = gl.createTexture()!;
    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_grad'), 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_img'), 1);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_foc'), 2);
  }

  static create(canvas: HTMLCanvasElement): ArtLayer | null {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, stencil: true, depth: false });
    if (!gl) return null;
    const prog = compile(gl);
    if (!prog) return null;
    return ArtLayer.on(gl, prog);
  }

  /**
   * Another drawing on the same canvas, with buffers of its own: `over` puts it where it's told, over what's there. It
   * never slides, so it keeps only what drawing it takes.
   */
  static beside(base: ArtLayer): ArtLayer {
    const l = ArtLayer.on(base.gl, base.prog);
    l.host = base;
    return l;
  }

  private static on(gl: WebGL2RenderingContext, prog: WebGLProgram): ArtLayer {
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const pos = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, pos);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const col = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, col);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    const glide = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, glide);
    gl.enableVertexAttribArray(2);
    // Four bytes a point (only the first is used): Metal (Macs) wants every point's data 4-byte aligned, or it
    // converts the whole buffer on each draw.
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, false, 0, 0);
    const paint = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, paint);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
    const anchor = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, anchor);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    const u = (name: string) => gl.getUniformLocation(prog, name)!;
    return new ArtLayer(gl, prog, vao, pos, col, glide, paint, anchor, u('u_view'), u('u_glide'), u('u_rows'), u('u_fit'), u('u_tile'));
  }

  /**
   * The drawing to show, in paint order. The first `clipped` paints are inside the artboard (cut to its edges when
   * it clips); the rest sit on the canvas around it.
   */
  setScene(paints: ScenePaint[], clipped: number) {
    let n = 0;
    for (const p of paints) n += (p.tris.length + (p.cover?.length ?? 0) + (p.extra?.length ?? 0)) / 2;
    const pos = new Float32Array(n * 2);
    const col = new Uint8Array(n * 4);
    const guest = !!this.host;
    const pnt = new Float32Array(guest && !paints.some((p) => p.fill) ? 0 : n * 4);
    const anc = new Float32Array(guest ? 0 : n * 2);
    const runs: Run[] = [];
    const ranges: { first: number; count: number }[] = [];
    // One strip per different gradient.
    const rows = new Map<string, number>();
    const strips: Uint8Array[] = [];
    const focals: number[] = [];
    const fxInfo = new Map<number, FxInfo>();
    // Each layer drawn as one picture, and the one it sits in.
    const inner = new Map<number, number>();
    let at = 0;
    const put = (tris: Float32Array, c: [number, number, number, number], fill: ScenePaint['fill'], anchors?: Float32Array) => {
      const first = at;
      pos.set(tris, at * 2);
      if (!guest) anc.set(anchors && anchors.length === tris.length ? anchors : tris, at * 2);
      const k = tris.length / 2;
      if (fill) {
        let kind: number = KIND.image;
        let row = 0;
        if (fill.kind !== 'image') {
          kind = (fill.kind === 'linear' ? KIND.linear : KIND.radial) + 10 * fill.spread;
          let r = rows.get(fill.key);
          if (r === undefined) {
            r = strips.length;
            rows.set(fill.key, r);
            strips.push(gradientStrip(fill.stops));
            focals.push(...(fill.focal ? [fill.focal[0], fill.focal[1], fill.focal[2], 1] : [0, 0, 0, 0]));
          }
          row = r;
        }
        const [a, b, cc, d, e, f] = fill.m;
        for (let i = 0; i < k; i++) {
          const x = tris[i * 2];
          const y = tris[i * 2 + 1];
          const o = (at + i) * 4;
          pnt[o] = kind;
          pnt[o + 1] = a * x + cc * y + e;
          pnt[o + 2] = b * x + d * y + f;
          pnt[o + 3] = row;
        }
      }
      const r = Math.round(c[0] * 255);
      const g = Math.round(c[1] * 255);
      const b = Math.round(c[2] * 255);
      const a = Math.round(c[3] * 255);
      for (let i = 0; i < k; i++) {
        const o = (at + i) * 4;
        col[o] = r;
        col[o + 1] = g;
        col[o + 2] = b;
        col[o + 3] = a;
      }
      at += k;
      return first;
    };
    paints.forEach((p, i) => {
      const clip = i < clipped;
      const first = put(p.tris, p.color, p.fill, p.anchors);
      const count = p.tris.length / 2;
      const coverFirst = p.cover ? put(p.cover, p.color, p.fill) : 0;
      const coverCount = p.cover ? p.cover.length / 2 : 0;
      const extraFirst = p.extra ? put(p.extra, p.color, p.fill) : 0;
      const extraCount = p.extra ? p.extra.length / 2 : 0;
      ranges.push({ first, count: count + coverCount + extraCount });
      const image = p.fill?.kind === 'image' ? p.fill : undefined;
      if (image) this.picture(image.href);
      const last = runs[runs.length - 1];
      const fxKey = p.fx ? p.fx.map((l) => l.id).join(' ') : '';
      if (p.fx) {
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const t of [p.tris, p.cover, p.extra])
          if (t)
            for (let j = 0; j < t.length; j += 2) {
              if (t[j] < x0) x0 = t[j];
              if (t[j] > x1) x1 = t[j];
              if (t[j + 1] < y0) y0 = t[j + 1];
              if (t[j + 1] > y1) y1 = t[j + 1];
            }
        for (const l of p.fx) {
          const f = fxInfo.get(l.id);
          const end = first + count + coverCount + extraCount;
          // A mask's shapes stretch the layer's run, not its box (a filter's region is the layer's own).
          if (p.masker) {
            if (!f)
              fxInfo.set(l.id, { layer: l, first, end, own: [Infinity, Infinity, -Infinity, -Infinity], full: [Infinity, Infinity, -Infinity, -Infinity] });
            else f.end = Math.max(f.end, end);
          } else if (!f) fxInfo.set(l.id, { layer: l, first, end, own: [x0, y0, x1, y1], full: [x0, y0, x1, y1] });
          else {
            f.end = Math.max(f.end, end);
            f.own = [Math.min(f.own[0], x0), Math.min(f.own[1], y0), Math.max(f.own[2], x1), Math.max(f.own[3], y1)];
            f.full = [...f.own];
          }
        }
        for (let j = 1; j < p.fx.length; j++) inner.set(p.fx[j].id, p.fx[j - 1].id);
      }
      // Plain paints batch with their neighbours; a picture needs its own texture, so its own call.
      if (
        !image &&
        p.mode === PAINT.plain &&
        last &&
        last.mode === PAINT.plain &&
        !last.image &&
        last.clip === clip &&
        last.fxKey === fxKey &&
        !!last.masker === !!p.masker &&
        last.first + last.count === first
      )
        last.count += count;
      else
        runs.push({
          first,
          count,
          mode: p.mode,
          coverFirst,
          coverCount,
          extraFirst,
          extraCount,
          evenOdd: p.rule === 'evenodd',
          clip,
          image,
          fx: p.fx,
          fxKey,
          masker: p.masker,
        });
    });
    // Each layer's box takes in how far the effects of the layers inside it reach (innermost first).
    const depth = (id: number) => {
      let d = 0;
      for (let k = inner.get(id); k !== undefined; k = inner.get(k)) d++;
      return d;
    };
    for (const f of [...fxInfo.values()].sort((a, b) => depth(b.layer.id) - depth(a.layer.id))) {
      const parent = inner.get(f.layer.id);
      const up = parent === undefined ? null : fxInfo.get(parent);
      if (!up) continue;
      const [rx, ry] = reachOf(f.layer);
      up.full = [
        Math.min(up.full[0], f.full[0] - rx),
        Math.min(up.full[1], f.full[1] - ry),
        Math.max(up.full[2], f.full[2] + rx),
        Math.max(up.full[3], f.full[3] + ry),
      ];
    }
    this.fxInfo = fxInfo;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pos);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.col);
    gl.bufferData(gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
    if (!guest) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glide);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(n * 4), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.anchor);
      gl.bufferData(gl.ARRAY_BUFFER, anc, gl.STATIC_DRAW);
    }
    if (pnt.length || !guest) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.paint);
      gl.bufferData(gl.ARRAY_BUFFER, pnt, gl.STATIC_DRAW);
    }
    if (guest) {
      // (What it hasn't got reads as nothing: no slide, no gradient.)
      gl.bindVertexArray(this.vao);
      gl.disableVertexAttribArray(2);
      gl.disableVertexAttribArray(4);
      if (pnt.length) gl.enableVertexAttribArray(3);
      else gl.disableVertexAttribArray(3);
      gl.bindVertexArray(null);
    }
    // The gradient strips: one row each, smooth between colours, held at the ends.
    this.gradRows = Math.max(1, strips.length);
    const data = new Uint8Array(256 * 4 * this.gradRows);
    strips.forEach((s, i) => data.set(s, i * 256 * 4));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.gradTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, this.gradRows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // The focal points, a row each (read by texel, so any filter will do).
    const foc = new Float32Array(4 * this.gradRows);
    foc.set(focals.slice(0, 4 * this.gradRows));
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.focTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, this.gradRows, 0, gl.RGBA, gl.FLOAT, foc);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    // Pictures no longer used are let go.
    const used = new Set(paints.flatMap((p) => (p.fill?.kind === 'image' ? [p.fill.href] : [])));
    for (const [href, pic] of this.pictures)
      if (!used.has(href)) {
        if (pic.tex) gl.deleteTexture(pic.tex);
        this.pictures.delete(href);
      }
    this.runs = runs;
    this.simple = null;
    this.filled = pnt.length > 0;
    this.ver++;
    this.vertices = n;
    this.paints = guest ? [] : paints;
    this.ranges = guest ? [] : ranges;
    this.glideM = null;
  }

  /** A picture's texture, loading it the first time (the drawing is drawn again once it's there). */
  private picture(href: string): Picture {
    let pic = this.pictures.get(href);
    if (pic) return pic;
    pic = { tex: null, w: 0, h: 0 };
    this.pictures.set(href, pic);
    const img = new Image();
    img.decoding = 'async';
    // A picture from another site: asked for plainly, so the card may read it (one that says no stays blank).
    if (!href.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.src = href;
    const p = pic;
    img
      .decode()
      .then(() => {
        if (this.pictures.get(href) !== p) return;
        const gl = this.gl;
        const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
        let src: TexImageSource = img;
        // Bigger than the card holds: shrunk to fit first.
        if (img.naturalWidth > max || img.naturalHeight > max) {
          const s = max / Math.max(img.naturalWidth, img.naturalHeight);
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.floor(img.naturalWidth * s));
          c.height = Math.max(1, Math.floor(img.naturalHeight * s));
          c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
          src = c;
        }
        const tex = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.activeTexture(gl.TEXTURE0);
        p.tex = tex;
        p.w = img.naturalWidth;
        p.h = img.naturalHeight;
        this.ver++;
        this.onReady();
      })
      .catch(() => {
        p.failed = true;
        this.onReady();
      });
    return pic;
  }

  /** Whether it uses pictures. */
  get pictured() {
    return this.pictures.size > 0;
  }

  /** Whether every picture the drawing uses is on the card (for tests). */
  get picturesReady() {
    return [...this.pictures.values()].every((p) => p.tex || p.failed);
  }

  /**
   * Slides the paints `moves` picks by `m` (a drawing-units matrix, [a b c d e f]) until called with null. The
   * picked paints are marked once; each later call only changes the matrix.
   */
  setGlide(moves: ((p: ScenePaint) => boolean) | null, m: [number, number, number, number, number, number] | null) {
    const gl = this.gl;
    if (!moves || !m) {
      if (this.glideM) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.glide);
        gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(this.vertices * 4), gl.DYNAMIC_DRAW);
      }
      this.glideM = null;
      return;
    }
    if (!this.glideM) {
      const flags = new Uint32Array(this.vertices);
      let lo = this.vertices;
      let hi = 0;
      this.paints.forEach((p, i) => {
        if (!moves(p)) return;
        const r = this.ranges[i];
        flags.fill(0x01010101, r.first, r.first + r.count);
        lo = Math.min(lo, r.first);
        hi = Math.max(hi, r.first + r.count);
      });
      // A layer drawn as one picture slides whole (its effects are worked out on all of it).
      for (let grew = lo < hi; grew;) {
        grew = false;
        for (const f of this.fxInfo.values())
          if (f.first < hi && f.end > lo && (f.first < lo || f.end > hi)) {
            lo = Math.min(lo, f.first);
            hi = Math.max(hi, f.end);
            grew = true;
          }
      }
      this.span = lo < hi ? [lo, hi] : [0, 0];
      this.slides++;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glide);
      gl.bufferData(gl.ARRAY_BUFFER, flags, gl.DYNAMIC_DRAW);
    }
    this.glideM = [m[0], m[1], 0, m[2], m[3], 0, m[4], m[5], 1];
  }

  get canvas() {
    return this.gl.canvas as HTMLCanvasElement;
  }

  get context() {
    return this.gl;
  }

  get gliding() {
    return !!this.glideM;
  }

  /**
   * Draws the drawing: `m` maps drawing units to CSS pixels of a canvas `w` × `h` CSS pixels at `dpr`; `clip` is the
   * artboard (drawing units) its art is cut to, or null. A heavy drawing keeps what it drew: while the view moves
   * (`settled` false) that picture is moved instead of drawing it all again, and while shapes slide only they (and
   * what lies between them) are drawn, between kept pictures of what's under and over them. Returns whether the frame
   * is sharp (false: a moved picture, to be drawn again once the view has settled).
   */
  draw(m: Matrix, w: number, h: number, dpr: number, clip: [number, number, number, number] | null, settled = true): boolean {
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    gl.viewport(0, 0, pw, ph);
    const all: [number, number] = [0, this.vertices];
    const few = this.vertices / 3 < KEEP_FROM;
    // A bigger one, while the zoom changes: drawn anew too. (Only moved, its kept picture is as sharp, and quicker.)
    if (!few && !settled && !this.glideM && this.vertices / 3 < LIVE_TO && this.runs.length < LIVE_RUNS && this.fxInfo.size < KEEP_FX_FROM) {
      const k = this.kept.whole;
      if (!k || k.ver !== this.ver || !k.view.startsWith(`${m.a},${m.b},${m.c},${m.d},`)) {
        this.clear();
        this.paintRange(m, w, h, dpr, clip, all);
        this.lastDraw = 'live';
        return false;
      }
    }
    if ((few && this.fxInfo.size < KEEP_FX_FROM) || !this.keepReady()) {
      this.clear();
      this.paintRange(m, w, h, dpr, clip, all);
      this.lastDraw = 'live';
      return true;
    }
    const view = `${m.a},${m.b},${m.c},${m.d},${m.e},${m.f},${w},${h},${dpr},${clip}`;
    // A kept picture still shows this drawing, and this view (or the view is still moving: shown moved till it stops).
    const fresh = (k: Kept | null, span: string): k is Kept => !!k && k.ver === this.ver && k.span === span && (k.view === view || !settled);
    if (!this.glideM) {
      const k = this.kept.whole;
      if (fresh(k, '')) {
        this.clear();
        this.showKept(k, m, w, h);
        const sharp = k.view === view;
        this.lastDraw = sharp ? 'fresh' : 'kept';
        // Still a moment: the edges past the canvas (asked again each frame till then).
        if (sharp && k.edges) {
          if (performance.now() - k.edges < EDGES_AFTER) return false;
          return this.drawEdges(k, m, w, h, dpr, clip);
        }
        return sharp;
      }
      this.clear();
      this.paintRange(m, w, h, dpr, clip, all);
      this.kept.whole = this.keepWhole(k, m, w, h, pw, ph, dpr, view);
      this.lastDraw = 'fresh';
      return !this.kept.whole.edges;
    }
    const span = `${this.slides}`;
    const [lo, hi] = this.span;
    if (!fresh(this.kept.below, span) || !fresh(this.kept.above, span)) {
      this.clear();
      this.paintRange(m, w, h, dpr, clip, [0, lo]);
      this.kept.below = this.keep(this.kept.below, m, w, h, pw, ph, view, span);
      this.clear();
      this.paintRange(m, w, h, dpr, clip, [hi, this.vertices]);
      this.kept.above = this.keep(this.kept.above, m, w, h, pw, ph, view, span);
    }
    this.clear();
    this.showKept(this.kept.below!, m, w, h);
    this.paintRange(m, w, h, dpr, clip, [lo, hi]);
    this.showKept(this.kept.above!, m, w, h);
    this.lastDraw = 'slide';
    return this.kept.below!.view === view;
  }

  /** Starts a frame that several drawings go into (see beside): the canvas at its size, empty. */
  begin(w: number, h: number, dpr: number) {
    const canvas = this.canvas;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    this.gl.viewport(0, 0, pw, ph);
    this.clear();
  }
  /** Empties a box of the canvas (CSS pixels: left, top, right, bottom). */
  wipe([x0, y0, x1, y1]: [number, number, number, number], w: number, h: number, dpr: number) {
    const gl = this.gl;
    const ph = Math.max(1, Math.round(h * dpr));
    const [l, t, r, b] = [Math.round(x0 * dpr), Math.round(y0 * dpr), Math.round(x1 * dpr), Math.round(y1 * dpr)];
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(l, ph - b, Math.max(0, r - l), Math.max(0, b - t));
    this.clear();
    gl.disable(gl.SCISSOR_TEST);
  }
  /** Draws it over what the canvas holds. */
  over(m: Matrix, w: number, h: number, dpr: number, clip: [number, number, number, number] | null) {
    if (!this.runs.length) return;
    if (this.simple === null) this.simple = this.runs.every((r) => r.mode === PAINT.plain && !r.image && !r.fx);
    if (!this.simple) return this.paintRange(m, w, h, dpr, clip, [0, this.vertices]);
    // Only plain shapes (nearly every icon): the least there is to say to the card.
    const gl = this.gl;
    const sx = 2 / w;
    const sy = -2 / h;
    gl.useProgram(this.prog);
    gl.uniformMatrix3fv(this.uView, false, [m.a * sx, m.b * sy, 0, m.c * sx, m.d * sy, 0, m.e * sx - 1, m.f * sy + 1, 1]);
    gl.uniform4f(this.uTile, 1, 1, 0, 0);
    gl.uniform1f(this.uRows, this.gradRows);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.STENCIL_TEST);
    if (this.gradRows > 1 || this.filled) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.focTex);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.gradTex);
    }
    if (clip) {
      const ph = Math.max(1, Math.round(h * dpr));
      const x0 = Math.round((m.a * clip[0] + m.e) * dpr);
      const x1 = Math.round((m.a * (clip[0] + clip[2]) + m.e) * dpr);
      const y0 = Math.round((m.d * clip[1] + m.f) * dpr);
      const y1 = Math.round((m.d * (clip[1] + clip[3]) + m.f) * dpr);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x0, ph - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    }
    for (const r of this.runs) gl.drawArrays(gl.TRIANGLES, r.first, r.count);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
  }
  private simple: boolean | null = null;
  private filled = false;
  /** How many calls drawing it takes (for tests). */
  get calls() {
    return this.runs.length;
  }

  private clear() {
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  }

  /** The kept-picture program, made the first time a drawing is heavy. */
  private keepReady(): boolean {
    if (this.keptProg) return true;
    const gl = this.gl;
    const prog = keptProgram(gl);
    if (!prog) return false;
    this.keptProg = prog;
    this.keptVao = gl.createVertexArray()!;
    this.keptBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.keptVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.keptBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null);
    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_tex'), 2);
    return true;
  }

  /** What the canvas shows now, kept in a texture (reusing the last one's when it's the same size). */
  private keep(old: Kept | null, m: Matrix, w: number, h: number, pw: number, ph: number, view: string, span: string): Kept {
    const gl = this.gl;
    const tex = old?.tex ?? gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (!old || old.pw !== pw || old.ph !== ph) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, pw, ph);
    gl.activeTexture(gl.TEXTURE0);
    return { tex, pw, ph, m: { ...m }, w, h, view, ver: this.ver, span };
  }

  /**
   * The whole drawing's kept picture: what the canvas shows now, in the middle of a bigger picture whose edges (past
   * the canvas) are drawn once the view is still (see drawEdges). Without the effects passes it is just the canvas (see keep).
   */
  private keepWhole(old: Kept | null, m: Matrix, w: number, h: number, pw: number, ph: number, dpr: number, view: string): Kept {
    const gl = this.gl;
    const fx = this.fxReady();
    if (!fx) return this.keep(old?.big ? null : old, m, w, h, pw, ph, view, '');
    let margin = Math.min(1024, Math.round(0.4 * Math.max(pw, ph)));
    margin = Math.max(0, Math.min(margin, Math.floor((fx.max - Math.max(pw, ph)) / 2)));
    const W = pw + 2 * margin;
    const H = ph + 2 * margin;
    let big = old?.big;
    // Edges half drawn for the old view are let go.
    if (old?.next) fx.give(old.next);
    if (big && (big.tw < W || big.th < H)) {
      fx.give(big);
      big = undefined;
    }
    if (old && !old.big) gl.deleteTexture(old.tex);
    if (!big) big = fx.take(W, H, false, -margin, -margin, 1, true);
    else {
      big.ox = big.oy = -margin;
      big.vw = W;
      big.vh = H;
      gl.bindFramebuffer(gl.FRAMEBUFFER, big.fbo);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    // The canvas, into the middle.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, big.tex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, margin, margin, 0, 0, pw, ph);
    gl.activeTexture(gl.TEXTURE0);
    return {
      tex: big.tex!,
      pw,
      ph,
      m: { ...m },
      w,
      h,
      view,
      ver: this.ver,
      span: '',
      big,
      margin,
      dpr,
      uw: W / big.tw,
      uh: H / big.th,
      edges: margin ? performance.now() : 0,
    };
  }

  /**
   * The kept picture's edges past the canvas, a frame's worth at a time (the drawing in paint order, `EDGE_VERTICES`
   * a frame) into a picture of their own (rough-edged: it's only seen while the view moves, and drawn sharp again once
   * it stops); once all of it is in, the canvas's sharp picture goes back in the middle and it takes the kept
   * picture's place. Till then the kept picture is shown as it was. Returns whether the edges are done.
   */
  private drawEdges(k: Kept, m: Matrix, w: number, h: number, dpr: number, clip: [number, number, number, number] | null): boolean {
    const gl = this.gl;
    const fx = this.fx;
    const big = k.big;
    if (!fx || !big) {
      k.edges = 0;
      return true;
    }
    const margin = k.margin ?? 0;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (!k.next) {
      k.next = fx.take(pw + 2 * margin, ph + 2 * margin, false, -margin, -margin, 1, true);
      k.at = 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, k.next.fbo);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    }
    const next = k.next;
    const from = k.at ?? 0;
    const to = this.edgeCut(from + EDGE_VERTICES);
    this.paintRange(m, w, h, dpr, clip, [from, to], next, [-margin, -margin, pw + margin, ph + margin]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    k.at = to;
    if (to < this.vertices) return false;
    // All in: the canvas shows the kept picture at this very view, so its sharp middle goes back in.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, next.tex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, margin, margin, 0, 0, pw, ph);
    gl.activeTexture(gl.TEXTURE0);
    fx.give(big);
    k.big = next;
    k.tex = next.tex!;
    k.uw = next.vw / next.tw;
    k.uh = next.vh / next.th;
    k.next = undefined;
    k.edges = 0;
    return true;
  }

  /**
   * Where a frame's share of the edges may end, at or past `want` (vertices): never inside a stencilled shape (drawn
   * whole) or a layer drawn as one picture (its effects need all of it).
   */
  private edgeCut(want: number): number {
    let q = Math.min(this.vertices, Math.ceil(want / 3) * 3);
    for (let moved = true; moved && q < this.vertices;) {
      moved = false;
      for (const i of this.fxInfo.values())
        if (i.first < q && q < i.end) {
          q = i.end;
          moved = true;
        }
      for (const r of this.runs)
        if (r.mode !== PAINT.plain && r.first < q && q < r.first + r.count) {
          q = r.first + r.count;
          moved = true;
        }
    }
    return Math.min(q, this.vertices);
  }

  /** The effects passes (made the first time they're needed), or null when the card can't run them. */
  private fxReady(): FxPass | null {
    if (this.host) return (this.fx = this.host.fxReady());
    if (!this.fx && !this.fxFailed) {
      this.fx = FxPass.create(this.gl);
      this.fxFailed = !this.fx;
    }
    return this.fx;
  }

  /** A kept picture, placed where its drawing sits in the view `m` now. */
  private showKept(k: Kept, m: Matrix, w: number, h: number) {
    const gl = this.gl;
    // The kept canvas's corners in drawing units (the view never turns, so it's a box), and past them its margin.
    const ix = (x: number) => (x - k.m.e) / k.m.a;
    const iy = (y: number) => (y - k.m.f) / k.m.d;
    const mc = (k.margin ?? 0) / (k.dpr ?? 1);
    const x0 = ix(-mc);
    const x1 = ix(k.w + mc);
    const y0 = iy(-mc);
    const y1 = iy(k.h + mc);
    const u = k.uw ?? 1;
    const v = k.uh ?? 1;
    const quad = new Float32Array([x0, y0, 0, v, x1, y0, u, v, x1, y1, u, 0, x0, y0, 0, v, x1, y1, u, 0, x0, y1, 0, 0]);
    gl.useProgram(this.keptProg);
    gl.bindVertexArray(this.keptVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.keptBuf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STREAM_DRAW);
    const sx = 2 / w;
    const sy = -2 / h;
    gl.uniformMatrix3fv(gl.getUniformLocation(this.keptProg!, 'u_view'), false, [m.a * sx, m.b * sy, 0, m.c * sx, m.d * sy, 0, m.e * sx - 1, m.f * sy + 1, 1]);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, k.tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }

  /** The paints whose vertices lie in `[lo, hi)`, drawn over what the canvas holds. */
  private paintRange(
    m: Matrix,
    w: number,
    h: number,
    dpr: number,
    clip: [number, number, number, number] | null,
    [lo, hi]: [number, number],
    base: Target | null = null,
    area?: Rect,
  ) {
    const gl = this.gl;
    if (!this.runs.length || lo >= hi) return;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    // Drawing units → CSS pixels → clip space (y down on screen, up in clip space).
    const sx = 2 / w;
    const sy = -2 / h;
    gl.useProgram(this.prog);
    gl.uniformMatrix3fv(this.uView, false, [m.a * sx, m.b * sy, 0, m.c * sx, m.d * sy, 0, m.e * sx - 1, m.f * sy + 1, 1]);
    gl.uniformMatrix3fv(this.uGlide, false, this.glideM ?? [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    gl.uniform1f(this.uRows, this.gradRows);
    // The artboard's edges in device pixels (the view never turns, so it stays a box), from the bottom left.
    let board: Rect | null = null;
    if (clip) {
      const x0 = (m.a * clip[0] + m.e) * dpr;
      const x1 = (m.a * (clip[0] + clip[2]) + m.e) * dpr;
      const y0 = (m.d * clip[1] + m.f) * dpr;
      const y1 = (m.d * (clip[1] + clip[3]) + m.f) * dpr;
      board = [Math.round(Math.min(x0, x1)), ph - Math.round(Math.max(y0, y1)), Math.round(Math.max(x0, x1)), ph - Math.round(Math.min(y0, y1))];
    }
    // Layers drawn as one picture, outermost first; what's drawn now goes into the innermost one's picture.
    const stack: Level[] = [];
    const into = () => {
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].masking) return stack[k].mt;
        if (stack[k].t) return stack[k].t;
      }
      return base;
    };
    let clipOn = false;
    // The shapes' program, drawing into the current picture (or the canvas).
    const main = () => {
      const t = into();
      const tile = this.fx ? this.fx.bind(t, pw, ph) : [1, 1, 0, 0];
      if (!this.fx) gl.viewport(0, 0, pw, ph);
      gl.useProgram(this.prog);
      gl.uniform4f(this.uTile, tile[0], tile[1], tile[2], tile[3]);
      gl.bindVertexArray(this.vao);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.focTex);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.gradTex);
      gl.disable(gl.SCISSOR_TEST);
      clipOn = false;
    };
    const view = { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f, dpr };
    // A box in drawing units → device pixels from the bottom left (moved by the slide when it's sliding).
    const toDevice = (b: [number, number, number, number], slid: boolean): Rect => {
      const pts: [number, number][] = [
        [b[0], b[1]],
        [b[2], b[1]],
        [b[2], b[3]],
        [b[0], b[3]],
      ];
      if (slid && this.glideM) {
        const g = this.glideM;
        for (const [x, y] of pts.slice()) pts.push([g[0] * x + g[3] * y + g[6], g[1] * x + g[4] * y + g[7]]);
      }
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const [x, y] of pts) {
        const px = (m.a * x + m.c * y + m.e) * dpr;
        const py = ph - (m.b * x + m.d * y + m.f) * dpr;
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        y0 = Math.min(y0, py);
        y1 = Math.max(y1, py);
      }
      return [Math.floor(x0) - 2, Math.floor(y0) - 2, Math.ceil(x1) + 2, Math.ceil(y1) + 2];
    };
    const push = (layer: FxLayer, clipped: boolean) => {
      const info = this.fxInfo.get(layer.id)!;
      const fx = this.fx;
      const skip = !fx || stack.some((l) => !l.t);
      if (skip || !Number.isFinite(info.own[0])) {
        stack.push({ info, t: null, r: [0, 0, 0, 0], cut: null, clip: clipped, mt: null, masking: false });
        return;
      }
      const [rx, ry] = reachOf(layer);
      const f = info.full;
      const slid = !!this.glideM && info.first < this.span[1] && info.end > this.span[0];
      const reach = toDevice([f[0] - rx, f[1] - ry, f[2] + rx, f[3] + ry], slid);
      // SVG cuts a filter's result to its region: the layer's box and half as much again all round.
      let cut: Rect | null = null;
      if (layer.effects.length) {
        const o = info.own;
        const hx = (o[2] - o[0]) / 2;
        const hy = (o[3] - o[1]) / 2;
        cut = toDevice([o[0] - hx, o[1] - hy, o[2] + hx, o[3] + hy], slid);
      }
      if (clipped && board)
        cut = cut ? [Math.max(cut[0], board[0]), Math.max(cut[1], board[1]), Math.min(cut[2], board[2]), Math.min(cut[3], board[3])] : board;
      // Only what can show: the canvas, and as far past it as the effects pull in from.
      const padX = (reach[2] - reach[0]) / 2;
      const padY = (reach[3] - reach[1]) / 2;
      const ex = Math.min(padX, Math.max(0, rx * Math.hypot(m.a, m.b) * dpr));
      const ey = Math.min(padY, Math.max(0, ry * Math.hypot(m.c, m.d) * dpr));
      const [ax0, ay0, ax1, ay1] = area ?? [0, 0, pw, ph];
      let r: Rect = [Math.max(reach[0], ax0 - ex), Math.max(reach[1], ay0 - ey), Math.min(reach[2], ax1 + ex), Math.min(reach[3], ay1 + ey)];
      if (cut) r = [Math.max(r[0], cut[0]), Math.max(r[1], cut[1]), Math.min(r[2], cut[2]), Math.min(r[3], cut[3])];
      // Lined up on 64 pixels, so blurs at a smaller size stay on whole pixels.
      const x0 = Math.floor(r[0] / 64) * 64;
      const y0 = Math.floor(r[1] / 64) * 64;
      r = [x0, y0, Math.min(x0 + fx.max, Math.ceil(r[2])), Math.min(y0 + fx.max, Math.ceil(r[3]))];
      if (r[2] <= r[0] || r[3] <= r[1]) {
        stack.push({ info, t: null, r, cut, clip: clipped, mt: null, masking: false });
        return;
      }
      const t = fx.take(r[2] - r[0], r[3] - r[1], true, r[0], r[1]);
      const mt = layer.mask || layer.backdrop ? fx.take(r[2] - r[0], r[3] - r[1], true, r[0], r[1]) : null;
      stack.push({ info, t, r, cut, clip: clipped, slid, mt, masking: false });
      main();
    };
    const pop = () => {
      const l = stack.pop()!;
      const fx = this.fx;
      if (!l.t || !fx) {
        fx?.give(l.mt);
        return;
      }
      const layer = l.info.layer;
      const src = fx.resolve(l.t, l.r);
      fx.give(l.t);
      let out = fx.apply(src, l.r, layer, { ...view, glide: l.slid ? this.glideM : null }, pw, ph);
      let cut = l.cut;
      if (layer.backdrop && l.mt) {
        // What's behind, blurred, under the layer where its shapes are (then the layer itself over it).
        const mk = fx.resolve(l.mt, l.r);
        fx.give(l.mt);
        const bd = layer.backdrop;
        const zoom = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) * dpr;
        const px = (n: number) => n * layer.unit * zoom;
        const own = l.info.own;
        const ob = toDevice(own, !!l.slid);
        const line = bd.line
          ? ([
              ob[0] + bd.line[0] * (ob[2] - ob[0]),
              ob[1] + bd.line[1] * (ob[3] - ob[1]),
              ob[0] + bd.line[2] * (ob[2] - ob[0]),
              ob[1] + bd.line[3] * (ob[3] - ob[1]),
            ] as [number, number, number, number])
          : undefined;
        // (Device rows run upwards; the layer's line runs down its box, so its shares turn over.)
        const dline = line ? ([line[0], ob[3] - (line[1] - ob[1]), line[2], ob[3] - (line[3] - ob[1])] as [number, number, number, number]) : undefined;
        const glass = bd.glass
          ? {
              ks: [0, 1, 2].map((i) => 1 / (1 - Math.min(0.6, bd.glass!.bend + (bd.glass!.split > 0 ? (i - 1) * bd.glass!.split : 0)) * 0.6)) as [
                number,
                number,
                number,
              ],
              deep: px(bd.glass.deep),
              centre: [(ob[0] + ob[2]) / 2, (ob[1] + ob[3]) / 2] as [number, number],
            }
          : null;
        fx.backdrop(
          mk,
          l.r,
          into(),
          pw,
          ph,
          cut,
          { fill: bd.fill, board: toDevice(bd.board, false), sigma: px(bd.r), ...(bd.to !== undefined ? { sigma2: px(bd.to), line: dline } : {}) },
          glass,
        );
        fx.give(mk);
      } else if (layer.mask && l.mt) {
        // Seen through its mask (after its effects, before its opacity, as SVG does), inside the mask's area.
        const mk = fx.resolve(l.mt, l.r);
        fx.give(l.mt);
        const seen = fx.masked(out, mk, l.r, layer.mask.kind, pw, ph);
        if (out !== src) fx.give(out);
        fx.give(mk);
        out = seen;
        if (layer.mask.area) {
          const ar = toDevice(layer.mask.area, !!l.slid);
          cut = cut ? [Math.max(cut[0], ar[0]), Math.max(cut[1], ar[1]), Math.min(cut[2], ar[2]), Math.min(cut[3], ar[3])] : ar;
        }
      }
      if (layer.blend) fx.blendPut(out, l.r, layer.opacity, into(), pw, ph, cut, layer.blend);
      else fx.put(out, l.r, layer.opacity, into(), pw, ph, cut);
      if (out !== src) fx.give(out);
      fx.give(src);
      main();
    };
    main();
    for (const run of this.runs) {
      // Only the part of a batched run inside the range; a stencilled run is one paint, wholly in or out.
      const first = Math.max(run.first, lo);
      const end = Math.min(run.first + run.count, hi);
      if (run.mode === PAINT.plain ? first >= end : run.first < lo || run.first >= hi) continue;
      // Into the layers it's drawn inside: out of those it isn't, then into the new ones.
      const want = run.fx ?? [];
      if (want.length || stack.length) {
        if (want.length) this.fxReady();
        let k = 0;
        while (k < stack.length && k < want.length && stack[k].info.layer.id === want[k].id) k++;
        while (stack.length > k) pop();
        while (stack.length < want.length) push(want[stack.length], run.clip);
        // A layer that can't show (off screen, or no effects on this card): nothing in it is drawn.
        if (stack.some((l) => !l.t)) continue;
        // A mask's shapes go into the innermost masked layer's mask; anything else into the pictures.
        let mi = -1;
        if (run.masker)
          for (let j = stack.length - 1; j >= 0; j--)
            if (stack[j].info.layer.mask || stack[j].info.layer.backdrop) {
              mi = j;
              break;
            }
        if (run.masker && (mi < 0 || !stack[mi].mt)) continue;
        let changed = false;
        stack.forEach((l, j) => {
          const want = j === mi;
          if (l.masking !== want) {
            l.masking = want;
            changed = true;
          }
        });
        if (changed) main();
      }
      const t = into();
      const wantClip = run.clip && !!board;
      if (wantClip !== clipOn) {
        if (wantClip) {
          const ox = t?.ox ?? 0;
          const oy = t?.oy ?? 0;
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(board![0] - ox, board![1] - oy, Math.max(0, board![2] - board![0]), Math.max(0, board![3] - board![1]));
        } else gl.disable(gl.SCISSOR_TEST);
        clipOn = wantClip;
      }
      if (run.image) {
        // A picture: its texture, and how it fits its box now its size is known (not drawn till it has loaded).
        const pic = this.pictures.get(run.image.href);
        if (!pic?.tex) continue;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, pic.tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, run.image.sharp ? gl.NEAREST : gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, run.image.sharp ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform4fv(this.uFit, imageFit(run.image.fit, run.image.boxW, run.image.boxH, pic.w, pic.h));
      }
      if (run.mode === PAINT.plain) {
        gl.disable(gl.STENCIL_TEST);
        gl.drawArrays(gl.TRIANGLES, first, end - first);
        continue;
      }
      gl.enable(gl.STENCIL_TEST);
      if (run.mode === PAINT.inside || run.mode === PAINT.outside) {
        // The shape's windings into the stencil; the stroke where it's inside (or outside), each pixel once; then wiped.
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 0, 0xff);
        if (run.evenOdd) gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
        else {
          gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
          gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
        }
        gl.drawArrays(gl.TRIANGLES, run.coverFirst, run.coverCount);
        gl.colorMask(true, true, true, true);
        if (run.mode === PAINT.inside) {
          gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.ZERO);
        } else {
          gl.stencilFunc(gl.EQUAL, 0, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        }
        gl.drawArrays(gl.TRIANGLES, run.first, run.count);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 0, 0xff);
        gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO);
        gl.drawArrays(gl.TRIANGLES, run.extraFirst, run.extraCount);
        gl.colorMask(true, true, true, true);
        continue;
      }
      if (run.mode === PAINT.once) {
        // Each pixel takes the stroke once, then the marks are wiped for the next shape.
        gl.stencilFunc(gl.EQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        gl.drawArrays(gl.TRIANGLES, run.first, run.count);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.ZERO);
        gl.drawArrays(gl.TRIANGLES, run.first, run.count);
        gl.colorMask(true, true, true, true);
        continue;
      }
      // Fill by rule: count windings in the stencil, then paint (and wipe) where it's inside.
      gl.colorMask(false, false, false, false);
      gl.stencilFunc(gl.ALWAYS, 0, 0xff);
      if (run.mode === PAINT.evenodd) gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
      else {
        gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
        gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
      }
      gl.drawArrays(gl.TRIANGLES, run.first, run.count);
      gl.colorMask(true, true, true, true);
      gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
      gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO);
      gl.drawArrays(gl.TRIANGLES, run.coverFirst, run.coverCount);
    }
    while (stack.length) pop();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
  }

  /** The kept picture's margin past the canvas, and whether its edges are drawn, as "margin/yes", "margin/no" or "margin/<done>of<all>" (for tests). */
  get tiles() {
    const k = this.kept.whole;
    return k ? `${k.margin ?? 0}/${k.edges ? (k.next ? `${k.at}of${this.vertices}` : 'no') : 'yes'}` : '';
  }

  /** How many layers are drawn as one picture (for tests). */
  get layers() {
    return this.fxInfo.size;
  }

  dispose() {
    const gl = this.gl;
    gl.deleteBuffer(this.pos);
    gl.deleteBuffer(this.col);
    gl.deleteBuffer(this.glide);
    gl.deleteBuffer(this.paint);
    gl.deleteBuffer(this.anchor);
    gl.deleteTexture(this.gradTex);
    gl.deleteTexture(this.focTex);
    for (const pic of this.pictures.values()) if (pic.tex) gl.deleteTexture(pic.tex);
    this.pictures.clear();
    for (const k of Object.values(this.kept)) if (k && !k.big) gl.deleteTexture(k.tex);
    gl.deleteVertexArray(this.vao);
    if (this.host) return;
    if (this.keptProg) gl.deleteProgram(this.keptProg);
    if (this.keptVao) gl.deleteVertexArray(this.keptVao);
    if (this.keptBuf) gl.deleteBuffer(this.keptBuf);
    this.fx?.dispose();
    gl.deleteProgram(this.prog);
  }
}
