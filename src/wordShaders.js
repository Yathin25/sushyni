/**
 * Custom GLSL WebGL2 shaders for:
 *  1) Instanced multilingual 3D text ribbons with interactive pulse wave & pseudo-SDF crispness
 *  2) Gossamer translucent silk petal & lily-pad mesh (plus pond reflection)
 *  3) Procedural nocturnal pond water surface with animated caustics & click ripples
 *  4) Three-layer sky: distant stars, rising golden-rose pollen bokeh, and lily-pad dewdrops
 *  5) HDR Gaussian Bloom + Optical Depth of Field + ACES Filmic Tone Mapping composite
 */
(function (global) {
  "use strict";
  const Lotus = (global.Lotus = global.Lotus || {});

  Lotus.WORD_VERTEX_SHADER = `#version 300 es
    precision highp float;

    layout(location = 0) in vec2 aCorner;
    layout(location = 1) in vec3 aTargetPos;
    layout(location = 2) in vec3 aBudPos;
    layout(location = 3) in vec3 aRight;
    layout(location = 4) in vec3 aUp;
    layout(location = 5) in vec4 aUvRect;
    layout(location = 6) in vec3 aColor;
    layout(location = 7) in vec4 aMeta; // delay, kind, alpha, seed

    uniform mat4 uViewProj;
    uniform vec3 uCameraPos;
    uniform float uTime;
    uniform float uBudProgress;
    uniform float uStemProgress;
    uniform float uBloomProgress;
    uniform float uPulseElapsed; // <0 when inactive, >=0 seconds since click pulse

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
      float kind  = aMeta.y; // 0=stem, 1=sepal, 2=petal, 3=pod, 4=stamen, 5=ripple/pad, 6=monogram
      float baseAlpha = aMeta.z;
      float seed  = aMeta.w;

      float appear = 0.0;
      float morph = 0.0;

      if (kind < 0.5) {
        float localT = (uStemProgress - delay * 0.55) / 0.45;
        appear = easeOutCubic(uBudProgress * 0.4 + localT * 0.9);
        morph = easeInOutCubic(localT);
      } else if (kind > 5.5) {
        float localT = (uStemProgress * 0.45 + uBloomProgress * 0.55 - delay * 0.4) / 0.6;
        appear = easeOutCubic(localT);
        morph = easeInOutCubic(localT);
      } else if (kind > 4.5) {
        float localT = (uStemProgress * 0.65 + uBloomProgress * 0.35 - delay * 0.45) / 0.55;
        appear = easeOutCubic(localT);
        morph = easeInOutCubic(localT);
      } else {
        float budAppear = easeOutCubic((uBudProgress - delay * 0.45) / 0.55);
        float bloomLocal = (uBloomProgress - delay * 0.52) / 0.48;
        appear = clamp(budAppear + easeOutCubic(bloomLocal) * 0.5, 0.0, 1.0);
        morph = easeInOutCubic(bloomLocal);
      }

      float swirlAmt = (1.0 - appear) * 1.45;
      float swirlAng = seed * 6.28318 + uTime * 0.6 + swirlAmt * 2.2;
      vec3 swirlOffset = vec3(
        cos(swirlAng) * swirlAmt * 0.65,
        (seed - 0.5) * swirlAmt * 1.1,
        sin(swirlAng) * swirlAmt * 0.65
      );

      vec3 worldCenter = mix(aBudPos, aTargetPos, morph) + swirlOffset;

      float breath = sin(uTime * 0.85 + seed * 4.0 + worldCenter.y * 0.7) * 0.016 * morph;
      if (kind > 4.5 && kind < 5.5) {
        float rad = length(worldCenter.xz);
        worldCenter.y += sin(rad * 4.5 - uTime * 1.8) * 0.018 * morph;
      } else if (kind > 0.5 && kind < 5.5) {
        worldCenter += normalize(vec3(worldCenter.x, 0.25, worldCenter.z) + 1e-4) * breath;
      }

      vec3 viewDir = normalize(uCameraPos - worldCenter);
      vec3 surfNormal = normalize(cross(aRight, aUp) + vec3(0.0, 1e-5, 0.0));
      float facing = abs(dot(surfNormal, viewDir));

      vec3 camRight = normalize(cross(vec3(0.0, 1.0, 0.0), viewDir));
      vec3 camUp = normalize(cross(viewDir, camRight));

      float rightLen = length(aRight);
      float upLen = length(aUp);
      vec3 rightDir = aRight / max(rightLen, 1e-5);
      vec3 upDir = aUp / max(upLen, 1e-5);

      float billAmt = mix(0.65, 0.14, morph);
      vec3 finalRight = (kind > 5.5)
        ? camRight * rightLen
        : normalize(mix(rightDir, camRight * sign(dot(rightDir, camRight) + 1e-4), billAmt)) * rightLen;
      vec3 finalUp = (kind > 5.5)
        ? camUp * upLen
        : normalize(mix(upDir, camUp, billAmt)) * upLen;

      float spawnScale = mix(0.45, 1.0, appear);
      vec3 worldPos = worldCenter
        + finalRight * (aCorner.x * spawnScale)
        + finalUp * (aCorner.y * spawnScale);

      gl_Position = uViewProj * vec4(worldPos, 1.0);

      vec2 uvT = vec2(aCorner.x + 0.5, 0.5 - aCorner.y);
      vUv = mix(aUvRect.xy, aUvRect.zw, uvT);

      // Interactive bioluminescent petal wave on click
      float pulseWave = 0.0;
      if (uPulseElapsed >= 0.0 && uPulseElapsed < 2.6 && kind > 0.5 && kind < 5.0) {
        float waveR = uPulseElapsed * 2.35;
        float distFromHeart = length(worldCenter - vec3(0.0, 0.35, 0.0));
        pulseWave = exp(-pow(distFromHeart - waveR, 2.0) * 3.8) * (1.0 - uPulseElapsed / 2.6) * 0.85;
      }

      float fresnelBoost = (kind > 5.5) ? 0.38 : pow(1.0 - clamp(facing, 0.0, 1.0), 1.8) * 0.30;
      float stamenPulse = (kind > 3.5 && kind < 4.5) ? (0.78 + 0.24 * sin(uTime * 2.2 + seed * 6.28)) : 0.0;

      vColor = mix(aColor, vec3(1.0, 0.88, 0.62), clamp(pulseWave * 0.5, 0.0, 0.5));
      vAlpha = (kind > 5.5) ? (appear * baseAlpha) : (appear * baseAlpha * (0.76 + 0.30 * (1.0 - facing)));
      vGlow = 1.0 + fresnelBoost + stamenPulse + pulseWave;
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
      if (tex.a < 0.11 || vAlpha < 0.01) {
        discard;
      }

      // Pseudo-SDF glyph sharpening keeps strokes crisp at close zoom
      float crispA = smoothstep(0.11, 0.54, tex.a);
      float finalTexA = mix(tex.a, crispA, 0.45);
      vec3 col = tex.rgb * vColor * vGlow * vAlpha * (finalTexA / max(tex.a, 1e-4));
      float alpha = clamp(finalTexA * vAlpha, 0.0, 1.0);
      fragColor = vec4(col, alpha);
    }
  `;

  Lotus.SILK_VERTEX_SHADER = `#version 300 es
    precision highp float;

    layout(location = 0) in vec3 aTargetPos;
    layout(location = 1) in vec3 aBudPos;
    layout(location = 2) in vec3 aNormal;
    layout(location = 3) in vec3 aColor;
    layout(location = 4) in vec4 aMeta;

    uniform mat4 uViewProj;
    uniform vec3 uCameraPos;
    uniform float uTime;
    uniform float uBudProgress;
    uniform float uStemProgress;
    uniform float uBloomProgress;
    uniform float uReflectionMode;

    out vec3 vColor;
    out vec3 vNormal;
    out vec3 vViewDir;
    out vec4 vMeta;
    out float vAppear;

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
      float kind  = aMeta.w;

      float appear = 0.0;
      float morph = 0.0;
      if (kind > 0.5) {
        float localT = (uStemProgress * 0.65 + uBloomProgress * 0.35 - delay * 0.45) / 0.55;
        appear = easeOutCubic(localT);
        morph = easeInOutCubic(localT);
      } else {
        float budAppear = easeOutCubic((uBudProgress - delay * 0.45) / 0.55);
        float bloomLocal = (uBloomProgress - delay * 0.52) / 0.48;
        appear = clamp(budAppear + easeOutCubic(bloomLocal) * 0.5, 0.0, 1.0);
        morph = easeInOutCubic(bloomLocal);
      }

      vec3 pos = mix(aBudPos, aTargetPos, morph);
      if (uReflectionMode > 0.5) {
        pos.y = -3.62 - pos.y * 0.36;
        pos.x += sin(pos.z * 3.5 + uTime * 2.0) * 0.06;
      }

      gl_Position = uViewProj * vec4(pos, 1.0);
      vColor = aColor;
      vNormal = aNormal;
      vViewDir = normalize(uCameraPos - pos);
      vMeta = aMeta;
      vAppear = appear;
    }
  `;

  Lotus.SILK_FRAGMENT_SHADER = `#version 300 es
    precision highp float;

    uniform float uReflectionMode;

    in vec3 vColor;
    in vec3 vNormal;
    in vec3 vViewDir;
    in vec4 vMeta;
    in float vAppear;

    out vec4 fragColor;

    void main() {
      float absU = vMeta.y;
      float vNorm = vMeta.z;
      float kind = vMeta.w;

      if (uReflectionMode > 0.5) {
        if (kind > 0.5) discard;
        float refAlpha = vAppear * 0.042 * (0.4 + 0.6 * vNorm);
        fragColor = vec4(vColor * 0.92, refAlpha);
        return;
      }

      if (kind > 0.5) {
        float padAlpha = vAppear * mix(0.22, 0.34, absU);
        fragColor = vec4(vColor * 0.72, padAlpha);
        return;
      }

      float facing = abs(dot(normalize(vNormal), normalize(vViewDir)));
      float fresnel = pow(1.0 - clamp(facing, 0.0, 1.0), 2.1);
      float edgeSilhouette = smoothstep(0.62, 1.0, absU) * 0.085;
      float tipFade = mix(0.65, 1.0, vNorm);
      float silkAlpha = vAppear * (0.042 + fresnel * 0.14 + edgeSilhouette) * tipFade;

      vec3 silkCol = vColor * (0.72 + fresnel * 0.55);
      fragColor = vec4(silkCol, clamp(silkAlpha, 0.0, 0.28));
    }
  `;

  Lotus.POND_VERTEX_SHADER = `#version 300 es
    precision highp float;
    layout(location = 0) in vec2 aXZ;
    uniform mat4 uViewProj;
    out vec2 vWorldXZ;
    void main() {
      vWorldXZ = aXZ;
      gl_Position = uViewProj * vec4(aXZ.x, -3.57, aXZ.y, 1.0);
    }
  `;

  Lotus.POND_FRAGMENT_SHADER = `#version 300 es
    precision highp float;
    uniform float uTime;
    uniform float uStemProgress;
    uniform vec4 uRipple; // worldX, worldZ, elapsed, strength

    in vec2 vWorldXZ;
    out vec4 fragColor;

    float causticPattern(vec2 p, float t) {
      vec2 i = p;
      float c = 0.0;
      float inten = 0.055;
      for (int n = 0; n < 3; n++) {
        float tn = t * (0.45 + float(n) * 0.12);
        i = p + vec2(cos(tn - i.x) + sin(tn + i.y), sin(tn - i.y) + cos(tn + i.x));
        c += 1.0 / max(length(vec2(p.x / (sin(i.x + tn) / inten), p.y / (cos(i.y + tn) / inten))), 0.15);
      }
      c /= 3.0;
      return pow(clamp(1.25 - c, 0.0, 1.0), 3.6);
    }

    void main() {
      float rad = length(vWorldXZ);
      float fade = exp(-rad * rad * 0.055) * smoothstep(0.05, 0.85, uStemProgress);
      if (fade < 0.005) discard;

      float caust = causticPattern(vWorldXZ * 0.55, uTime);
      vec3 waterBase = mix(vec3(0.02, 0.07, 0.09), vec3(0.09, 0.30, 0.28), caust);

      // Subtle rose reflection glow near center
      float centerMirror = exp(-rad * 0.58) * 0.075;
      waterBase += vec3(0.78, 0.34, 0.56) * centerMirror;

      // Interactive click ripple expanding across water surface
      float clickWave = 0.0;
      if (uRipple.z >= 0.0 && uRipple.z < 3.2) {
        float dClick = length(vWorldXZ - uRipple.xy);
        float front = uRipple.z * 2.4;
        float ring = exp(-pow(dClick - front, 2.0) * 14.0) * (1.0 - uRipple.z / 3.2);
        float ring2 = exp(-pow(dClick - front * 0.72, 2.0) * 18.0) * (1.0 - uRipple.z / 3.2) * 0.55;
        clickWave = (ring + ring2) * uRipple.w;
      }

      vec3 col = waterBase * fade + vec3(0.42, 0.92, 0.82) * clickWave;
      float alpha = clamp(fade * 0.52 + clickWave * 0.75, 0.0, 0.85);
      fragColor = vec4(col, alpha);
    }
  `;

  Lotus.STAR_VERTEX_SHADER = `#version 300 es
    precision highp float;

    layout(location = 0) in vec3 aPosition;
    layout(location = 1) in vec4 aMeta; // size, phase, brightness, kind (0=star, 1=pollen, 2=dewdrop)

    uniform mat4 uViewProj;
    uniform float uTime;
    uniform float uDpr;
    uniform float uBloomProgress;
    uniform float uStemProgress;

    out float vAlpha;
    out float vKind;

    void main() {
      vec3 pos = aPosition;
      float kind = aMeta.w;

      if (kind > 0.5 && kind < 1.5) {
        float cycle = fract((pos.y + 1.2 + uTime * 0.22 + aMeta.y * 0.3) / 4.6);
        pos.y = -1.1 + cycle * 4.6;
        pos.x += sin(uTime * 0.7 + aMeta.y) * 0.18;
        pos.z += cos(uTime * 0.6 + aMeta.y * 1.3) * 0.18;
      }

      vec4 clip = uViewProj * vec4(pos, 1.0);
      gl_Position = clip;
      float twinkle = 0.55 + 0.45 * sin(uTime * (kind > 0.5 ? 1.9 : 1.1) + aMeta.y);
      gl_PointSize = aMeta.x * uDpr * (10.5 / max(clip.w, 1.0));

      float vis = 1.0;
      if (kind > 1.5) {
        vis = smoothstep(0.35, 0.95, uStemProgress * 0.6 + uBloomProgress * 0.4);
      } else if (kind > 0.5) {
        vis = smoothstep(0.15, 0.85, uBloomProgress);
      }

      vAlpha = aMeta.z * twinkle * vis;
      vKind = kind;
    }
  `;

  Lotus.STAR_FRAGMENT_SHADER = `#version 300 es
    precision highp float;

    in float vAlpha;
    in float vKind;
    out vec4 fragColor;

    void main() {
      vec2 p = gl_PointCoord - 0.5;
      float d = length(p) * 2.0;
      if (d > 1.0) discard;

      float core = pow(1.0 - d, vKind > 1.5 ? 2.6 : (vKind > 0.5 ? 1.8 : 2.3));
      vec3 starCol = mix(vec3(0.78, 0.84, 1.0), vec3(1.0, 0.85, 0.94), 0.35);
      vec3 pollenCol = mix(vec3(1.0, 0.80, 0.40), vec3(1.0, 0.66, 0.84), 0.30);
      vec3 dewCol = vec3(0.86, 1.0, 0.96);

      vec3 col = vKind > 1.5 ? dewCol : (vKind > 0.5 ? pollenCol : starCol);
      fragColor = vec4(col * core * vAlpha, core * vAlpha);
    }
  `;

  Lotus.POST_QUAD_VERTEX_SHADER = `#version 300 es
    precision highp float;
    layout(location = 0) in vec2 aPos;
    out vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  Lotus.BLOOM_EXTRACT_FRAGMENT_SHADER = `#version 300 es
    precision highp float;
    uniform sampler2D uScene;
    in vec2 vUv;
    out vec4 fragColor;
    void main() {
      vec3 c = texture(uScene, vUv).rgb;
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float w = smoothstep(0.38, 1.05, lum);
      fragColor = vec4(c * w, 1.0);
    }
  `;

  Lotus.BLOOM_BLUR_FRAGMENT_SHADER = `#version 300 es
    precision highp float;
    uniform sampler2D uTex;
    uniform vec2 uDirection;
    in vec2 vUv;
    out vec4 fragColor;
    void main() {
      vec2 texel = 1.0 / vec2(textureSize(uTex, 0));
      vec2 stepUv = texel * uDirection;
      vec3 sum = texture(uTex, vUv).rgb * 0.227027;
      sum += texture(uTex, vUv + stepUv * 1.384615).rgb * 0.316216;
      sum += texture(uTex, vUv - stepUv * 1.384615).rgb * 0.316216;
      sum += texture(uTex, vUv + stepUv * 3.230769).rgb * 0.070270;
      sum += texture(uTex, vUv - stepUv * 3.230769).rgb * 0.070270;
      fragColor = vec4(sum, 1.0);
    }
  `;

  Lotus.COMPOSITE_FRAGMENT_SHADER = `#version 300 es
    precision highp float;
    uniform sampler2D uScene;
    uniform sampler2D uBloom;
    uniform sampler2D uDepth;
    uniform float uBloomStrength;
    uniform float uHeartGlow;
    uniform float uFocusDepth;
    uniform float uNear;
    uniform float uFar;
    uniform float uTime;
    uniform vec2 uParallax;

    in vec2 vUv;
    out vec4 fragColor;

    float linearizeDepth(float d) {
      float zNdc = d * 2.0 - 1.0;
      return (2.0 * uNear * uFar) / max(uFar + uNear - zNdc * (uFar - uNear), 1e-4);
    }

    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec3 sharp = texture(uScene, vUv).rgb;
      float rawDepth = texture(uDepth, vUv).r;

      // Optical Depth-of-Field bokeh blur on far background petals
      vec3 scene = sharp;
      if (rawDepth < 0.9998) {
        float linZ = linearizeDepth(rawDepth);
        float coc = smoothstep(1.3, 6.2, abs(linZ - uFocusDepth)) * 0.72;
        if (coc > 0.02) {
          vec2 texel = (1.0 / vec2(textureSize(uScene, 0))) * (1.8 * coc);
          vec3 blurSum = sharp;
          blurSum += texture(uScene, vUv + vec2( texel.x,  texel.y)).rgb;
          blurSum += texture(uScene, vUv + vec2(-texel.x,  texel.y)).rgb;
          blurSum += texture(uScene, vUv + vec2( texel.x, -texel.y)).rgb;
          blurSum += texture(uScene, vUv + vec2(-texel.x, -texel.y)).rgb;
          scene = mix(sharp, blurSum * 0.2, coc * 0.65);
        }
      }

      // Subtle edge chromatic dispersion on bloom
      vec2 fromCenter = vUv - 0.5;
      vec2 disp = fromCenter * 0.0022;
      vec3 bloom = vec3(
        texture(uBloom, vUv + disp).r,
        texture(uBloom, vUv).g,
        texture(uBloom, vUv - disp).b
      );

      vec2 center = vec2(0.5, 0.56) + uParallax * 0.025;
      float dist = length((vUv - center) * vec2(1.0, 1.15));
      vec3 aura = mix(vec3(0.95, 0.36, 0.62), vec3(1.0, 0.80, 0.40), 0.38)
        * exp(-dist * 5.2) * 0.10 * uHeartGlow;

      vec3 hdr = scene + bloom * uBloomStrength + aura;

      // ACES Filmic tone mapping preserves rich golden stamens without pastel washout
      vec3 col = acesFilm(hdr * 1.18);

      // Soft cinematic vignette & subtle micro film grain
      float vig = smoothstep(1.06, 0.30, length(fromCenter) * 1.24);
      col *= mix(0.75, 1.0, vig);
      col += (hash12(vUv * 800.0 + fract(uTime)) - 0.5) * 0.011;

      fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;
})(window);
