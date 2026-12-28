/**
 * Point editing on the graphics card, like Figma: every point's dot and every curve handle's line drawn by WebGL in
 * one go, instead of one page element each (a traced logo's 12,000 dots made the browser restyle and repaint them all
 * on every change). The look matches the SVG handles: white dots ringed in the accent, small grey dots on shapes that
 * aren't picked, the held point filled, dashed handle lines.
 */

/** How a dot is drawn. */
export const DOT = { dim: 0, point: 1, control: 2, active: 3, hover: 4, ring: 5, dimHover: 6 } as const;
/** How a handle line is drawn. */
export const LINE = { dashed: 0, active: 1, thin: 2 } as const;

/** Floats per dot: x, y, radius (drawing units), style. */
export const DOT_FLOATS = 4;
/** Floats per line: x1, y1, x2, y2, style. */
export const LINE_FLOATS = 5;

type RGBA = [number, number, number, number];
export type HandleColors = { line: RGBA; accent: RGBA; white: RGBA; tint: RGBA; surface: RGBA };

/** Drawing units to CSS pixels on the canvas: x' = a·x + c·y + e, y' = b·x + d·y + f (a DOMMatrix's 2D part). */
export type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };

const DOT_VS = `#version 300 es
in vec2 a_corner;
in vec2 a_at;
in float a_r;
in float a_style;
uniform mat3 u_m;
uniform vec2 u_view;
uniform float u_scale;
out vec2 v_local;
out float v_rpx;
flat out int v_style;
void main() {
  float rpx = a_r * u_scale;
  float pad = rpx + 3.0;
  vec2 px = (u_m * vec3(a_at, 1.0)).xy + a_corner * pad;
  v_local = a_corner * pad;
  v_rpx = rpx;
  v_style = int(a_style + 0.5);
  vec2 clip = px / u_view * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const DOT_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in float v_rpx;
flat in int v_style;
uniform vec4 u_fill[7];
uniform vec4 u_stroke[7];
uniform float u_sw[7];
out vec4 color;
float cover(float edge, float d) { return clamp(edge - d + 0.5, 0.0, 1.0); }
void main() {
  float d = length(v_local);
  vec4 fill = u_fill[v_style];
  vec4 st = u_stroke[v_style];
  float w = u_sw[v_style];
  float outer = v_rpx + w * 0.5;
  float inner = v_rpx - w * 0.5;
  float cov = cover(outer, d);
  float inStroke = w > 0.0 ? 1.0 - cover(inner, d) : 0.0;
  vec4 c = mix(fill, st, inStroke);
  float a = c.a * cov;
  if (a <= 0.0) discard;
  color = vec4(c.rgb * a, a);
}`;

const LINE_VS = `#version 300 es
in vec2 a_corner;
in vec2 a_p1;
in vec2 a_p2;
in float a_style;
uniform mat3 u_m;
uniform vec2 u_view;
uniform float u_dpr;
out float v_along;
out float v_side;
flat out int v_style;
void main() {
  vec2 p1 = (u_m * vec3(a_p1, 1.0)).xy;
  vec2 p2 = (u_m * vec3(a_p2, 1.0)).xy;
  vec2 dir = p2 - p1;
  float len = length(dir);
  vec2 n = len > 0.0 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  float half_w = 1.5 * u_dpr;
  vec2 px = mix(p1, p2, a_corner.x) + n * a_corner.y * half_w;
  v_along = a_corner.x * len;
  v_side = a_corner.y * half_w;
  v_style = int(a_style + 0.5);
  vec2 clip = px / u_view * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const LINE_FS = `#version 300 es
precision highp float;
in float v_along;
in float v_side;
flat in int v_style;
uniform vec4 u_color;
uniform float u_dpr;
out vec4 color;
void main() {
  float w = (v_style == 1 ? 1.25 : 1.0) * u_dpr;
  float cov = clamp(w * 0.5 - abs(v_side) + 0.5, 0.0, 1.0);
  if (v_style == 0 && mod(v_along, 6.0 * u_dpr) >= 3.0 * u_dpr) discard;
  float a = u_color.a * cov;
  if (a <= 0.0) discard;
  color = vec4(u_color.rgb * a, a);
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram | null {
  const make = (type: number, src: string) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('[motvin gl]', gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  };
  const v = make(gl.VERTEX_SHADER, vs);
  const f = make(gl.FRAGMENT_SHADER, fs);
  const p = gl.createProgram();
  if (!v || !f || !p) return null;
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.warn('[motvin gl]', gl.getProgramInfoLog(p));
    return null;
  }
  return p;
}

export class HandleLayer {
  private dotProg: WebGLProgram;
  private lineProg: WebGLProgram;
  private dotVao: WebGLVertexArrayObject;
  private lineVao: WebGLVertexArrayObject;
  private dotBuf: WebGLBuffer;
  private lineBuf: WebGLBuffer;
  private dots = 0;
  private lines = 0;
  private colors: HandleColors = {
    line: [0.55, 0.57, 0.62, 1],
    accent: [0.49, 0.36, 1, 1],
    white: [1, 1, 1, 1],
    tint: [0.88, 0.85, 1, 1],
    surface: [0.12, 0.12, 0.13, 1],
  };

