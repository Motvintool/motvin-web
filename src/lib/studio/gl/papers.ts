import type { Part } from './boards';

/**
 * The artboards' backgrounds and pixel grids, drawn under what's on the canvas already (so a drawing's blends never see
 * them, as in a picture of it), all in one call.
 */
export type Paper = {
  /** Device pixels from the top left: left, top, right, bottom. */
  box: Part;
  /** Background colour, see-through ones already put over the board's own. */
  color: [number, number, number];
  /** Device pixels between grid lines; 0 for no grid. */
  step: number;
};
type Rgba = [number, number, number, number];

const VS = `#version 300 es
in vec2 a_at;
in vec4 a_box;
in vec4 a_look;
uniform vec2 u_size;
uniform float u_line;
flat out vec4 v_box;
flat out vec4 v_look;
void main() {
  // (Its outer grid lines sit half outside.)
  float out_ = a_look.w > 0.0 ? ceil(u_line * 0.5) : 0.0;
  vec2 p = mix(a_box.xy - out_, a_box.zw + out_, a_at);
  gl_Position = vec4(p.x / u_size.x * 2.0 - 1.0, 1.0 - p.y / u_size.y * 2.0, 0.0, 1.0);
  v_box = a_box;
  v_look = a_look;
}`;
const FS = `#version 300 es
precision highp float;
flat in vec4 v_box;
flat in vec4 v_look;
uniform vec2 u_size;
uniform float u_line;
uniform vec4 u_grid;
uniform vec4 u_strong;
out vec4 o;
// How much of this pixel a line that far away covers.
float cover(float d) { return clamp(u_line * 0.5 - abs(d) + 0.5, 0.0, 1.0); }
// Lines every step across a side of this length: every fourth one is a strong one.
vec2 lines(float at, float len, float s) {
  float n = floor(len / s + 0.5);
  float i = clamp(floor(at / s + 0.5), 0.0, n);
  float strong = clamp(floor(at / (4.0 * s) + 0.5), 0.0, floor(n / 4.0)) * 4.0;
  float thin = mod(i, 4.0) > 0.5 ? cover(at - i * s) : max(cover(at - (i + 1.0) * s) * step(i + 0.5, n), cover(at - (i - 1.0) * s) * step(0.5, i));
  return vec2(thin, cover(at - strong * s));
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) - v_box.xy;
  vec2 len = v_box.zw - v_box.xy;
  float inX = step(0.0, p.x) * step(p.x, len.x);
  float inY = step(0.0, p.y) * step(p.y, len.y);
  o = vec4(v_look.rgb, 1.0) * inX * inY;
  if (v_look.w <= 0.0) return;
  vec2 x = lines(p.x, len.x, v_look.w) * inY;
  vec2 y = lines(p.y, len.y, v_look.w) * inX;
  vec2 c = 1.0 - (1.0 - x) * (1.0 - y);
  o = u_grid * c.x + o * (1.0 - u_grid.a * c.x);
  o = u_strong * c.y + o * (1.0 - u_strong.a * c.y);
}`;

export class Papers {
  private data = new Float32Array(0);
  private constructor(
    private gl: WebGL2RenderingContext,
    private prog: WebGLProgram,
    private vao: WebGLVertexArrayObject,
    private corners: WebGLBuffer,
    private buf: WebGLBuffer,
  ) {}

  static create(gl: WebGL2RenderingContext): Papers | null {
    const prog = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VS],
      [gl.FRAGMENT_SHADER, FS],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    ['a_at', 'a_box', 'a_look'].forEach((n, i) => gl.bindAttribLocation(prog, i, n));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (const i of [1, 2]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, (i - 1) * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    return new Papers(gl, prog, vao, corners, buf);
  }

  /** `papers` from the bottom one to the top one; the grids' colours straight, `line` device pixels wide. */
  draw(papers: Paper[], grid: Rgba, strong: Rgba, line: number, w: number, h: number) {
    if (!papers.length) return;
    const gl = this.gl;
    if (this.data.length < papers.length * 8) this.data = new Float32Array(papers.length * 16);
    // (Each goes under what's there, so the top one goes first.)
    for (let i = 0, o = 0; i < papers.length; i++, o += 8) {
      const p = papers[papers.length - 1 - i];
      this.data.set(p.box, o);
      this.data.set(p.color, o + 4);
      this.data[o + 7] = p.step;
    }
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, papers.length * 8), gl.STREAM_DRAW);
    const at = (n: string) => gl.getUniformLocation(this.prog, n);
    const pre = (c: Rgba) => [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]];
    gl.uniform2f(at('u_size'), w, h);
    gl.uniform1f(at('u_line'), line);
    gl.uniform4fv(at('u_grid'), pre(grid));
    gl.uniform4fv(at('u_strong'), pre(strong));
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, papers.length);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    gl.deleteBuffer(this.corners);
    gl.deleteBuffer(this.buf);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.prog);
  }
}
