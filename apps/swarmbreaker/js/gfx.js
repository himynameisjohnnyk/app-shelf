// gfx.js: the renderer. Everything in play is a textured quad from one sprite atlas, drawn in a single
// batch into an HDR buffer; additive and normal sprites share one blend state (premultiplied alpha, with
// additive quads writing zero alpha). A bloom chain, lens tint, vignette and film grain finish the frame.
'use strict';

const GFX = (() => {
  const MAXQ = 8000, VSZ = 10;
  let canvas, gl, hdr = false;
  let batch, bgProg, downProg, upProg, finalProg;
  let vao, vbo, data, nq = 0, atlasTex;
  let scene = null, chain = [];
  const frames = {}, ships = {};
  let BEAM, GLOW;

  const BATCH_VS = `#version 300 es
    layout(location=0) in vec2 aPos; layout(location=1) in vec2 aUV; layout(location=2) in vec4 aCol; layout(location=3) in vec2 aFx;
    uniform vec2 uShake; out vec2 vUV; out vec4 vCol; out vec2 vFx;
    void main() { vec2 p = (aPos + uShake) / vec2(2560.0, 1440.0) * 2.0 - 1.0; gl_Position = vec4(p.x, -p.y, 0.0, 1.0); vUV = aUV; vCol = aCol; vFx = aFx; }`;
  // vFx.x: 1 = additive. vFx.y: flash, the sprite whited out by that much.
  const BATCH_FS = `#version 300 es
    precision highp float; uniform sampler2D uTex; in vec2 vUV; in vec4 vCol; in vec2 vFx; out vec4 o;
    void main() { vec4 t = texture(uTex, vUV); vec3 rgb = mix(t.rgb * vCol.rgb, vec3(t.a) * 1.25, vFx.y); o = vec4(rgb * vCol.a, t.a * vCol.a * (1.0 - vFx.x)); }`;
  const BG_VS = `#version 300 es
    uniform vec4 uRect; uniform vec4 uUV; out vec2 vUV;
    void main() { vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)); vec2 p = (uRect.xy + q * uRect.zw) / vec2(2560.0, 1440.0) * 2.0 - 1.0;
      gl_Position = vec4(p.x, -p.y, 0.0, 1.0); vUV = uUV.xy + q * uUV.zw; }`;
  const BG_FS = `#version 300 es
    precision highp float; uniform sampler2D uTex; uniform vec4 uCol; in vec2 vUV; out vec4 o;
    void main() { o = texture(uTex, vUV) * uCol; }`;
  const FULL_VS = `#version 300 es
    out vec2 vUV;
    void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
  const DOWN_FS = `#version 300 es
    precision highp float; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uThresh; in vec2 vUV; out vec4 o;
    void main() {
      vec3 c = texture(uTex, vUV).rgb * 4.0;
      c += texture(uTex, vUV + uTexel).rgb + texture(uTex, vUV - uTexel).rgb + texture(uTex, vUV + vec2(uTexel.x, -uTexel.y)).rgb + texture(uTex, vUV - vec2(uTexel.x, -uTexel.y)).rgb;
      c /= 8.0;
      if (uThresh > 0.0) { float br = max(c.r, max(c.g, c.b)); c *= smoothstep(uThresh, uThresh + 0.6, br); }
      o = vec4(c, 1.0);
    }`;
  const UP_FS = `#version 300 es
    precision highp float; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uGain; in vec2 vUV; out vec4 o;
    void main() {
      vec2 h = uTexel;
      vec3 c = texture(uTex, vUV + vec2(-h.x * 2.0, 0.0)).rgb + texture(uTex, vUV + vec2(h.x * 2.0, 0.0)).rgb + texture(uTex, vUV + vec2(0.0, h.y * 2.0)).rgb + texture(uTex, vUV + vec2(0.0, -h.y * 2.0)).rgb;
      c += (texture(uTex, vUV + vec2(-h.x, h.y)).rgb + texture(uTex, vUV + vec2(h.x, h.y)).rgb + texture(uTex, vUV + vec2(h.x, -h.y)).rgb + texture(uTex, vUV + vec2(-h.x, -h.y)).rgb) * 2.0;
      o = vec4(c / 12.0 * uGain, 1.0);
    }`;
  const FINAL_FS = `#version 300 es
    precision highp float; uniform sampler2D uScene; uniform sampler2D uBloom; uniform float uTime; uniform float uBloomK; uniform float uFade; uniform float uAb;
    in vec2 vUV; out vec4 o;
    vec3 shoulder(vec3 x) { vec3 t = max(x - 0.75, 0.0); return min(x, vec3(0.75)) + 0.25 * (1.0 - exp(-t * 4.0)); }
    void main() {
      vec2 d = vUV - 0.5; float r2 = dot(d, d);
      vec2 off = d * r2 * uAb;                                   // colour fringing that grows toward the corners
      vec3 c = vec3(texture(uScene, vUV + off).r, texture(uScene, vUV).g, texture(uScene, vUV - off).b);
      c += texture(uBloom, vUV).rgb * uBloomK;
      c = shoulder(c);
      c *= 1.0 - 0.6 * smoothstep(0.16, 0.62, r2);              // vignette
      float n = fract(sin(dot(gl_FragCoord.xy + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      c += n * 0.03;                                            // film grain
      o = vec4(c * uFade, 1.0);
    }`;

  function compile(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  function makeTexture(source, { wrap = 'clamp', premultiply = true } = {}) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const w = wrap === 'mirror' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }
  function freeTexture(t) { if (t) gl.deleteTexture(t); }
  function makeTarget(w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, w, h, ok };
  }
  function freeTarget(t) { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } }

  function init(cv, atlasImage, opts = {}) {
    canvas = cv;
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserve });
    if (!gl) throw new Error('This game needs WebGL 2, which is not available on this graphics card or driver.');
    hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    batch = compile(BATCH_VS, BATCH_FS); bgProg = compile(BG_VS, BG_FS);
    downProg = compile(FULL_VS, DOWN_FS); upProg = compile(FULL_VS, UP_FS); finalProg = compile(FULL_VS, FINAL_FS);

    data = new Float32Array(MAXQ * 4 * VSZ);
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    const stride = VSZ * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 32);
    const idx = new Uint16Array(MAXQ * 6);
    for (let i = 0; i < MAXQ; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    atlasTex = makeTexture(atlasImage);
    for (const name in ATLAS.frames) {
      const [x, y, w, h, cx, cy, s] = ATLAS.frames[name];
      frames[name] = { u0: x / ATLAS.w, v0: y / ATLAS.h, u1: (x + w) / ATLAS.w, v1: (y + h) / ATLAS.h, w, h, cx, cy, s };
    }
    for (const name in ATLAS.ships) {
      const { frames: n, maxRoll } = ATLAS.ships[name];
      ships[name] = { n, maxRoll, list: Array.from({ length: n }, (_, i) => frames[`${name}_${i}`]) };
    }
    BEAM = frames.beam; GLOW = frames.glow;
    resize();
  }

  // The canvas keeps the playfield's 16:9 shape and its real pixel size; returns the playfield's place in the window.
  function resize() {
    const ww = window.innerWidth, wh = window.innerHeight, k = Math.min(ww / 2560, wh / 1440);
    const cw = Math.round(2560 * k), ch = Math.round(1440 * k), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(320, Math.min(3840, Math.round(cw * dpr))), ph = Math.round(pw * 1440 / 2560);
    canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
    canvas.style.left = Math.round((ww - cw) / 2) + 'px'; canvas.style.top = Math.round((wh - ch) / 2) + 'px';
    if (canvas.width !== pw || canvas.height !== ph || !scene) {
      canvas.width = pw; canvas.height = ph;
      freeTarget(scene); chain.forEach(freeTarget);
      scene = makeTarget(pw, ph);
      if (!scene.ok && hdr) { hdr = false; freeTarget(scene); scene = makeTarget(pw, ph); }   // no float targets after all
      chain = [];
      for (let i = 0, w = pw >> 1, h = ph >> 1; i < 6 && w > 8 && h > 8; i++, w >>= 1, h >>= 1) chain.push(makeTarget(w, h));
    }
    return { x: (ww - cw) / 2, y: (wh - ch) / 2, scale: k };
  }

  function begin(shakeX = 0, shakeY = 0) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
    gl.viewport(0, 0, scene.w, scene.h);
    gl.clearColor(0.012, 0.016, 0.035, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(batch.p); gl.uniform2f(batch.u.uShake, shakeX, shakeY); gl.uniform1i(batch.u.uTex, 0);
    nq = 0;
  }
  // A full texture (not from the atlas) placed in the playfield: the nebula and the planet.
  function backdrop(tex, x, y, w, h, u0, v0, us, vs, r = 1, g = 1, b = 1, a = 1) {
    flush();
    gl.useProgram(bgProg.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(bgProg.u.uTex, 0);
    gl.uniform4f(bgProg.u.uRect, x, y, w, h); gl.uniform4f(bgProg.u.uUV, u0, v0, us, vs); gl.uniform4f(bgProg.u.uCol, r * a, g * a, b * a, a);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.useProgram(batch.p);
  }
  function flush() {
    if (!nq) return;
    gl.useProgram(batch.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, nq * 4 * VSZ);
    gl.drawElements(gl.TRIANGLES, nq * 6, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    nq = 0;
  }
  function vert(o, x, y, u, v, r, g, b, a, add, flash) {
    data[o] = x; data[o + 1] = y; data[o + 2] = u; data[o + 3] = v; data[o + 4] = r; data[o + 5] = g; data[o + 6] = b; data[o + 7] = a; data[o + 8] = add; data[o + 9] = flash;
  }
  // A sprite at its natural size times (sx, sy), turned by rot about its anchor.
  function spr(f, x, y, sx = 1, sy = sx, rot = 0, r = 1, g = 1, b = 1, a = 1, add = 0, flash = 0) {
    if (nq >= MAXQ) flush();
    const kx = f.s * sx, ky = f.s * sy, x0 = -f.cx * kx, y0 = -f.cy * ky, x1 = x0 + f.w * kx, y1 = y0 + f.h * ky;
    const c = Math.cos(rot), n = Math.sin(rot), o = nq++ * 4 * VSZ;
    vert(o, x + x0 * c - y0 * n, y + x0 * n + y0 * c, f.u0, f.v0, r, g, b, a, add, flash);
    vert(o + VSZ, x + x1 * c - y0 * n, y + x1 * n + y0 * c, f.u1, f.v0, r, g, b, a, add, flash);
    vert(o + VSZ * 2, x + x1 * c - y1 * n, y + x1 * n + y1 * c, f.u1, f.v1, r, g, b, a, add, flash);
    vert(o + VSZ * 3, x + x0 * c - y1 * n, y + x0 * n + y1 * c, f.u0, f.v1, r, g, b, a, add, flash);
  }
  // A sprite stretched to w x h (playfield px) about its centre.
  function sized(f, x, y, w, h = w, rot = 0, r = 1, g = 1, b = 1, a = 1, add = 1) {
    if (nq >= MAXQ) flush();
    const hw = w / 2, hh = h / 2, c = Math.cos(rot), n = Math.sin(rot), o = nq++ * 4 * VSZ;
    vert(o, x - hw * c + hh * n, y - hw * n - hh * c, f.u0, f.v0, r, g, b, a, add, 0);
    vert(o + VSZ, x + hw * c + hh * n, y + hw * n - hh * c, f.u1, f.v0, r, g, b, a, add, 0);
    vert(o + VSZ * 2, x + hw * c - hh * n, y + hw * n + hh * c, f.u1, f.v1, r, g, b, a, add, 0);
    vert(o + VSZ * 3, x - hw * c - hh * n, y - hw * n + hh * c, f.u0, f.v1, r, g, b, a, add, 0);
  }
  // Any four corners (clockwise from top-left), for the tractor cone.
  function quad(f, xa, ya, xb, yb, xc, yc, xd, yd, r, g, b, a, add = 1) {
    if (nq >= MAXQ) flush();
    const o = nq++ * 4 * VSZ;
    vert(o, xa, ya, f.u0, f.v0, r, g, b, a, add, 0); vert(o + VSZ, xb, yb, f.u1, f.v0, r, g, b, a, add, 0);
    vert(o + VSZ * 2, xc, yc, f.u1, f.v1, r, g, b, a, add, 0); vert(o + VSZ * 3, xd, yd, f.u0, f.v1, r, g, b, a, add, 0);
  }
  // A glowing line segment: width is the full skirt, the hot core is about a sixth of it.
  function line(x0, y0, x1, y1, width, r, g, b, a = 1) {
    if (nq >= MAXQ) flush();
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l * width / 2, ny = dx / l * width / 2;
    const um = (BEAM.u0 + BEAM.u1) / 2, o = nq++ * 4 * VSZ;
    vert(o, x0 + nx, y0 + ny, um, BEAM.v0, r, g, b, a, 1, 0); vert(o + VSZ, x1 + nx, y1 + ny, um, BEAM.v0, r, g, b, a, 1, 0);
    vert(o + VSZ * 2, x1 - nx, y1 - ny, um, BEAM.v1, r, g, b, a, 1, 0); vert(o + VSZ * 3, x0 - nx, y0 - ny, um, BEAM.v1, r, g, b, a, 1, 0);
  }
  const glow = (x, y, size, r, g, b, a = 1) => sized(GLOW, x, y, size, size, 0, r, g, b, a, 1);

  function pass(prog, target, src, texelW, texelH) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : canvas.width, target ? target.h : canvas.height);
    gl.useProgram(prog.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(prog.u.uTex, 0);
    if (prog.u.uTexel) gl.uniform2f(prog.u.uTexel, texelW, texelH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function end(time, { bloom = 1, fade = 1 } = {}) {
    flush();
    gl.disable(gl.BLEND);
    // bloom: bright parts of the frame, halved down a chain and added back up it
    gl.useProgram(downProg.p); gl.uniform1f(downProg.u.uThresh, hdr ? 0.72 : 0.55);
    pass(downProg, chain[0], scene.tex, 1 / scene.w, 1 / scene.h);
    gl.uniform1f(downProg.u.uThresh, 0);
    for (let i = 1; i < chain.length; i++) pass(downProg, chain[i], chain[i - 1].tex, 1 / chain[i - 1].w, 1 / chain[i - 1].h);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(upProg.p); gl.uniform1f(upProg.u.uGain, 1.0);
    for (let i = chain.length - 1; i > 0; i--) pass(upProg, chain[i - 1], chain[i].tex, 1 / chain[i].w, 1 / chain[i].h);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(finalProg.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, chain[0].tex);
    gl.uniform1i(finalProg.u.uScene, 0); gl.uniform1i(finalProg.u.uBloom, 1);
    gl.uniform1f(finalProg.u.uTime, time % 100); gl.uniform1f(finalProg.u.uBloomK, (hdr ? 0.34 : 0.5) * bloom); gl.uniform1f(finalProg.u.uFade, fade); gl.uniform1f(finalProg.u.uAb, 0.012);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }

  return { init, resize, begin, end, flush, backdrop, spr, sized, quad, line, glow, makeTexture, freeTexture, frames, ships, get hdr() { return hdr; }, get quads() { return nq; } };
})();
