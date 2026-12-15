/**
 * Main WebGL2 renderer, HDR multi-pass FBO bloom + Depth of Field + ACES pipeline,
 * interactive water ripples/petal bursts, and crane camera.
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

  function createRenderTarget(gl, width, height, withDepth, useFloat) {
    const internalFmt = useFloat ? gl.RGBA16F : gl.RGBA8;
    const typeFmt = useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, width, height, 0, gl.RGBA, typeFmt, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    let depthTex = null;
    if (withDepth) {
      depthTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, depthTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.DEPTH_COMPONENT24,
        width,
        height,
        0,
        gl.DEPTH_COMPONENT,
        gl.UNSIGNED_INT,
        null
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    }

    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    if (!complete && useFloat) {
      deleteRenderTarget(gl, { fbo, tex, depthTex });
      return createRenderTarget(gl, width, height, withDepth, false);
    }

    return { fbo, tex, depthTex, width, height };
  }

  function deleteRenderTarget(gl, rt) {
    if (!rt) return;
    if (rt.fbo) gl.deleteFramebuffer(rt.fbo);
    if (rt.tex) gl.deleteTexture(rt.tex);
    if (rt.depthTex) gl.deleteTexture(rt.depthTex);
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function easeInOutCubic(x) {
    const t = clamp(x, 0, 1);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) * 0.5;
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
      alpha: false,
      antialias: true,
      powerPreference: "high-performance",
    });

    if (!gl) {
      document.getElementById("fallback-msg").hidden = false;
      return;
    }

    const hasFloatRT = Boolean(gl.getExtension("EXT_color_buffer_float"));

    // Lock global namespace against runtime tampering once initialized
    const languages = Lotus.LANGUAGES;
    const atlas = Lotus.createTextAtlas(languages);
    const data = Lotus.generateLotusData(atlas);
    const wordVS = Lotus.WORD_VERTEX_SHADER;
    const wordFS = Lotus.WORD_FRAGMENT_SHADER;
    const silkVS = Lotus.SILK_VERTEX_SHADER;
    const silkFS = Lotus.SILK_FRAGMENT_SHADER;
    const pondVS = Lotus.POND_VERTEX_SHADER;
    const pondFS = Lotus.POND_FRAGMENT_SHADER;
    const starVS = Lotus.STAR_VERTEX_SHADER;
    const starFS = Lotus.STAR_FRAGMENT_SHADER;
    const postQuadVS = Lotus.POST_QUAD_VERTEX_SHADER;
    const bloomExtractFS = Lotus.BLOOM_EXTRACT_FRAGMENT_SHADER;
    const bloomBlurFS = Lotus.BLOOM_BLUR_FRAGMENT_SHADER;
    const compositeFS = Lotus.COMPOSITE_FRAGMENT_SHADER;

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

    // Upload multilingual texture atlas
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

    function attachBuffer(loc, typedArray, size, instanced) {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, typedArray, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      if (instanced) gl.vertexAttribDivisor(loc, 1);
    }

    // --- 1. Word Instanced VAO ---
    const wordProg = createProgram(gl, wordVS, wordFS);
    const wordVao = gl.createVertexArray();
    gl.bindVertexArray(wordVao);
    attachBuffer(0, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), 2, false);
    attachBuffer(1, data.targetPos, 3, true);
    attachBuffer(2, data.budPos, 3, true);
    attachBuffer(3, data.targetRight, 3, true);
    attachBuffer(4, data.targetUp, 3, true);
    attachBuffer(5, data.uvRect, 4, true);
    attachBuffer(6, data.color, 3, true);
    attachBuffer(7, data.meta, 4, true);

    // --- 2. Gossamer Silk Petal & Lily Pad VAO ---
    const silkProg = createProgram(gl, silkVS, silkFS);
    const silkVao = gl.createVertexArray();
    gl.bindVertexArray(silkVao);
    attachBuffer(0, data.silkTargetPos, 3, false);
    attachBuffer(1, data.silkBudPos, 3, false);
    attachBuffer(2, data.silkNormal, 3, false);
    attachBuffer(3, data.silkColor, 3, false);
    attachBuffer(4, data.silkMeta, 4, false);
    const silkIndexBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, silkIndexBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.silkIndices, gl.STATIC_DRAW);

    // --- 3. Procedural Caustic Pond Water Plane VAO ---
    const pondProg = createProgram(gl, pondVS, pondFS);
    const pondVao = gl.createVertexArray();
    gl.bindVertexArray(pondVao);
    attachBuffer(0, new Float32Array([-9.5, -9.5, 9.5, -9.5, -9.5, 9.5, 9.5, 9.5]), 2, false);

    // --- 4. Starfield, Pollen Bokeh & Lily Dewdrops VAO ---
    const starProg = createProgram(gl, starVS, starFS);
    const starVao = gl.createVertexArray();
    gl.bindVertexArray(starVao);
    attachBuffer(0, data.starPositions, 3, false);
    attachBuffer(1, data.starMeta, 4, false);

    // --- 5. Post-Processing Fullscreen Quad VAO ---
    const extractProg = createProgram(gl, postQuadVS, bloomExtractFS);
    const blurProg = createProgram(gl, postQuadVS, bloomBlurFS);
    const compositeProg = createProgram(gl, postQuadVS, compositeFS);
    const postVao = gl.createVertexArray();
    gl.bindVertexArray(postVao);
    attachBuffer(0, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2, false);
    gl.bindVertexArray(null);

    // Uniform lookups
    const wordUniforms = {
      uViewProj: gl.getUniformLocation(wordProg, "uViewProj"),
      uCameraPos: gl.getUniformLocation(wordProg, "uCameraPos"),
      uTime: gl.getUniformLocation(wordProg, "uTime"),
      uBudProgress: gl.getUniformLocation(wordProg, "uBudProgress"),
      uStemProgress: gl.getUniformLocation(wordProg, "uStemProgress"),
      uBloomProgress: gl.getUniformLocation(wordProg, "uBloomProgress"),
      uPulseElapsed: gl.getUniformLocation(wordProg, "uPulseElapsed"),
      uAtlas: gl.getUniformLocation(wordProg, "uAtlas"),
    };

    const silkUniforms = {
      uViewProj: gl.getUniformLocation(silkProg, "uViewProj"),
      uCameraPos: gl.getUniformLocation(silkProg, "uCameraPos"),
      uTime: gl.getUniformLocation(silkProg, "uTime"),
      uBudProgress: gl.getUniformLocation(silkProg, "uBudProgress"),
      uStemProgress: gl.getUniformLocation(silkProg, "uStemProgress"),
      uBloomProgress: gl.getUniformLocation(silkProg, "uBloomProgress"),
      uReflectionMode: gl.getUniformLocation(silkProg, "uReflectionMode"),
    };

    const pondUniforms = {
      uViewProj: gl.getUniformLocation(pondProg, "uViewProj"),
      uTime: gl.getUniformLocation(pondProg, "uTime"),
      uStemProgress: gl.getUniformLocation(pondProg, "uStemProgress"),
      uRipple: gl.getUniformLocation(pondProg, "uRipple"),
    };

    const starUniforms = {
      uViewProj: gl.getUniformLocation(starProg, "uViewProj"),
      uTime: gl.getUniformLocation(starProg, "uTime"),
      uDpr: gl.getUniformLocation(starProg, "uDpr"),
      uBloomProgress: gl.getUniformLocation(starProg, "uBloomProgress"),
      uStemProgress: gl.getUniformLocation(starProg, "uStemProgress"),
    };

    const extractUniforms = { uScene: gl.getUniformLocation(extractProg, "uScene") };
    const blurUniforms = {
      uTex: gl.getUniformLocation(blurProg, "uTex"),
      uDirection: gl.getUniformLocation(blurProg, "uDirection"),
    };
    const compositeUniforms = {
      uScene: gl.getUniformLocation(compositeProg, "uScene"),
      uBloom: gl.getUniformLocation(compositeProg, "uBloom"),
      uDepth: gl.getUniformLocation(compositeProg, "uDepth"),
      uBloomStrength: gl.getUniformLocation(compositeProg, "uBloomStrength"),
      uHeartGlow: gl.getUniformLocation(compositeProg, "uHeartGlow"),
      uFocusDepth: gl.getUniformLocation(compositeProg, "uFocusDepth"),
      uNear: gl.getUniformLocation(compositeProg, "uNear"),
      uFar: gl.getUniformLocation(compositeProg, "uFar"),
      uTime: gl.getUniformLocation(compositeProg, "uTime"),
      uParallax: gl.getUniformLocation(compositeProg, "uParallax"),
    };

    // --- FBO Render Targets ---
    let sceneRT = null;
    let bloomRTA = null;
    let bloomRTB = null;

    function ensureRenderTargets(w, h) {
      if (sceneRT && sceneRT.width === w && sceneRT.height === h) return;
      deleteRenderTarget(gl, sceneRT);
      deleteRenderTarget(gl, bloomRTA);
      deleteRenderTarget(gl, bloomRTB);
      const hw = Math.max(1, w >> 1);
      const hh = Math.max(1, h >> 1);
      sceneRT = createRenderTarget(gl, w, h, true, hasFloatRT);
      bloomRTA = createRenderTarget(gl, hw, hh, false, hasFloatRT);
      bloomRTB = createRenderTarget(gl, hw, hh, false, hasFloatRT);
    }

    // --- Camera, Crane Shot, Parallax & Interactive Pulse State ---
    const FOV_RAD = (42 * Math.PI) / 180;
    const NEAR_PLANE = 0.1;
    const FAR_PLANE = 60.0;

    const cam = {
      yaw: 0.32,
      pitch: 0.46,
      distance: 8.6,
      targetYaw: 0.32,
      targetPitch: 0.46,
      targetDistance: 8.6,
      lookY: -0.28,
      dragging: false,
      userMoved: false,
      userZoomed: false,
      downX: 0,
      downY: 0,
      lastX: 0,
      lastY: 0,
      autoSpin: true,
      parallaxX: 0,
      parallaxY: 0,
      targetParallaxX: 0,
      targetParallaxY: 0,
    };

    let currentEye = [0, 2, 8];
    let currentLookY = -0.28;
    let lastPulseTime = -10;
    const lastRipple = { x: 0, z: 0, time: -10, strength: 0 };

    function resize() {
      const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
      const rect = canvas.getBoundingClientRect();
      const w = clamp(Math.floor(rect.width * dpr), 1, 4096);
      const h = clamp(Math.floor(rect.height * dpr), 1, 4096);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ensureRenderTargets(w, h);
      return dpr;
    }

    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      paused = true;
    });

    canvas.addEventListener("pointerdown", (e) => {
      cam.dragging = true;
      cam.downX = e.clientX;
      cam.downY = e.clientY;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        cam.targetParallaxX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        cam.targetParallaxY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      }
      if (!cam.dragging) return;
      const dx = e.clientX - cam.lastX;
      const dy = e.clientY - cam.lastY;
      if (Math.hypot(e.clientX - cam.downX, e.clientY - cam.downY) > 6) {
        cam.userMoved = true;
      }
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
      cam.targetYaw -= dx * 0.0065;
      cam.targetPitch = clamp(cam.targetPitch + dy * 0.0055, -0.35, 1.32);
    });

    canvas.addEventListener("pointerup", (e) => {
      const moved = Math.hypot(e.clientX - cam.downX, e.clientY - cam.downY);
      cam.dragging = false;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }

      // Short tap/click triggers bioluminescent petal wave and pond ripple
      if (moved < 6) {
        const nowSec = performance.now() * 0.001;
        lastPulseTime = nowSec;

        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = 1 - ((e.clientY - rect.top) / rect.height) * 2;
          const aspect = rect.width / rect.height;
          const tanHalf = Math.tan(FOV_RAD * 0.5);

          // Compute ray in world space
          let fx = -currentEye[0];
          let fy = currentLookY - currentEye[1];
          let fz = -currentEye[2];
          let fl = Math.hypot(fx, fy, fz) || 1;
          fx /= fl; fy /= fl; fz /= fl;

          // right = normalize(forward x (0,1,0))
          let rx = -fz;
          let ry = 0;
          let rz = fx;
          let rl = Math.hypot(rx, rz) || 1;
          rx /= rl; rz /= rl;

          // up = right x forward
          const ux = ry * fz - rz * fy;
          const uy = rz * fx - rx * fz;
          const uz = rx * fy - ry * fx;

          const dirX = fx + rx * ndcX * tanHalf * aspect + ux * ndcY * tanHalf;
          const dirY = fy + ry * ndcX * tanHalf * aspect + uy * ndcY * tanHalf;
          const dirZ = fz + rz * ndcX * tanHalf * aspect + uz * ndcY * tanHalf;

          if (dirY < -0.02) {
            const tHit = (-3.57 - currentEye[1]) / dirY;
            lastRipple.x = clamp(currentEye[0] + dirX * tHit, -5.2, 5.2);
            lastRipple.z = clamp(currentEye[2] + dirZ * tHit, -5.2, 5.2);
          } else {
            lastRipple.x = 0.0;
            lastRipple.z = 0.0;
          }
          lastRipple.time = nowSec;
          lastRipple.strength = 1.0;
        }
      }
    });

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        cam.userZoomed = true;
        cam.targetDistance = clamp(cam.targetDistance + e.deltaY * 0.0045, 3.1, 14.5);
      },
      { passive: false }
    );

    // --- Choreography & HUD Elements ---
    const elWindow = document.getElementById("showcase-window");
    const elSentences = document.getElementById("sentence-count");
    const elLanguages = document.getElementById("language-count");
    const elTimer = document.getElementById("phase-timer");
    const elProgress = document.getElementById("progress-fill");
    const elSpotlightText = document.getElementById("spotlight-phrase");
    const elSpotlightLang = document.getElementById("spotlight-lang");
    const phaseButtons = Array.from(document.querySelectorAll(".phase-pill"));
    const btnReplay = document.getElementById("btn-replay");
    const btnPause = document.getElementById("btn-pause");
    const btnSpin = document.getElementById("btn-spin");
    const btnClean = document.getElementById("btn-clean");
    const btnRestoreUi = document.getElementById("btn-restore-ui");

    const TOTAL_SENTENCES = data.count;
    const TOTAL_LANGUAGES = languages.length;
    document.getElementById("sentence-total").textContent = TOTAL_SENTENCES.toLocaleString();
    document.getElementById("language-total").textContent = TOTAL_LANGUAGES;

    const PHASE_TIMES = { bud: 1.5, stem: 3.8, bloom: 10.4 };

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
      cam.userMoved = false;
      cam.userZoomed = false;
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

    function setCleanMode(enabled) {
      elWindow.classList.toggle("clean-mode", enabled);
      btnClean.classList.toggle("active", enabled);
      btnRestoreUi.hidden = !enabled;
    }

    btnClean.addEventListener("click", () => {
      setCleanMode(!elWindow.classList.contains("clean-mode"));
    });

    btnRestoreUi.addEventListener("click", () => {
      setCleanMode(false);
    });

    function updateHud(t, budProg, stemProg, bloomProg) {
      const progress = clamp(budProg * 0.22 + stemProg * 0.16 + bloomProg * 0.62, 0, 1);
      const shownSentences = Math.round(progress * TOTAL_SENTENCES);
      const shownLangs = Math.min(
        TOTAL_LANGUAGES,
        Math.max(1, Math.round(Math.pow(progress, 0.45) * TOTAL_LANGUAGES))
      );

      elSentences.textContent = shownSentences.toLocaleString();
      elLanguages.textContent = shownLangs;
      elTimer.textContent = formatTimer(t);
      if (elProgress) {
        elProgress.style.width = `${(progress * 100).toFixed(1)}%`;
      }

      let activePhase = "bud";
      if (t >= 4.8) activePhase = "bloom";
      else if (t >= 2.4) activePhase = "stem";

      phaseButtons.forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.phase === activePhase);
      });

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

      const dpr = resize();
      const aspect = canvas.width / canvas.height;

      if (!cam.userZoomed) {
        cam.targetDistance = aspect < 0.78 ? 11.4 : 8.6;
      }

      cam.yaw += (cam.targetYaw - cam.yaw) * 0.08;
      cam.pitch += (cam.targetPitch - cam.pitch) * 0.08;
      cam.distance += (cam.targetDistance - cam.distance) * 0.09;
      cam.parallaxX += (cam.targetParallaxX - cam.parallaxX) * 0.06;
      cam.parallaxY += (cam.targetParallaxY - cam.parallaxY) * 0.06;

      const budProg = clamp(timelineTime / 2.4, 0, 1);
      const stemProg = clamp((timelineTime - 2.2) / 2.6, 0, 1);
      const bloomProg = clamp((timelineTime - 4.6) / 5.4, 0, 1);

      updateHud(timelineTime, budProg, stemProg, bloomProg);

      const craneEase = easeInOutCubic(clamp((timelineTime - 1.4) / 8.2, 0, 1));
      const craneWeight = cam.userMoved ? 0 : 1 - craneEase;
      const effDist = cam.distance - 2.1 * craneWeight;
      const effPitch = clamp(cam.pitch - 0.16 * craneWeight - cam.parallaxY * 0.035, -0.35, 1.32);
      const effYaw = cam.yaw + cam.parallaxX * 0.04;
      const effLookY = cam.lookY + 0.45 * craneWeight;

      const proj = perspectiveMatrix(FOV_RAD, aspect, NEAR_PLANE, FAR_PLANE);
      const eyeX = Math.cos(effPitch) * Math.sin(effYaw) * effDist;
      const eyeY = effLookY + Math.sin(effPitch) * effDist;
      const eyeZ = Math.cos(effPitch) * Math.cos(effYaw) * effDist;
      const eye = [eyeX, eyeY, eyeZ];
      currentEye = eye;
      currentLookY = effLookY;

      const view = lookAtMatrix(eye, [0, effLookY, 0], [0, 1, 0]);
      const viewProj = multiplyMat4(proj, view);

      const elapsedSec = now * 0.001;
      const pulseElapsed = lastPulseTime >= 0 ? elapsedSec - lastPulseTime : -1.0;
      const rippleElapsed = lastRipple.time >= 0 ? elapsedSec - lastRipple.time : -1.0;

      // === 1. Render 3D Scene into HDR Offscreen Scene FBO ===
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneRT.fbo);
      gl.viewport(0, 0, sceneRT.width, sceneRT.height);
      gl.clearColor(0.007, 0.007, 0.018, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // A) Starfield + rising pollen bokeh + lily-pad dewdrops
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

      gl.useProgram(starProg);
      gl.uniformMatrix4fv(starUniforms.uViewProj, false, viewProj);
      gl.uniform1f(starUniforms.uTime, elapsedSec);
      gl.uniform1f(starUniforms.uDpr, dpr);
      gl.uniform1f(starUniforms.uBloomProgress, bloomProg);
      gl.uniform1f(starUniforms.uStemProgress, stemProg);
      gl.bindVertexArray(starVao);
      gl.drawArrays(gl.POINTS, 0, data.starCount);

      // B) Living Nocturnal Pond Water Caustics & Click Ripples
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(pondProg);
      gl.uniformMatrix4fv(pondUniforms.uViewProj, false, viewProj);
      gl.uniform1f(pondUniforms.uTime, elapsedSec);
      gl.uniform1f(pondUniforms.uStemProgress, stemProg);
      gl.uniform4f(
        pondUniforms.uRipple,
        lastRipple.x,
        lastRipple.z,
        rippleElapsed,
        lastRipple.strength
      );
      gl.bindVertexArray(pondVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // C) Pond Reflection + Gossamer Silk Petals + 96-Segment Jade Lily Pad
      gl.useProgram(silkProg);
      gl.uniformMatrix4fv(silkUniforms.uViewProj, false, viewProj);
      gl.uniform3fv(silkUniforms.uCameraPos, eye);
      gl.uniform1f(silkUniforms.uTime, elapsedSec);
      gl.uniform1f(silkUniforms.uBudProgress, budProg);
      gl.uniform1f(silkUniforms.uStemProgress, stemProg);
      gl.uniform1f(silkUniforms.uBloomProgress, bloomProg);
      gl.bindVertexArray(silkVao);

      gl.uniform1f(silkUniforms.uReflectionMode, 1.0);
      gl.drawElements(gl.TRIANGLES, data.silkIndexCount, gl.UNSIGNED_SHORT, 0);

      gl.uniform1f(silkUniforms.uReflectionMode, 0.0);
      gl.drawElements(gl.TRIANGLES, data.silkIndexCount, gl.UNSIGNED_SHORT, 0);

      // D) 22,186 Multilingual Inscriptions + S.1.22 Monogram
      gl.depthMask(true);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(wordProg);
      gl.uniformMatrix4fv(wordUniforms.uViewProj, false, viewProj);
      gl.uniform3fv(wordUniforms.uCameraPos, eye);
      gl.uniform1f(wordUniforms.uTime, elapsedSec);
      gl.uniform1f(wordUniforms.uBudProgress, budProg);
      gl.uniform1f(wordUniforms.uStemProgress, stemProg);
      gl.uniform1f(wordUniforms.uBloomProgress, bloomProg);
      gl.uniform1f(wordUniforms.uPulseElapsed, pulseElapsed);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(wordUniforms.uAtlas, 0);

      gl.bindVertexArray(wordVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.count);

      // === 2. Two-Pass Separable Gaussian Bloom ===
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(postVao);

      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRTA.fbo);
      gl.viewport(0, 0, bloomRTA.width, bloomRTA.height);
      gl.useProgram(extractProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneRT.tex);
      gl.uniform1i(extractUniforms.uScene, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.useProgram(blurProg);
      gl.uniform1i(blurUniforms.uTex, 0);

      const blurRadii = [1.4, 2.6];
      for (let i = 0; i < blurRadii.length; i++) {
        const r = blurRadii[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRTB.fbo);
        gl.bindTexture(gl.TEXTURE_2D, bloomRTA.tex);
        gl.uniform2f(blurUniforms.uDirection, r, 0.0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRTA.fbo);
        gl.bindTexture(gl.TEXTURE_2D, bloomRTB.tex);
        gl.uniform2f(blurUniforms.uDirection, 0.0, r);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // === 3. Final ACES Filmic + DoF + Bloom Composite ===
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(compositeProg);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneRT.tex);
      gl.uniform1i(compositeUniforms.uScene, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, bloomRTA.tex);
      gl.uniform1i(compositeUniforms.uBloom, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, sceneRT.depthTex);
      gl.uniform1i(compositeUniforms.uDepth, 2);

      gl.uniform1f(compositeUniforms.uBloomStrength, 0.60);
      gl.uniform1f(compositeUniforms.uHeartGlow, 0.35 + 0.65 * bloomProg);
      gl.uniform1f(compositeUniforms.uFocusDepth, Math.max(2.0, effDist - 1.1));
      gl.uniform1f(compositeUniforms.uNear, NEAR_PLANE);
      gl.uniform1f(compositeUniforms.uFar, FAR_PLANE);
      gl.uniform1f(compositeUniforms.uTime, elapsedSec);
      gl.uniform2f(compositeUniforms.uParallax, cam.parallaxX, cam.parallaxY);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindVertexArray(null);
      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  }

  window.addEventListener("DOMContentLoaded", init);
})(window);
