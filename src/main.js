/**
 * Main WebGL2 renderer, camera orbit controller, and 4-phase choreography loop
 * for "Lotus of Love" (22,186 multilingual phrases in 117 languages).
 */
(function (global) {
  "use strict";
  const Lotus = (global.Lotus = global.Lotus || {});

  // --- Minimal 3D Math Helpers ---
  function perspectiveMatrix(fovyRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovyRad * 0.5);
    const nf = 1.0 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }

  function lookAtMatrix(eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }

  function multiplyMat4(a, b) {
    const out = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
      const b0 = b[col * 4];
      const b1 = b[col * 4 + 1];
      const b2 = b[col * 4 + 2];
      const b3 = b[col * 4 + 3];
      out[col * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
      out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
      out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error("Shader compile error: " + log);
    }
    return shader;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error("Program link error: " + log);
    }
    return prog;
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function formatTimer(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const mm = String(Math.floor(s / 60)).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  }

  function init() {
    const canvas = document.getElementById("lotus-canvas");
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });

    if (!gl) {
      document.getElementById("fallback-msg").hidden = false;
      return;
    }

    // Lock global namespace against runtime tampering once initialized
    const languages = Lotus.LANGUAGES;
    const atlas = Lotus.createTextAtlas(languages);
    const data = Lotus.generateLotusData(atlas);
    const wordVS = Lotus.WORD_VERTEX_SHADER;
    const wordFS = Lotus.WORD_FRAGMENT_SHADER;
    const starVS = Lotus.STAR_VERTEX_SHADER;
    const starFS = Lotus.STAR_FRAGMENT_SHADER;
    Object.freeze(Lotus);
    try {
      Object.defineProperty(global, "Lotus", {
        value: Lotus,
        writable: false,
        configurable: false,
      });
    } catch (_) {
      // Ignore if already non-configurable
    }

    // Upload atlas texture
    const atlasTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const anisoExt =
      gl.getExtension("EXT_texture_filter_anisotropic") ||
      gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic");
    if (anisoExt) {
      const maxAniso = Math.min(8, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT));
      gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
    }

    // --- Word Instanced VAO ---
    const wordProg = createProgram(gl, wordVS, wordFS);
    const wordVao = gl.createVertexArray();
    gl.bindVertexArray(wordVao);

    const quadVerts = new Float32Array([
      -0.5, -0.5,
       0.5, -0.5,
      -0.5,  0.5,
       0.5,  0.5,
    ]);
    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    function attachInstancedBuffer(loc, typedArray, size) {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, typedArray, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(loc, 1);
    }

    attachInstancedBuffer(1, data.targetPos, 3);
    attachInstancedBuffer(2, data.budPos, 3);
    attachInstancedBuffer(3, data.targetRight, 3);
    attachInstancedBuffer(4, data.targetUp, 3);
    attachInstancedBuffer(5, data.uvRect, 4);
    attachInstancedBuffer(6, data.color, 3);
    attachInstancedBuffer(7, data.meta, 4);

    // --- Starfield VAO ---
    const starProg = createProgram(gl, starVS, starFS);
    const starVao = gl.createVertexArray();
    gl.bindVertexArray(starVao);

    const starPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, starPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data.starPositions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const starMetaBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, starMetaBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data.starMeta, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);

    // Uniform locations
    const wordUniforms = {
      uViewProj: gl.getUniformLocation(wordProg, "uViewProj"),
      uCameraPos: gl.getUniformLocation(wordProg, "uCameraPos"),
      uTime: gl.getUniformLocation(wordProg, "uTime"),
      uBudProgress: gl.getUniformLocation(wordProg, "uBudProgress"),
      uStemProgress: gl.getUniformLocation(wordProg, "uStemProgress"),
      uBloomProgress: gl.getUniformLocation(wordProg, "uBloomProgress"),
      uAtlas: gl.getUniformLocation(wordProg, "uAtlas"),
    };

    const starUniforms = {
      uViewProj: gl.getUniformLocation(starProg, "uViewProj"),
      uTime: gl.getUniformLocation(starProg, "uTime"),
      uDpr: gl.getUniformLocation(starProg, "uDpr"),
    };

    // --- Camera & Interactive Orbit State ---
    const cam = {
      yaw: 0.32,
      pitch: 0.46,
      distance: 8.6,
      targetYaw: 0.32,
      targetPitch: 0.46,
      targetDistance: 8.6,
      lookY: -0.28,
      dragging: false,
      lastX: 0,
      lastY: 0,
      autoSpin: true,
    };

    function resize() {
      const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
      const rect = canvas.getBoundingClientRect();
      const w = clamp(Math.floor(rect.width * dpr), 1, 4096);
      const h = clamp(Math.floor(rect.height * dpr), 1, 4096);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return dpr;
    }

    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      paused = true;
    });

    canvas.addEventListener("pointerdown", (e) => {
      cam.dragging = true;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!cam.dragging) return;
      const dx = e.clientX - cam.lastX;
      const dy = e.clientY - cam.lastY;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
      cam.targetYaw -= dx * 0.0065;
      cam.targetPitch = clamp(cam.targetPitch + dy * 0.0055, -0.35, 1.32);
    });

    canvas.addEventListener("pointerup", (e) => {
      cam.dragging = false;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    });

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        cam.targetDistance = clamp(cam.targetDistance + e.deltaY * 0.0045, 3.1, 13.5);
      },
      { passive: false }
    );

    // --- Choreography & HUD Elements ---
    const elSentences = document.getElementById("sentence-count");
    const elLanguages = document.getElementById("language-count");
    const elTimer = document.getElementById("phase-timer");
    const elSpotlightText = document.getElementById("spotlight-phrase");
    const elSpotlightLang = document.getElementById("spotlight-lang");
    const phaseButtons = Array.from(document.querySelectorAll(".phase-pill"));
    const btnReplay = document.getElementById("btn-replay");
    const btnPause = document.getElementById("btn-pause");
    const btnSpin = document.getElementById("btn-spin");

    const TOTAL_SENTENCES = data.count;
    const TOTAL_LANGUAGES = languages.length;
    document.getElementById("sentence-total").textContent = TOTAL_SENTENCES.toLocaleString();
    document.getElementById("language-total").textContent = TOTAL_LANGUAGES;

    // Phase timeline (seconds): bud (0-2.4) -> stem (2.4-4.8) -> bloom (4.8+)
    const PHASE_TIMES = {
      bud: 1.5,
      stem: 3.8,
      bloom: 10.4,
    };

    let timelineTime = 0;
    let paused = false;
    let lastTimestamp = performance.now();
    let spotlightIdx = 0;
    let lastSpotlightSwitch = 0;

    phaseButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const phase = btn.dataset.phase;
        if (phase && Object.prototype.hasOwnProperty.call(PHASE_TIMES, phase)) {
          timelineTime = PHASE_TIMES[phase];
        }
      });
    });

    btnReplay.addEventListener("click", () => {
      timelineTime = 0;
      paused = false;
      btnPause.textContent = "Pause";
    });

    btnPause.addEventListener("click", () => {
      paused = !paused;
      btnPause.textContent = paused ? "Play" : "Pause";
    });

    btnSpin.addEventListener("click", () => {
      cam.autoSpin = !cam.autoSpin;
      btnSpin.classList.toggle("active", cam.autoSpin);
    });

    function updateHud(t, budProg, stemProg, bloomProg) {
      // Smoothly animate sentence and language counters across the bloom arc
      const progress = clamp(budProg * 0.22 + stemProg * 0.16 + bloomProg * 0.62, 0, 1);
      const shownSentences = Math.round(progress * TOTAL_SENTENCES);
      const shownLangs = Math.min(
        TOTAL_LANGUAGES,
        Math.max(1, Math.round(Math.pow(progress, 0.45) * TOTAL_LANGUAGES))
      );

      elSentences.textContent = shownSentences.toLocaleString();
      elLanguages.textContent = shownLangs;
      elTimer.textContent = formatTimer(t);

      let activePhase = "bud";
      if (t >= 4.8) activePhase = "bloom";
      else if (t >= 2.4) activePhase = "stem";

      phaseButtons.forEach((btn) => {
        const isActive = btn.dataset.phase === activePhase;
        btn.classList.toggle("active", isActive);
      });

      // Cycle featured multilingual spotlight every 2.8s
      if (t - lastSpotlightSwitch > 2.8 || lastSpotlightSwitch === 0) {
        lastSpotlightSwitch = t;
        spotlightIdx = (spotlightIdx + 17) % languages.length;
        const item = languages[spotlightIdx];
        elSpotlightText.textContent = item.text;
        elSpotlightLang.textContent = `${item.lang} · ${item.script}`;
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
      lastTimestamp = now;

      if (!paused) {
        timelineTime += dt;
      }

      if (cam.autoSpin && !cam.dragging && !paused) {
        cam.targetYaw += dt * 0.16;
      }

      // Smooth damped camera motion
      cam.yaw += (cam.targetYaw - cam.yaw) * 0.08;
      cam.pitch += (cam.targetPitch - cam.pitch) * 0.08;
      cam.distance += (cam.targetDistance - cam.distance) * 0.09;

      // Subtle camera elevation drift during bloom
      const budProg = clamp(timelineTime / 2.4, 0, 1);
      const stemProg = clamp((timelineTime - 2.2) / 2.6, 0, 1);
      const bloomProg = clamp((timelineTime - 4.6) / 5.4, 0, 1);

      updateHud(timelineTime, budProg, stemProg, bloomProg);

      const dpr = resize();
      gl.viewport(0, 0, canvas.width, canvas.height);

      gl.clearColor(0.008, 0.008, 0.02, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const aspect = canvas.width / canvas.height;
      const proj = perspectiveMatrix((42 * Math.PI) / 180, aspect, 0.1, 60.0);

      const eyeX = Math.cos(cam.pitch) * Math.sin(cam.yaw) * cam.distance;
      const eyeY = cam.lookY + Math.sin(cam.pitch) * cam.distance;
      const eyeZ = Math.cos(cam.pitch) * Math.cos(cam.yaw) * cam.distance;
      const eye = [eyeX, eyeY, eyeZ];
      const view = lookAtMatrix(eye, [0, cam.lookY, 0], [0, 1, 0]);
      const viewProj = multiplyMat4(proj, view);

      const elapsedSec = now * 0.001;

      // 1. Draw drifting starfield behind lotus
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

      gl.useProgram(starProg);
      gl.uniformMatrix4fv(starUniforms.uViewProj, false, viewProj);
      gl.uniform1f(starUniforms.uTime, elapsedSec);
      gl.uniform1f(starUniforms.uDpr, dpr);
      gl.bindVertexArray(starVao);
      gl.drawArrays(gl.POINTS, 0, data.starCount);

      // 2. Draw 22,186 multilingual lotus phrases
      // Depth test with alpha-discard in fragment shader preserves true 3D petal occlusion
      // while letting inner petals & golden stamens glow through lacy word gaps.
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(wordProg);
      gl.uniformMatrix4fv(wordUniforms.uViewProj, false, viewProj);
      gl.uniform3fv(wordUniforms.uCameraPos, eye);
      gl.uniform1f(wordUniforms.uTime, elapsedSec);
      gl.uniform1f(wordUniforms.uBudProgress, budProg);
      gl.uniform1f(wordUniforms.uStemProgress, stemProg);
      gl.uniform1f(wordUniforms.uBloomProgress, bloomProg);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(wordUniforms.uAtlas, 0);

      gl.bindVertexArray(wordVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.count);
      gl.bindVertexArray(null);

      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  }

  window.addEventListener("DOMContentLoaded", init);
})(window);
