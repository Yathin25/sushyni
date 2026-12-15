/**
 * Shelf-packed high-DPI 2D Canvas texture atlas for all 117 "I love you" phrases.
 * Produces crisp white anti-aliased glyphs with subtle bloom halo and mipmapped UVs.
 */
(function (global) {
  "use strict";
  const Lotus = (global.Lotus = global.Lotus || {});

  const ATLAS_SIZE = 2048;
  const FONT_SIZE = 32;
  const ROW_HEIGHT = 60;
  const PAD_X = 14;
  const PAD_Y = 10;

  const FONT_STACK =
    '500 32px "Inter", "SF Pro Display", "Segoe UI", "Noto Sans", ' +
    '"Hiragino Sans", "PingFang SC", "Apple SD Gothic Neo", ' +
    '"Kohinoor Devanagari", "Geeza Pro", system-ui, sans-serif';

  /**
   * Build the canvas atlas and return { canvas, entries } where each entry maps
   * a language index to its normalized UV rectangle and aspect ratio.
   */
  Lotus.createTextAtlas = function createTextAtlas(languages) {
    const canvas = document.createElement("canvas");
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_SIZE;

    const ctx = canvas.getContext("2d", { alpha: true });
    ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
    ctx.font = FONT_STACK;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    const entries = [];
    let cursorX = PAD_X;
    let cursorY = PAD_Y;

    for (let i = 0; i < languages.length; i++) {
      const item = languages[i];
      const metrics = ctx.measureText(item.text);

      // Account for glyphs whose overhangs exceed nominal advance width (e.g., Indic/Arabic/cursive)
      const leftExtent = Math.max(0, metrics.actualBoundingBoxLeft || 0);
      const rightExtent = Math.max(metrics.width, metrics.actualBoundingBoxRight || metrics.width);
      const textWidth = Math.ceil(leftExtent + rightExtent);
      const cellW = Math.min(ATLAS_SIZE - PAD_X * 2, textWidth + PAD_X * 2);
      const cellH = ROW_HEIGHT;

      if (cursorX + cellW + PAD_X > ATLAS_SIZE) {
        cursorX = PAD_X;
        cursorY += ROW_HEIGHT + 6;
      }

      if (cursorY + cellH > ATLAS_SIZE) {
        // Fallback safety in case an unexpected system font is very wide
        break;
      }

      const drawX = cursorX + PAD_X + leftExtent;
      const drawY = cursorY + cellH * 0.5;

      // Soft outer glow pass for luminous calligraphic presence
      ctx.save();
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "rgba(255, 255, 255, 0.55)";
      ctx.shadowBlur = 6;
      ctx.fillText(item.text, drawX, drawY);
      ctx.restore();

      // Crisp core glyph pass
      ctx.fillStyle = "#ffffff";
      ctx.fillText(item.text, drawX, drawY);

      const u0 = cursorX / ATLAS_SIZE;
      const v0 = cursorY / ATLAS_SIZE;
      const u1 = (cursorX + cellW) / ATLAS_SIZE;
      const v1 = (cursorY + cellH) / ATLAS_SIZE;

      entries.push({
        index: i,
        lang: item.lang,
        text: item.text,
        script: item.script,
        uvRect: [u0, v0, u1, v1],
        aspect: cellW / cellH,
      });

      cursorX += cellW + 8;
    }

    function packCustomSprite(text, fontSpec, rowH, glowColor) {
      ctx.font = fontSpec;
      const metrics = ctx.measureText(text);
      const leftExtent = Math.max(0, metrics.actualBoundingBoxLeft || 0);
      const rightExtent = Math.max(metrics.width, metrics.actualBoundingBoxRight || metrics.width);
      const textWidth = Math.ceil(leftExtent + rightExtent);
      const padX = 28;
      const cellW = Math.min(ATLAS_SIZE - padX * 2, textWidth + padX * 2);

      cursorX = PAD_X;
      cursorY += ROW_HEIGHT + 16;
      if (cursorY + rowH > ATLAS_SIZE) return null;

      const drawX = cursorX + padX + leftExtent;
      const drawY = cursorY + rowH * 0.52;

      ctx.save();
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = glowColor || "rgba(130, 240, 215, 0.78)";
      ctx.shadowBlur = 14;
      ctx.fillText(text, drawX, drawY);
      ctx.restore();

      // Subtle pearl-champagne gradient inside the sprite for luminous depth
      const grad = ctx.createLinearGradient(drawX, drawY - rowH * 0.35, drawX, drawY + rowH * 0.35);
      grad.addColorStop(0.0, "#ffffff");
      grad.addColorStop(0.55, "#f5fffb");
      grad.addColorStop(1.0, "#d8f8ee");
      ctx.fillStyle = grad;
      ctx.fillText(text, drawX, drawY);

      const u0 = cursorX / ATLAS_SIZE;
      const v0 = cursorY / ATLAS_SIZE;
      const u1 = (cursorX + cellW) / ATLAS_SIZE;
      const v1 = (cursorY + rowH) / ATLAS_SIZE;
      cursorY += rowH - ROW_HEIGHT;

      return {
        index: -1,
        lang: "Monogram",
        text,
        script: "Soft Launch",
        uvRect: [u0, v0, u1, v1],
        aspect: cellW / rowH,
      };
    }

    const monogramEntry = packCustomSprite(
      "S.1.22",
      'italic 500 58px "Georgia", "Times New Roman", serif',
      94,
      "rgba(130, 240, 215, 0.8)"
    );

    return {
      canvas,
      entries,
      monogramEntry,
      size: ATLAS_SIZE,
      fontSize: FONT_SIZE,
    };
  };
})(window);