  /** A layer on this canvas, or null where WebGL 2 isn't there (the SVG handles are used then). */
  static create(canvas: HTMLCanvasElement): HandleLayer | null {
    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true, alpha: true, preserveDrawingBuffer: false });
    if (!gl) return null;
    try {
      return new HandleLayer(gl);
    } catch {
      return null;
    }
  }

  private constructor(private gl: WebGL2RenderingContext) {
    const dotProg = compile(gl, DOT_VS, DOT_FS);
    const lineProg = compile(gl, LINE_VS, LINE_FS);
    if (!dotProg || !lineProg) throw new Error('shaders');
    this.dotProg = dotProg;
    this.lineProg = lineProg;
    const quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const strip = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, strip);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);

    this.dotBuf = gl.createBuffer()!;
    this.dotVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.dotVao);
    this.attrib(dotProg, 'a_corner', quad, 2, 8, 0, 0);
    this.attrib(dotProg, 'a_at', this.dotBuf, 2, DOT_FLOATS * 4, 0, 1);
    this.attrib(dotProg, 'a_r', this.dotBuf, 1, DOT_FLOATS * 4, 8, 1);
    this.attrib(dotProg, 'a_style', this.dotBuf, 1, DOT_FLOATS * 4, 12, 1);

    this.lineBuf = gl.createBuffer()!;
    this.lineVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.lineVao);
    this.attrib(lineProg, 'a_corner', strip, 2, 8, 0, 0);
    this.attrib(lineProg, 'a_p1', this.lineBuf, 2, LINE_FLOATS * 4, 0, 1);
    this.attrib(lineProg, 'a_p2', this.lineBuf, 2, LINE_FLOATS * 4, 8, 1);
    this.attrib(lineProg, 'a_style', this.lineBuf, 1, LINE_FLOATS * 4, 16, 1);
    gl.bindVertexArray(null);
  }

  private attrib(prog: WebGLProgram, name: string, buf: WebGLBuffer, size: number, stride: number, offset: number, divisor: number) {
    const gl = this.gl;
    const loc = gl.getAttribLocation(prog, name);
    if (loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    gl.vertexAttribDivisor(loc, divisor);
  }

  setColors(colors: HandleColors) {
    this.colors = colors;
  }

  /** How many handle lines there are (for tests). */
  get lineCount() {
    return this.lines;
  }

  /** The dots (DOT_FLOATS each, drawn in order, so later ones are on top) and handle lines (LINE_FLOATS each). */
  setData(dots: Float32Array, lines: Float32Array) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dotBuf);
    gl.bufferData(gl.ARRAY_BUFFER, dots, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, lines, gl.DYNAMIC_DRAW);
    this.dots = dots.length / DOT_FLOATS;
    this.lines = lines.length / LINE_FLOATS;
  }

  /**
   * Draws everything: `m` maps drawing units to CSS pixels of a canvas `w` × `h` CSS pixels at `dpr`. `sizeScale` is
   * how many CSS pixels a drawing unit of dot size is (the dots keep their size on screen while a zoom settles).
   */
  draw(m: Matrix, w: number, h: number, dpr: number, visible = true, sizeScale = Math.hypot(m.a, m.b)) {
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    gl.viewport(0, 0, pw, ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!visible || (!this.dots && !this.lines)) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // Drawn in device pixels: the matrix and the view are scaled by dpr, so sizes stay in CSS pixels on screen.
    const mat = new Float32Array([m.a * dpr, m.b * dpr, 0, m.c * dpr, m.d * dpr, 0, m.e * dpr, m.f * dpr, 1]);
    const scale = sizeScale * dpr;
    const { line, accent, white, tint, surface } = this.colors;
    const clear: RGBA = [0, 0, 0, 0];
    const ring: RGBA = [accent[0], accent[1], accent[2], 0.18];

    if (this.lines) {
      gl.useProgram(this.lineProg);
      gl.uniformMatrix3fv(gl.getUniformLocation(this.lineProg, 'u_m'), false, mat);
      gl.uniform2f(gl.getUniformLocation(this.lineProg, 'u_view'), pw, ph);
      gl.uniform4fv(gl.getUniformLocation(this.lineProg, 'u_color'), accent);
      gl.uniform1f(gl.getUniformLocation(this.lineProg, 'u_dpr'), dpr);
      gl.bindVertexArray(this.lineVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.lines);
    }
    if (this.dots) {
      gl.useProgram(this.dotProg);
      gl.uniformMatrix3fv(gl.getUniformLocation(this.dotProg, 'u_m'), false, mat);
      gl.uniform2f(gl.getUniformLocation(this.dotProg, 'u_view'), pw, ph);
      gl.uniform1f(gl.getUniformLocation(this.dotProg, 'u_scale'), scale);
      // dim, point, control, active, hover, ring, dimHover — as the CSS for .mvs-handle.
      const fills: RGBA[] = [line, white, white, accent, tint, ring, accent];
      const strokes: RGBA[] = [clear, accent, accent, surface, accent, clear, clear];
      const widths = [0, 1.5, 1.5, 1.5, 2.5, 0, 0].map((x) => x * dpr);
      gl.uniform4fv(gl.getUniformLocation(this.dotProg, 'u_fill'), fills.flat());
      gl.uniform4fv(gl.getUniformLocation(this.dotProg, 'u_stroke'), strokes.flat());
      gl.uniform1fv(gl.getUniformLocation(this.dotProg, 'u_sw'), widths);
      gl.bindVertexArray(this.dotVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.dots);
    }
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    gl.deleteBuffer(this.dotBuf);
    gl.deleteBuffer(this.lineBuf);
    gl.deleteVertexArray(this.dotVao);
    gl.deleteVertexArray(this.lineVao);
    gl.deleteProgram(this.dotProg);
    gl.deleteProgram(this.lineProg);
    // The context isn't thrown away: the same canvas may start a layer again (React runs effects twice in dev), and a
    // thrown-away context can't draw again. The browser frees it with its canvas.
  }
}
