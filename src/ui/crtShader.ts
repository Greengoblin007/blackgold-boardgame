// El shader de televisor antiguo de crtemu.h, de Mattias Gustavsson
// (https://github.com/mattiasgustavsson/crtview, MIT / dominio público), traducido a WebGL y sin
// su curvatura: colores separados, «fantasma» con resplandor, scanlines que se mueven, máscara de
// fósforo, viñeta, ruido y un leve parpadeo. Lo usa «Pantalla: CRT» (crt.ts).

export const VS = `
attribute vec4 pos;
varying vec2 uv;
void main() { gl_Position = vec4(pos.xy, 0.0, 1.0); uv = pos.zw; }`;

export const BLUR_FS = `
precision mediump float;
varying vec2 uv;
uniform vec2 blur;
uniform sampler2D tex;
void main() {
  vec4 sum = texture2D(tex, uv) * 0.2270270270;
  sum += texture2D(tex, uv - 4.0 * blur) * 0.0162162162;
  sum += texture2D(tex, uv - 3.0 * blur) * 0.0540540541;
  sum += texture2D(tex, uv - 2.0 * blur) * 0.1216216216;
  sum += texture2D(tex, uv - 1.0 * blur) * 0.1945945946;
  sum += texture2D(tex, uv + 1.0 * blur) * 0.1945945946;
  sum += texture2D(tex, uv + 2.0 * blur) * 0.1216216216;
  sum += texture2D(tex, uv + 3.0 * blur) * 0.0540540541;
  sum += texture2D(tex, uv + 4.0 * blur) * 0.0162162162;
  gl_FragColor = sum;
}`;

// El pase CRT de crtemu.h, tal cual (sin el marco de televisor ni los ajustes que no usa).
export const CRT_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 uv;
uniform vec2 resolution;
uniform float time;
// sep: escala la separación de colores y el temblor (1 = como crtemu, pensado para imágenes de
// pocos píxeles; en la página entera, mucho menos: si no, el texto se ve doble y borroso).
// ghost: intensidad del «fantasma» (crtemu: 0.15).
uniform float sep;
uniform float ghost;
uniform sampler2D backbuffer;
uniform sampler2D blurbuffer;

vec3 tsample(sampler2D samp, vec2 tc) {
  vec3 s = pow(abs(texture2D(samp, vec2(tc.x, 1.0 - tc.y)).rgb), vec3(2.2));
  return s * vec3(1.25);
}
vec3 filmic(vec3 c) {
  vec3 x = max(vec3(0.0), c - vec3(0.004));
  return (x * (6.2 * x + 0.5)) / (x * (6.2 * x + 1.7) + 0.06);
}
float rand(vec2 co) { return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 cuv = uv; // (sin la curvatura del tubo de crtemu: no se quiere)
  vec2 scuv = cuv;
  vec3 col;
  float x = sin(0.1 * time + cuv.y * 13.0) * sin(0.23 * time + cuv.y * 19.0) * sin(0.3 + 0.11 * time + cuv.y * 23.0) * 0.0012;
  float o = sin(gl_FragCoord.y / 1.5) / resolution.x;
  x += o * 0.25;
  x *= 0.2 * sep;
  col.r = tsample(backbuffer, vec2(x + scuv.x + 0.0009 * sep, scuv.y + 0.0009 * sep)).x + 0.02;
  col.g = tsample(backbuffer, vec2(x + scuv.x + 0.0000, scuv.y - 0.0011 * sep)).y + 0.02;
  col.b = tsample(backbuffer, vec2(x + scuv.x - 0.0015 * sep, scuv.y + 0.0000)).z + 0.02;
  float i = clamp(col.r * 0.299 + col.g * 0.587 + col.b * 0.114, 0.0, 1.0);
  i = pow(1.0 - pow(i, 2.0), 1.0);
  i = (1.0 - i) * 0.85 + 0.15;

  float ghs = ghost;
  vec3 r = tsample(blurbuffer, (vec2(x - 0.014, -0.027) * 0.85 + 0.007 * vec2(0.35 * sin(1.0 / 7.0 + 15.0 * cuv.y + 0.9 * time),
      0.35 * sin(2.0 / 7.0 + 10.0 * cuv.y + 1.37 * time))) * sep + vec2(scuv.x + 0.001 * sep, scuv.y + 0.001 * sep)).xyz * vec3(0.5, 0.25, 0.25);
  vec3 g = tsample(blurbuffer, (vec2(x - 0.019, -0.020) * 0.85 + 0.007 * vec2(0.35 * cos(1.0 / 9.0 + 15.0 * cuv.y + 0.5 * time),
      0.35 * sin(2.0 / 9.0 + 10.0 * cuv.y + 1.50 * time))) * sep + vec2(scuv.x + 0.000, scuv.y - 0.002 * sep)).xyz * vec3(0.25, 0.5, 0.25);
  vec3 b = tsample(blurbuffer, (vec2(x - 0.017, -0.003) * 0.85 + 0.007 * vec2(0.35 * sin(2.0 / 3.0 + 15.0 * cuv.y + 0.7 * time),
      0.35 * cos(2.0 / 3.0 + 10.0 * cuv.y + 1.63 * time))) * sep + vec2(scuv.x - 0.002 * sep, scuv.y + 0.000)).xyz * vec3(0.25, 0.25, 0.5);
  col += vec3(ghs * (1.0 - 0.299)) * pow(clamp(vec3(3.0) * r, vec3(0.0), vec3(1.0)), vec3(2.0)) * vec3(i);
  col += vec3(ghs * (1.0 - 0.587)) * pow(clamp(vec3(3.0) * g, vec3(0.0), vec3(1.0)), vec3(2.0)) * vec3(i);
  col += vec3(ghs * (1.0 - 0.114)) * pow(clamp(vec3(3.0) * b, vec3(0.0), vec3(1.0)), vec3(2.0)) * vec3(i);

  col *= vec3(0.95, 1.05, 0.95);
  col = clamp(col * 1.3 + 0.75 * col * col + 1.25 * col * col * col * col * col, vec3(0.0), vec3(10.0));

  float vig = (0.1 + 1.0 * 16.0 * cuv.x * cuv.y * (1.0 - cuv.x) * (1.0 - cuv.y));
  vig = 1.3 * pow(vig, 0.5);
  col *= vig;

  float scans = clamp(0.35 + 0.18 * sin(6.0 * time + cuv.y * resolution.y * 1.5), 0.0, 1.0);
  col = col * vec3(pow(scans, 0.9));
  col *= 1.0 - 0.23 * (clamp((mod(gl_FragCoord.x, 3.0)) / 2.0, 0.0, 1.0));
  col = filmic(col);

  vec2 seed = cuv * resolution.xy;
  col -= 0.015 * pow(vec3(rand(seed + time), rand(seed + time * 2.0), rand(seed + time * 3.0)), vec3(1.5));
  col *= (1.0 - 0.004 * (sin(50.0 * time + cuv.y * 2.0) * 0.5 + 0.5));

  gl_FragColor = vec4(col, 1.0);
}`;

export function shader(gl: WebGLRenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'pos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}

export function target(gl: WebGLRenderingContext, w: number, h: number) {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb };
}
