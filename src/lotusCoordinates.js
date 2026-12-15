/**
 * Parametric 3D Sacred Lotus (Nelumbo nucifera) coordinate generator.
 * Distributes 22,186 oriented multilingual "I love you" phrases across:
 *   - Outer base sepals
 *   - 4 concentric tiers of cupped, pointed-tip lotus petals
 *   - Central celadon-emerald seed pod (receptacle) & golden stamen crown
 *   - Graceful S-curved stem & moonlit water ripples
 * Also computes closed-bud positions for the multi-stage bloom choreography.
 */
(function (global) {
  "use strict";
  const Lotus = (global.Lotus = global.Lotus || {});

  const TARGET_TOTAL_SENTENCES = 22186;

  // Deterministic PRNG for balanced, reproducible botanical placement
  function createRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function mix(a, b, t) {
    return a + (b - a) * t;
  }

  function mix3(c1, c2, t) {
    return [mix(c1[0], c2[0], t), mix(c1[1], c2[1], t), mix(c1[2], c2[2], t)];
  }

  function normalize3(v) {
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  }

  function cross3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  function sub3(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }

  function scale3(v, s) {
    return [v[0] * s, v[1] * s, v[2] * s];
  }

  function rotateY(p, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
  }

  /**
   * Parametric lotus petal surface in local petal coordinates (before azimuth rotation):
   *   u in [-1, 1] across width, v in [0, 1] from base to pointed cusp tip.
   *   openFactor in [0, 1] interpolates between tight closed bud (0) and full bloom (1).
   */
  function evalPetalPoint(u, v, cfg, openFactor) {
    // Lush sacred lotus silhouette: rounded obovate belly tapering gracefully to a soft acuminate tip
    const baseWidth = 0.16 * (1 - v);
    const belly = Math.pow(Math.sin(Math.pow(clamp(v, 0, 1), 0.62) * Math.PI), 0.72);
    const tipTaper = 1.0 - 0.14 * Math.pow(v, 3.5);
    const halfWidth = cfg.maxWidth * (baseWidth + belly * tipTaper) * mix(0.58, 1.0, openFactor);

    const xLocal = u * halfWidth;

    // Longitudinal curvature: closed bud arches tightly inward; open bloom flares gracefully
    const baseTilt = mix(cfg.budTilt, cfg.tilt, openFactor);
    const curl = mix(cfg.budCurl, cfg.curl, openFactor);
    const sCurve = mix(0.22, cfg.tipLift, openFactor);

    // Angle along petal spine
    const theta = baseTilt + curl * Math.pow(v, 1.25) - sCurve * Math.pow(Math.max(0, v - 0.62) / 0.38, 1.7);

    // Integrate spine arc approximately for smooth organic profile
    const len = cfg.length * mix(0.88, 1.0, openFactor);
    const rSpine = len * (v * Math.sin(theta * 0.85) + 0.14 * Math.sin(v * Math.PI));
    const ySpine = len * (v * Math.cos(theta * 0.85) + 0.08 * Math.sin(v * Math.PI));

    // Boat-shaped cupping + delicate longitudinal fluted veins
    const cup = cfg.cupDepth * mix(1.35, 1.0, openFactor) * (u * u) * Math.sin(v * Math.PI);
    const ribs = 0.016 * Math.cos(u * Math.PI * 5.0) * Math.sin(v * Math.PI) * (1 - 0.6 * u * u);

    // Offset perpendicular to spine + cupping inward toward flower axis
    const radialOut = cfg.baseRadius + rSpine - cup * Math.cos(theta) - ribs * 0.35;
    const height = cfg.baseY + ySpine + cup * Math.sin(theta) + ribs;

    return [xLocal, height, radialOut];
  }

  /**
   * Compute surface position + tangent frame (right, up) at (u, v) rotated by azimuth.
   */
  function samplePetalFrame(u, v, azimuth, cfg, openFactor, alignAlongLength) {
    const eps = 0.008;
    const u0 = clamp(u - eps, -1, 1);
    const u1 = clamp(u + eps, -1, 1);
    const v0 = clamp(v - eps, 0, 1);
    const v1 = clamp(v + eps, 0, 1);

    const p = rotateY(evalPetalPoint(u, v, cfg, openFactor), azimuth);
    const pu0 = rotateY(evalPetalPoint(u0, v, cfg, openFactor), azimuth);
    const pu1 = rotateY(evalPetalPoint(u1, v, cfg, openFactor), azimuth);
    const pv0 = rotateY(evalPetalPoint(u, v0, cfg, openFactor), azimuth);
    const pv1 = rotateY(evalPetalPoint(u, v1, cfg, openFactor), azimuth);

    const dU = normalize3(sub3(pu1, pu0));
    const dV = normalize3(sub3(pv1, pv0));

    let right, up;
    if (alignAlongLength) {
      // Rim text flows along the edge from base toward tip
      right = u >= 0 ? dV : scale3(dV, -1);
      up = u >= 0 ? scale3(dU, -1) : dU;
    } else {
      // Lamina & vein text sweeps cleanly across the cupped petal
      right = dU;
      up = dV;
    }

    return { pos: p, right, up };
  }

  /**
   * Sacred Lotus color gradient from deep rose base to pearlescent blush-white tip,
   * with brighter luminous accents along petal rim and central veins.
   */
  function samplePetalColor(v, absU, tierPalette, isEdge) {
    const { base, mid, tip } = tierPalette;
    let col;
    if (v < 0.5) {
      col = mix3(base, mid, v / 0.5);
    } else {
      col = mix3(mid, tip, (v - 0.5) / 0.5);
    }
    // Delicate rim & tip highlight while preserving saturated rose-blush depth
    const rimBoost = isEdge ? 0.14 : Math.pow(absU, 3.2) * 0.09;
    const tipBoost = Math.pow(v, 2.6) * 0.08;
    return [
      clamp(col[0] + rimBoost + tipBoost, 0, 1),
      clamp(col[1] + rimBoost * 0.72 + tipBoost * 0.78, 0, 1),
      clamp(col[2] + rimBoost * 0.82 + tipBoost * 0.86, 0, 1),
    ];
  }

  /**
   * Generate all 22,186 oriented 3D text instances and background star motes.
   */
  Lotus.generateLotusData = function generateLotusData(atlas) {
    const atlasEntries = atlas.entries;
    const shortEntries = atlasEntries.filter((e) => e.aspect <= 3.9);
    const tipPool = shortEntries.length > 0 ? shortEntries : atlasEntries;
    const monogramEntry = atlas.monogramEntry;
    const rng = createRng(20261215);
    const count = TARGET_TOTAL_SENTENCES;

    // Packed Float32Arrays for zero-overhead WebGL2 instanced buffer upload
    const targetPos = new Float32Array(count * 3);
    const budPos = new Float32Array(count * 3);
    const targetRight = new Float32Array(count * 3);
    const targetUp = new Float32Array(count * 3);
    const uvRect = new Float32Array(count * 4);
    const color = new Float32Array(count * 3);
    const meta = new Float32Array(count * 4); // [delay, kind (0=stem,1=sepal,2=petal,3=pod,4=stamen,5=ripple), alpha, scale]

    let idx = 0;

    function pushInstance(p, bp, right, up, entry, col, delay, kind, alpha, wordHeight) {
      if (idx >= count) return;
      const w = wordHeight * entry.aspect;
      const h = wordHeight;

      const i3 = idx * 3;
      const i4 = idx * 4;

      targetPos[i3] = p[0];
      targetPos[i3 + 1] = p[1];
      targetPos[i3 + 2] = p[2];

      budPos[i3] = bp[0];
      budPos[i3 + 1] = bp[1];
      budPos[i3 + 2] = bp[2];

      targetRight[i3] = right[0] * w;
      targetRight[i3 + 1] = right[1] * w;
      targetRight[i3 + 2] = right[2] * w;

      targetUp[i3] = up[0] * h;
      targetUp[i3 + 1] = up[1] * h;
      targetUp[i3 + 2] = up[2] * h;

      uvRect[i4] = entry.uvRect[0];
      uvRect[i4 + 1] = entry.uvRect[1];
      uvRect[i4 + 2] = entry.uvRect[2];
      uvRect[i4 + 3] = entry.uvRect[3];

      color[i3] = col[0];
      color[i3 + 1] = col[1];
      color[i3 + 2] = col[2];

      meta[i4] = delay;
      meta[i4 + 1] = kind;
      meta[i4 + 2] = alpha;
      meta[i4 + 3] = rng();

      idx++;
    }

    // Botanical tiers of Nelumbo nucifera
    const petalTiers = [
      {
        name: "sepals",
        petals: 6,
        totalWords: 1150,
        kind: 1,
        angleOffset: 0.15,
        cfg: {
          baseRadius: 0.34,
          baseY: -0.05,
          length: 1.85,
          maxWidth: 0.54,
          tilt: 1.46,
          curl: 0.36,
          tipLift: -0.05,
          budTilt: 0.36,
          budCurl: 0.18,
          cupDepth: 0.16,
        },
        palette: {
          base: [0.20, 0.76, 0.54], // celadon-emerald base
          mid: [0.70, 0.28, 0.50],  // dusty plum rose
          tip: [0.90, 0.54, 0.72],  // soft rose sepal tip
        },
        delayRange: [0.06, 0.28],
        wordHeight: 0.048,
      },
      {
        name: "outer",
        petals: 12,
        totalWords: 5800,
        kind: 2,
        angleOffset: 0.0,
        cfg: {
          baseRadius: 0.32,
          baseY: 0.02,
          length: 3.15,
          maxWidth: 0.76,
          tilt: 1.24,
          curl: 0.22,
          tipLift: 0.44,
          budTilt: 0.22,
          budCurl: -0.34,
          cupDepth: 0.34,
        },
        palette: {
          base: [0.70, 0.16, 0.42], // deep lotus rose
          mid: [0.91, 0.45, 0.68],  // sakura pink
          tip: [0.99, 0.80, 0.89],  // blush pearl rose
        },
        delayRange: [0.18, 0.58],
        wordHeight: 0.051,
      },
      {
        name: "middle",
        petals: 10,
        totalWords: 5400,
        kind: 2,
        angleOffset: Math.PI / 10,
        cfg: {
          baseRadius: 0.28,
          baseY: 0.08,
          length: 2.82,
          maxWidth: 0.70,
          tilt: 0.88,
          curl: 0.16,
          tipLift: 0.34,
          budTilt: 0.14,
          budCurl: -0.36,
          cupDepth: 0.36,
        },
        palette: {
          base: [0.78, 0.22, 0.48],
          mid: [0.95, 0.55, 0.75],
          tip: [1.0, 0.86, 0.93],
        },
        delayRange: [0.34, 0.74],
        wordHeight: 0.048,
      },
      {
        name: "inner",
        petals: 8,
        totalWords: 4300,
        kind: 2,
        angleOffset: Math.PI / 8 + 0.18,
        cfg: {
          baseRadius: 0.24,
          baseY: 0.14,
          length: 2.32,
          maxWidth: 0.56,
          tilt: 0.58,
          curl: 0.04,
          tipLift: 0.14,
          budTilt: 0.06,
          budCurl: -0.34,
          cupDepth: 0.32,
        },
        palette: {
          base: [0.85, 0.32, 0.56],
          mid: [0.97, 0.66, 0.82],
          tip: [1.0, 0.91, 0.95],
        },
        delayRange: [0.48, 0.88],
        wordHeight: 0.044,
      },
      {
        name: "crown",
        petals: 6,
        totalWords: 2050,
        kind: 2,
        angleOffset: 0.35,
        cfg: {
          baseRadius: 0.20,
          baseY: 0.18,
          length: 1.65,
          maxWidth: 0.42,
          tilt: 0.42,
          curl: -0.08,
          tipLift: 0.02,
          budTilt: 0.02,
          budCurl: -0.28,
          cupDepth: 0.24,
        },
        palette: {
          base: [0.90, 0.44, 0.66],
          mid: [0.99, 0.76, 0.87],
          tip: [1.0, 0.94, 0.97],
        },
        delayRange: [0.60, 0.96],
        wordHeight: 0.040,
      },
    ];

    // Pre-allocate Silk Mesh buffers for gossamer translucent petals + lily pad
    const uSegs = 8;
    const vSegs = 12;
    const vertsPerPetal = (uSegs + 1) * (vSegs + 1);
    const trisPerPetal = uSegs * vSegs * 2;
    let totalPetals = 0;
    for (let t = 0; t < petalTiers.length; t++) totalPetals += petalTiers[t].petals;

    const padSegs = 96;
    const padVerts = padSegs + 2; // center + rim
    const padTris = padSegs;

    const silkVertCount = totalPetals * vertsPerPetal + padVerts;
    const silkIndexCount = totalPetals * trisPerPetal * 3 + padTris * 3;
    const silkTargetPos = new Float32Array(silkVertCount * 3);
    const silkBudPos = new Float32Array(silkVertCount * 3);
    const silkNormal = new Float32Array(silkVertCount * 3);
    const silkColor = new Float32Array(silkVertCount * 3);
    const silkMeta = new Float32Array(silkVertCount * 4); // [delay, absU, v, kind (0=petal, 1=pad)]
    const silkIndices = new Uint16Array(silkIndexCount);
    let svIdx = 0;
    let siIdx = 0;

    // 1. Populate all petal & sepal tiers (both typography & gossamer silk mesh)
    for (let t = 0; t < petalTiers.length; t++) {
      const tier = petalTiers[t];
      const perPetal = Math.floor(tier.totalWords / tier.petals);

      for (let pIdx = 0; pIdx < tier.petals; pIdx++) {
        const azimuth =
          tier.angleOffset +
          (pIdx / tier.petals) * Math.PI * 2 +
          (rng() - 0.5) * 0.04;

        // Build smooth silk sub-mesh for this petal
        const baseVertOffset = svIdx;
        for (let iv = 0; iv <= vSegs; iv++) {
          const sv = iv / vSegs;
          for (let iu = 0; iu <= uSegs; iu++) {
            const su = (iu / uSegs) * 2 - 1;
            const pBloom = rotateY(evalPetalPoint(su, sv, tier.cfg, 1.0), azimuth);
            const pBud = rotateY(evalPetalPoint(su, sv, tier.cfg, 0.0), azimuth + 0.35 * (1 - sv));

            const eps = 0.015;
            const pu0 = rotateY(evalPetalPoint(clamp(su - eps, -1, 1), sv, tier.cfg, 1.0), azimuth);
            const pu1 = rotateY(evalPetalPoint(clamp(su + eps, -1, 1), sv, tier.cfg, 1.0), azimuth);
            const pv0 = rotateY(evalPetalPoint(su, clamp(sv - eps, 0, 1), tier.cfg, 1.0), azimuth);
            const pv1 = rotateY(evalPetalPoint(su, clamp(sv + eps, 0, 1), tier.cfg, 1.0), azimuth);
            const nrm = normalize3(cross3(sub3(pu1, pu0), sub3(pv1, pv0)));

            const sCol = samplePetalColor(sv, Math.abs(su), tier.palette, Math.abs(su) > 0.85);
            const sDelay = mix(tier.delayRange[0], tier.delayRange[1], sv * 0.75);

            const v3 = svIdx * 3;
            const v4 = svIdx * 4;
            silkTargetPos[v3] = pBloom[0];
            silkTargetPos[v3 + 1] = pBloom[1];
            silkTargetPos[v3 + 2] = pBloom[2];
            silkBudPos[v3] = pBud[0];
            silkBudPos[v3 + 1] = pBud[1];
            silkBudPos[v3 + 2] = pBud[2];
            silkNormal[v3] = nrm[0];
            silkNormal[v3 + 1] = nrm[1];
            silkNormal[v3 + 2] = nrm[2];
            silkColor[v3] = sCol[0];
            silkColor[v3 + 1] = sCol[1];
            silkColor[v3 + 2] = sCol[2];
            silkMeta[v4] = sDelay;
            silkMeta[v4 + 1] = Math.abs(su);
            silkMeta[v4 + 2] = sv;
            silkMeta[v4 + 3] = 0;
            svIdx++;
          }
        }
        for (let iv = 0; iv < vSegs; iv++) {
          for (let iu = 0; iu < uSegs; iu++) {
            const a = baseVertOffset + iv * (uSegs + 1) + iu;
            const b = a + 1;
            const c = a + (uSegs + 1);
            const d = c + 1;
            silkIndices[siIdx++] = a;
            silkIndices[siIdx++] = b;
            silkIndices[siIdx++] = c;
            silkIndices[siIdx++] = b;
            silkIndices[siIdx++] = d;
            silkIndices[siIdx++] = c;
          }
        }

        for (let w = 0; w < perPetal; w++) {
          const rType = rng();
          let u, v, isEdge, alignAlongLength, alphaBoost;

          if (rType < 0.27) {
            // Luminous rim contour weaving the pointed petal silhouette
            const side = rng() < 0.5 ? -1 : 1;
            v = Math.pow(rng(), 0.92);
            const edgeTight = mix(0.95, 0.84, Math.pow(v, 2.2));
            u = side * mix(0.86, edgeTight, rng());
            isEdge = true;
            alignAlongLength = v < 0.78;
            alphaBoost = 0.95;
          } else if (rType < 0.62) {
            // Curved botanical veins radiating from base to tip
            const veinIndex = Math.floor(rng() * 7) - 3; // -3..+3
            v = mix(0.05, 0.94, rng());
            const maxSpan = mix(0.92, 0.55, Math.pow(v, 2.5));
            u = clamp(veinIndex * 0.26 + (rng() - 0.5) * 0.04, -maxSpan, maxSpan);
            isEdge = Math.abs(veinIndex) === 0;
            alignAlongLength = v < 0.68 && rng() < 0.30;
            alphaBoost = 0.78;
          } else {
            // Airy lacy fill across petal surface
            v = mix(0.06, 0.92, Math.pow(rng(), 0.85));
            const maxSpan = mix(0.88, 0.52, Math.pow(v, 2.4));
            u = (rng() * 2 - 1) * maxSpan;
            isEdge = false;
            alignAlongLength = false;
            alphaBoost = 0.56 + 0.24 * v;
          }

          const bloomFrame = samplePetalFrame(u, v, azimuth, tier.cfg, 1.0, alignAlongLength);
          const budFrame = samplePetalFrame(u, v, azimuth + 0.35 * (1 - v), tier.cfg, 0.0, alignAlongLength);

          // Tiny organic jitter in bud pose for swirling convergence
          const bp = [
            budFrame.pos[0] + (rng() - 0.5) * 0.04,
            budFrame.pos[1] + (rng() - 0.5) * 0.04,
            budFrame.pos[2] + (rng() - 0.5) * 0.04,
          ];

          // Use compact phrases near the pointed apex so tips stay razor-clean without whiskers
          const useShort = v > 0.68 || isEdge;
          const pool = useShort ? tipPool : atlasEntries;
          const entry = pool[Math.floor(rng() * pool.length)];
          const col = samplePetalColor(v, Math.abs(u), tier.palette, isEdge);
          const delay = mix(tier.delayRange[0], tier.delayRange[1], v * 0.75 + rng() * 0.25);
          const tipTaper = mix(1.0, 0.48, Math.pow(v, 2.1));
          const sizeJitter = tier.wordHeight * mix(0.84, 1.15, rng()) * (isEdge ? 1.04 : 0.95) * tipTaper;

          pushInstance(
            bloomFrame.pos,
            bp,
            bloomFrame.right,
            bloomFrame.up,
            entry,
            col,
            delay,
            tier.kind,
            alphaBoost,
            sizeJitter
          );
        }
      }
    }

    // 2. Central Seed Pod (Nelumbo receptacle) — 560 words
    const podWords = 560;
    for (let i = 0; i < podWords; i++) {
      const entry = atlasEntries[Math.floor(rng() * atlasEntries.length)];
      const isTopCap = rng() < 0.45;
      let p, right, up, col;

      if (isTopCap) {
        const rr = Math.sqrt(rng()) * 0.44;
        const ang = rng() * Math.PI * 2;
        p = [Math.cos(ang) * rr, 0.52 + (rng() - 0.5) * 0.02, Math.sin(ang) * rr];
        right = [Math.cos(ang + Math.PI * 0.5), 0.12, Math.sin(ang + Math.PI * 0.5)];
        up = [Math.cos(ang), 0.2, Math.sin(ang)];
        col = mix3([0.32, 0.88, 0.56], [0.85, 0.95, 0.45], rr / 0.44);
      } else {
        const hNorm = rng();
        const radius = mix(0.14, 0.45, Math.pow(hNorm, 0.8));
        const ang = rng() * Math.PI * 2;
        p = [Math.cos(ang) * radius, mix(0.04, 0.51, hNorm), Math.sin(ang) * radius];
        right = normalize3([-Math.sin(ang), 0, Math.cos(ang)]);
        up = normalize3([Math.cos(ang) * 0.45, 1.0, Math.sin(ang) * 0.45]);
        col = mix3([0.16, 0.72, 0.48], [0.46, 0.92, 0.60], hNorm);
      }

      const bp = [p[0] * 0.55, p[1] + 0.15, p[2] * 0.55];
      pushInstance(p, bp, right, up, entry, col, 0.35 + rng() * 0.3, 3, 0.9, 0.042);
    }

    // 3. Golden Stamen Crown around the Seed Pod — 1,080 words
    const stamenWords = 1080;
    const filamentCount = 72;
    for (let i = 0; i < stamenWords; i++) {
      const entry = atlasEntries[Math.floor(rng() * atlasEntries.length)];
      const filIdx = i % filamentCount;
      const baseAng = (filIdx / filamentCount) * Math.PI * 2 + (rng() - 0.5) * 0.08;
      const tFil = rng(); // 0 at base -> 1 at glowing anther tip
      const ringBias = (filIdx % 3) * 0.055;

      const r = mix(0.42 + ringBias, 0.86 + ringBias * 1.4, Math.pow(tFil, 0.85));
      const y = mix(0.18, 0.86, Math.sin(tFil * Math.PI * 0.58)) + (filIdx % 2) * 0.05;

      const p = [Math.cos(baseAng) * r, y, Math.sin(baseAng) * r];
      const tangent = normalize3([-Math.sin(baseAng), 0.15, Math.cos(baseAng)]);
      const filamentDir = normalize3([Math.cos(baseAng) * 0.7, 0.75, Math.sin(baseAng) * 0.7]);

      const bp = [
        Math.cos(baseAng) * r * 0.35,
        y * 0.85 + 0.35,
        Math.sin(baseAng) * r * 0.35,
      ];

      const col = mix3([1.0, 0.76, 0.28], [1.0, 0.96, 0.74], tFil);
      pushInstance(
        p,
        bp,
        filamentDir,
        tangent,
        entry,
        col,
        0.55 + tFil * 0.35,
        4,
        mix(0.72, 1.0, tFil),
        mix(0.034, 0.044, tFil)
      );
    }

    // 4. Graceful S-Curved Lotus Stem — 1,050 words
    const stemWords = 1050;
    for (let i = 0; i < stemWords; i++) {
      const entry = atlasEntries[Math.floor(rng() * atlasEntries.length)];
      const s = i / stemWords; // 0 = top receptacle, 1 = pond base
      const y = mix(0.02, -3.55, s);
      const curveX = Math.sin(s * Math.PI * 1.15) * 0.24;
      const curveZ = (Math.cos(s * Math.PI * 0.85) - 1) * 0.11;
      const radius = mix(0.115, 0.165, s);
      const ang = s * Math.PI * 26 + rng() * Math.PI * 2;

      const p = [
        curveX + Math.cos(ang) * radius,
        y,
        curveZ + Math.sin(ang) * radius,
      ];

      const right = normalize3([-Math.sin(ang), 0.12, Math.cos(ang)]);
      const up = normalize3([0.08, 1.0, 0.0]);

      // In bud state, stem is coiled tightly near origin before descending
      const bp = [
        Math.cos(ang) * radius * 0.6,
        mix(0.0, -0.35, s),
        Math.sin(ang) * radius * 0.6,
      ];

      const col = mix3([0.36, 0.94, 0.66], [0.13, 0.62, 0.44], s);
      pushInstance(p, bp, right, up, entry, col, 0.02 + s * 0.25, 0, mix(0.95, 0.68, s), 0.048);
    }

    // Build floating jade Lily Pad in silkMesh (kind = 1)
    const padCenter = [0.55, -3.53, -0.32];
    const padCenterIdx = svIdx;
    {
      const v3 = svIdx * 3;
      const v4 = svIdx * 4;
      silkTargetPos[v3] = padCenter[0];
      silkTargetPos[v3 + 1] = padCenter[1];
      silkTargetPos[v3 + 2] = padCenter[2];
      silkBudPos[v3] = 0;
      silkBudPos[v3 + 1] = -0.35;
      silkBudPos[v3 + 2] = 0;
      silkNormal[v3] = 0;
      silkNormal[v3 + 1] = 1;
      silkNormal[v3 + 2] = 0;
      silkColor[v3] = 0.08;
      silkColor[v3 + 1] = 0.42;
      silkColor[v3 + 2] = 0.30;
      silkMeta[v4] = 0.32;
      silkMeta[v4 + 1] = 0.0;
      silkMeta[v4 + 2] = 0.0;
      silkMeta[v4 + 3] = 1;
      svIdx++;
    }
    for (let i = 0; i <= padSegs; i++) {
      // Leave a natural botanical V-notch in the lotus leaf + gentle upturned lip
      const ang = mix(0.30, Math.PI * 2 - 0.14, i / padSegs);
      const rad = 1.94 * (1.0 + 0.028 * Math.sin(ang * 9.0) + 0.014 * Math.cos(ang * 5.0));
      const px = padCenter[0] + Math.cos(ang) * rad;
      const pz = padCenter[2] + Math.sin(ang) * rad;
      const v3 = svIdx * 3;
      const v4 = svIdx * 4;
      silkTargetPos[v3] = px;
      silkTargetPos[v3 + 1] = padCenter[1] + 0.055 + 0.012 * Math.sin(ang * 6.0);
      silkTargetPos[v3 + 2] = pz;
      silkBudPos[v3] = Math.cos(ang) * 0.15;
      silkBudPos[v3 + 1] = -0.35;
      silkBudPos[v3 + 2] = Math.sin(ang) * 0.15;
      silkNormal[v3] = 0;
      silkNormal[v3 + 1] = 1;
      silkNormal[v3 + 2] = 0;
      silkColor[v3] = 0.16;
      silkColor[v3 + 1] = 0.68;
      silkColor[v3 + 2] = 0.48;
      silkMeta[v4] = 0.35;
      silkMeta[v4 + 1] = 1.0;
      silkMeta[v4 + 2] = 1.0;
      silkMeta[v4 + 3] = 1;
      svIdx++;
    }
    for (let i = 0; i < padSegs; i++) {
      silkIndices[siIdx++] = padCenterIdx;
      silkIndices[siIdx++] = padCenterIdx + 1 + i;
      silkIndices[siIdx++] = padCenterIdx + 2 + i;
    }

    // 5. Moonlit Water Ripples, Jade Lily Pad Veins & S.1.22 Monogram — remaining instances
    const padWordCount = 240;
    const monogramReserved = monogramEntry ? 1 : 0;
    const remaining = Math.max(0, count - idx - padWordCount - monogramReserved);
    const rings = [1.05, 1.85, 2.75, 3.65];
    for (let i = 0; i < remaining; i++) {
      const entry = atlasEntries[Math.floor(rng() * atlasEntries.length)];
      const ringIdx = i % rings.length;
      const rBase = rings[ringIdx];
      const r = rBase + (rng() - 0.5) * 0.18;
      const ang = (i / remaining) * Math.PI * 2 * 7 + rng() * 0.35;
      const y = -3.55 + Math.sin(r * 4.0) * 0.02;

      const p = [0.16 + Math.cos(ang) * r, y, -0.14 + Math.sin(ang) * r];
      const right = normalize3([-Math.sin(ang), 0, Math.cos(ang)]);
      const up = normalize3([Math.cos(ang), 0.18, Math.sin(ang)]);

      const bp = [p[0] * 0.15, -0.25, p[2] * 0.15];
      const isPinkHint = rng() < 0.34;
      const col = isPinkHint
        ? mix3([0.84, 0.46, 0.70], [0.96, 0.74, 0.87], rng())
        : mix3([0.22, 0.74, 0.70], [0.48, 0.92, 0.86], rng());

      pushInstance(
        p,
        bp,
        right,
        up,
        entry,
        col,
        0.22 + ringIdx * 0.12 + rng() * 0.18,
        5,
        mix(0.58, 0.24, ringIdx / rings.length),
        0.056
      );
    }

    // Floating Lily Pad radial veins & glowing rim inscriptions
    for (let i = 0; i < padWordCount; i++) {
      const entry = tipPool[Math.floor(rng() * tipPool.length)];
      const isRim = i < 90;
      const ang = mix(0.34, Math.PI * 2 - 0.16, rng());
      const rr = isRim ? mix(1.76, 1.90, rng()) : mix(0.25, 1.78, rng());
      const p = [
        padCenter[0] + Math.cos(ang) * rr,
        padCenter[1] + 0.02,
        padCenter[2] + Math.sin(ang) * rr,
      ];
      const right = isRim
        ? normalize3([-Math.sin(ang), 0, Math.cos(ang)])
        : normalize3([Math.cos(ang), 0, Math.sin(ang)]);
      const up = isRim
        ? normalize3([Math.cos(ang), 0.2, Math.sin(ang)])
        : normalize3([-Math.sin(ang), 0.2, Math.cos(ang)]);
      const col = mix3([0.14, 0.56, 0.42], [0.36, 0.86, 0.66], rr / 1.9);
      pushInstance(p, [0, -0.35, 0], right, up, entry, col, 0.34 + (rr / 2) * 0.2, 5, isRim ? 0.62 : 0.40, 0.044);
    }

    // Soft-Launch Date & Initial Monogram poised softly over the pond ripples
    if (monogramEntry) {
      pushInstance(
        [0.45, -2.35, 1.85],
        [0, -0.2, 0.4],
        [1, 0, 0],
        [0, 1, 0],
        monogramEntry,
        [0.82, 0.98, 0.92],
        0.45,
        6,
        0.96,
        0.35
      );
    }

    // 6. Three-layer sky & pond: distant stars (420) + rising golden-rose pollen (160) + lily-pad dewdrops (14)
    const starCount = 594;
    const starPositions = new Float32Array(starCount * 3);
    const starMeta = new Float32Array(starCount * 4); // [size, phase, brightness, kind (0=star, 1=pollen, 2=dewdrop)]
    for (let i = 0; i < starCount; i++) {
      if (i >= 580) {
        // Luminous dewdrop pearls resting on the floating jade lily pad
        const ang = mix(0.55, Math.PI * 2 - 0.35, rng());
        const rr = mix(0.45, 1.62, Math.sqrt(rng()));
        starPositions[i * 3] = padCenter[0] + Math.cos(ang) * rr;
        starPositions[i * 3 + 1] = padCenter[1] + 0.05;
        starPositions[i * 3 + 2] = padCenter[2] + Math.sin(ang) * rr;

        starMeta[i * 4] = mix(4.2, 6.8, rng());
        starMeta[i * 4 + 1] = rng() * Math.PI * 2;
        starMeta[i * 4 + 2] = mix(0.65, 0.95, rng());
        starMeta[i * 4 + 3] = 2.0;
      } else if (i >= 420) {
        const ang = rng() * Math.PI * 2;
        const rad = mix(0.35, 3.6, Math.sqrt(rng()));
        starPositions[i * 3] = Math.cos(ang) * rad;
        starPositions[i * 3 + 1] = mix(-1.2, 3.4, rng());
        starPositions[i * 3 + 2] = Math.sin(ang) * rad;

        starMeta[i * 4] = mix(3.6, 8.2, rng());
        starMeta[i * 4 + 1] = rng() * Math.PI * 2;
        starMeta[i * 4 + 2] = mix(0.28, 0.68, rng());
        starMeta[i * 4 + 3] = 1.0;
      } else {
        const theta = rng() * Math.PI * 2;
        const phi = Math.acos(2 * rng() - 1);
        const rad = mix(7.5, 19.0, rng());
        starPositions[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
        starPositions[i * 3 + 1] = rad * Math.cos(phi) * 0.85 + 0.5;
        starPositions[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);

        starMeta[i * 4] = mix(1.4, 3.4, rng());
        starMeta[i * 4 + 1] = rng() * Math.PI * 2;
        starMeta[i * 4 + 2] = mix(0.28, 0.88, rng());
        starMeta[i * 4 + 3] = 0.0;
      }
    }

    return {
      count: idx,
      targetPos,
      budPos,
      targetRight,
      targetUp,
      uvRect,
      color,
      meta,
      silkVertCount: svIdx,
      silkIndexCount: siIdx,
      silkTargetPos,
      silkBudPos,
      silkNormal,
      silkColor,
      silkMeta,
      silkIndices,
      starCount,
      starPositions,
      starMeta,
    };
  };
})(window);
