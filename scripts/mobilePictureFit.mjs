export const MIN_PICTURE_WIDTH = 150;
export const MIN_PICTURE_HEIGHT = 110;

/**
 * Only Provocative Reflex Battery in Empirical lens intentionally renders step cards
 * with no canvas or svg picture. Every other instrument and lens must show a live picture.
 */
export function isExpectedNoPicture(lens, tabId) {
  return lens === 'Empirical' && tabId === 'reflex_battery';
}

/**
 * @typedef {{ tag?: string; visible?: boolean; top: number; width: number; height: number }} PictureCandidate
 * @typedef {{
 *   pictureTop: number | null;
 *   pictureBottom: number | null;
 *   footerTop: number | null;
 *   commandBarTop?: number;
 *   pictureNote?: string;
 *   error?: string;
 * }} PictureFitResult
 */

/**
 * Evaluates whether the topmost visible canvas or svg larger than 150x110 in the active
 * tabpanel fits completely at or above the top of the footer navigation when scrolled to top,
 * and ensures any visible IntuitiveCommandBar sits below the picture rather than above it.
 * @param {{
 *   footerTop: number | null;
 *   candidates: PictureCandidate[];
 *   commandBarTop?: number | null;
 *   expectNoPicture?: boolean;
 * }} input
 * @returns {PictureFitResult}
 */
export function evaluateMobilePictureFit({
  footerTop,
  candidates,
  commandBarTop = null,
  expectNoPicture = false
}) {
  const safeFooterTop =
    typeof footerTop === 'number' && Number.isFinite(footerTop) ? Math.round(footerTop) : null;
  const safeCommandBarTop =
    typeof commandBarTop === 'number' && Number.isFinite(commandBarTop)
      ? Math.round(commandBarTop)
      : null;

  const list = Array.isArray(candidates) ? candidates : [];
  let topmost = null;
  for (const c of list) {
    if (
      !c ||
      c.visible === false ||
      typeof c.width !== 'number' ||
      typeof c.height !== 'number' ||
      typeof c.top !== 'number' ||
      c.width <= MIN_PICTURE_WIDTH ||
      c.height <= MIN_PICTURE_HEIGHT
    ) {
      continue;
    }
    if (!topmost || c.top < topmost.top) {
      topmost = c;
    }
  }

  if (!topmost) {
    if (expectNoPicture) {
      return {
        pictureTop: null,
        pictureBottom: null,
        footerTop: safeFooterTop,
        pictureNote: 'expected_no_picture'
      };
    }
    return {
      pictureTop: null,
      pictureBottom: null,
      footerTop: safeFooterTop,
      error: 'no_picture_found'
    };
  }

  const pictureTop = Math.round(topmost.top);
  const pictureBottom = Math.round(topmost.top + topmost.height);
  const errors = [];

  if (safeCommandBarTop !== null && safeCommandBarTop < pictureTop) {
    errors.push(`command_bar_above_picture(${safeCommandBarTop}<${pictureTop})`);
  }

  if (safeFooterTop === null) {
    errors.push('no_footer_nav');
  } else if (pictureBottom > safeFooterTop) {
    errors.push(`picture_overflows_footer(${pictureBottom}>${safeFooterTop})`);
  }

  /** @type {PictureFitResult} */
  const result = {
    pictureTop,
    pictureBottom,
    footerTop: safeFooterTop
  };
  if (safeCommandBarTop !== null) {
    result.commandBarTop = safeCommandBarTop;
  }
  if (errors.length > 0) {
    result.error = errors.join('; ');
  }
  return result;
}
