/**
 * Custom GLSL WebGL2 shaders for:
 *  1) Instanced multilingual 3D text ribbons forming the sacred lotus
 *  2) Twinkling background starfield & drifting pollen motes
 */
(function (global) {
  "use strict";
  const Lotus = (global.Lotus = global.Lotus || {});

  Lotus.WORD_VERTEX_SHADER = `#version 300 es
    precision highp float;

    // Unit quad corner in [-0.5, 0.5] x [-0.5, 0.5]
    layout(location = 0) in vec2 aCorner;

    // Per-instance attributes
    layout(location = 1) in vec3 aTargetPos;
    layout(location = 2) in vec3 aBudPos;
    layout(location = 3) in vec3 aRight;
    layout(location = 4) in vec3 aUp;
    layout(location = 5) in vec4 aUvRect; // u0, v0, u1, v1
    layout(location = 6) in vec3 aColor;
    layout(location = 7) in vec4 aMeta;   // delay, kind, alpha, seed

    uniform mat4 uViewProj;
    uniform vec3 uCameraPos;
    uniform float uTime;
    uniform float uBudProgress;   // 0..1 formation into bud
    uniform float uStemProgress;  // 0..1 stem & ripples unfurling
    uniform float uBloomProgress; // 0..1 petals & stamens blooming

    out vec2 vUv;
    out vec3 vColor;
    out float vAlpha;
    out float vGlow;

    float easeOutCubic(float x) {
      float t = clamp(x, 0.0, 1.0);
      return 1.0 - pow(1.0 - t, 3.0);
    }

    float easeInOutCubic(float x) {
      float t = clamp(x, 0.0, 1.0);
      return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) * 0.5;
    }

    void main() {
      float delay = aMeta.x;
      float kind  = aMeta.y; // 0=stem, 1=sepal, 2=petal, 3=pod, 4=stamen, 5=ripple
      float baseAlpha = aMeta.z;
      float seed  = aMeta.w;

      // Determine local reveal & morph factor by botanical component
      float appear = 0.0;
      float morph = 0.0;

      if (kind < 0.5) {
        // Stem unfurls during stem phase
        float localT = (uStemProgress - delay * 0.55) / 0.45;
        appear = easeOutCubic(uBudProgress * 0.4 + localT * 0.9);
        morph = easeInOutCubic(localT);
      } else if (kind > 5.5) {
        // Soft-launch monogram emerges softly as stem & bloom unfold
        float localT = (uStemProgress * 0.45 + uBloomProgress * 0.55 - delay * 0.4) / 0.6;
        appear = easeOutCubic(localT);
        morph = easeInOutCubic(localT);
      } else if (kind > 4.5) {
        // Water ripples emerge softly after stem reaches pond
        float localT = (uStemProgress * 0.65 + uBloomProgress * 0.35 - delay * 0.45) / 0.55;
        appear = easeOutCubic(localT);
        morph = easeInOutCubic(localT);
      } else {
        // Petals, sepals, seed pod, and golden stamens
        float budAppear = easeOutCubic((uBudProgress - delay * 0.45) / 0.55);
        float bloomLocal = (uBloomProgress - delay * 0.52) / 0.48;
        appear = clamp(budAppear + easeOutCubic(bloomLocal) * 0.5, 0.0, 1.0);
        morph = easeInOutCubic(bloomLocal);
      }

      // Spiral swirl offset during early materialization
      float swirlAmt = (1.0 - appear) * 1.45;
      float swirlAng = seed * 6.28318 + uTime * 0.6 + swirlAmt * 2.2;
      vec3 swirlOffset = vec3(
        cos(swirlAng) * swirlAmt * 0.65,
        (seed - 0.5) * swirlAmt * 1.1,
        sin(swirlAng) * swirlAmt * 0.65
      );

      vec3 worldCenter = mix(aBudPos, aTargetPos, morph) + swirlOffset;

      // Subtle living lotus breath & pond ripple shimmer
      float breath = sin(uTime * 0.85 + seed * 4.0 + worldCenter.y * 0.7) * 0.016 * morph;
      if (kind > 4.5) {
        // Ripples gently pulse outward
        float rad = length(worldCenter.xz);
        worldCenter.y += sin(rad * 4.5 - uTime * 1.8) * 0.018 * morph;
      } else if (kind > 0.5) {
        worldCenter += normalize(vec3(worldCenter.x, 0.25, worldCenter.z) + 1e-4) * breath;
      }

      // Compute gentle camera-assist on quad normal so edge-on petals stay luminous & legible
      vec3 viewDir = normalize(uCameraPos - worldCenter);
      vec3 surfNormal = normalize(cross(aRight, aUp) + vec3(0.0, 1e-5, 0.0));
      float facing = abs(dot(surfNormal, viewDir));

      vec3 camRight = normalize(cross(vec3(0.0, 1.0, 0.0), viewDir));
      vec3 camUp = normalize(cross(viewDir, camRight));

      float rightLen = length(aRight);
      float upLen = length(aUp);
      vec3 rightDir = aRight / max(rightLen, 1e-5);
      vec3 upDir = aUp / max(upLen, 1e-5);

      // Slight camera alignment during initial swirl, settling onto true 3D petal surface.
      // Monogram sprite (kind > 5.5) always faces the viewer un-mirrored across 360° orbit.
      float billAmt = mix(0.65, 0.14, morph);
      vec3 finalRight = (kind > 5.5)
        ? camRight * rightLen
        : normalize(mix(rightDir, camRight * sign(dot(rightDir, camRight) + 1e-4), billAmt)) * rightLen;
      vec3 finalUp = (kind > 5.5)
        ? camUp * upLen
        : normalize(mix(upDir, camUp, billAmt)) * upLen;

      // Scale words cleanly during spawn
      float spawnScale = mix(0.45, 1.0, appear);
      vec3 worldPos = worldCenter
        + finalRight * (aCorner.x * spawnScale)
        + finalUp * (aCorner.y * spawnScale);

      gl_Position = uViewProj * vec4(worldPos, 1.0);

      // Flip V so Canvas top-left maps accurately to quad top-left
      vec2 uvT = vec2(aCorner.x + 0.5, 0.5 - aCorner.y);
      vUv = mix(aUvRect.xy, aUvRect.zw, uvT);

      // Fresnel-like luminous edge boost when viewing curved petal rims edge-on
      float fresnelBoost = (kind > 5.5) ? 0.22 : pow(1.0 - clamp(facing, 0.0, 1.0), 1.8) * 0.26;
      float stamenPulse = (kind > 3.5 && kind < 4.5) ? (0.28 + 0.14 * sin(uTime * 2.2 + seed * 6.28)) : 0.0;

      vColor = aColor;
      vAlpha = (kind > 5.5) ? (appear * baseAlpha) : (appear * baseAlpha * (0.76 + 0.30 * (1.0 - facing)));
      vGlow = 1.0 + fresnelBoost + stamenPulse;
    }
  `;

  Lotus.WORD_FRAGMENT_SHADER = `#version 300 es
    precision highp float;

    uniform sampler2D uAtlas;

    in vec2 vUv;
    in vec3 vColor;
    in float vAlpha;
    in float vGlow;

    out vec4 fragColor;

    void main() {
      vec4 tex = texture(uAtlas, vUv);
      if (tex.a < 0.12 || vAlpha < 0.01) {
        discard;
      }

      // Premultiplied atlas color tinted by lotus petal gradient & rim glow
      vec3 col = tex.rgb * vColor * vGlow * vAlpha;
      float alpha = clamp(tex.a * vAlpha, 0.0, 1.0);
      fragColor = vec4(col, alpha);
    }
  `;

  Lotus.STAR_VERTEX_SHADER = `#version 300 es
    precision highp float;

    layout(location = 0) in vec3 aPosition;
    layout(location = 1) in vec3 aMeta; // size, phase, brightness

    uniform mat4 uViewProj;
    uniform float uTime;
    uniform float uDpr;

    out float vAlpha;

    void main() {
      vec4 clip = uViewProj * vec4(aPosition, 1.0);
      gl_Position = clip;
      float twinkle = 0.55 + 0.45 * sin(uTime * 1.1 + aMeta.y);
      gl_PointSize = aMeta.x * uDpr * (10.0 / max(clip.w, 1.0));
      vAlpha = aMeta.z * twinkle;
    }
  `;

  Lotus.STAR_FRAGMENT_SHADER = `#version 300 es
    precision highp float;

    in float vAlpha;
    out vec4 fragColor;

    void main() {
      vec2 p = gl_PointCoord - 0.5;
      float d = length(p) * 2.0;
      if (d > 1.0) discard;
      float core = pow(1.0 - d, 2.2);
      vec3 starCol = mix(vec3(0.78, 0.84, 1.0), vec3(1.0, 0.85, 0.94), 0.35);
      fragColor = vec4(starCol * core * vAlpha, core * vAlpha);
    }
  `;
})(window);
