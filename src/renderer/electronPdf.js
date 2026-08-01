// Electron-based PDF generation adapter.
//
// Replaces the former html-pdf-node/puppeteer dependency by using the
// Chromium that Electron already ships, via BrowserWindow + webContents.printToPDF.
//
// The pure option mapping (`toElectronOptions`) and the dependency-injected
// `generatePdf` are split so both can be unit-tested without a real Electron
// runtime.

/**
 * Map the renderer's PDF options to Electron's `webContents.printToPDF` options.
 *
 * NOTE: `printToPDF` margins are measured in **inches** and use a different shape
 * than `contents.print()`. There is NO `marginType` field — just `top/bottom/
 * left/right` as inch numbers. (The Electron `.d.ts` `Margins` interface is
 * shared with `print()` and misleadingly documents pixels + marginType.)
 *
 * Renderer options (puppeteer/html-pdf-node style):
 *   - format: 'A4' | 'Letter' | ...
 *   - margin: { top, right, bottom, left } — strings with units ('50px',
 *     '25mm', '2.5cm', '1in') or bare numbers (treated as inches)
 *   - printBackground: boolean
 *   - preferCSSPageSize: boolean
 *
 * Electron options:
 *   - pageSize: 'A4' | 'Letter' | ...
 *   - margins: { top, right, bottom, left } (numbers, inches)
 *   - printBackground, preferCSSPageSize: passthrough
 *
 * @param {object} options - renderer options
 * @returns {object} Electron PrintToPDFOptions
 */

// Length-unit -> inches conversion table (CSS px = 1/96 in).
const UNIT_TO_INCHES = { px: 1 / 96, in: 1, mm: 1 / 25.4, cm: 1 / 2.54 };

/**
 * Convert a CSS length value to inches.
 * - number  -> inches (printToPDF's native unit)
 * - '50px'  -> 50/96
 * - '25mm'  -> 25/25.4
 * - '2.5cm' -> 2.5/2.54
 * - '1in'   -> 1
 * - '1'     -> 1 (unitless string = inches)
 * @param {number|string} value
 * @returns {number} inches
 */
function toInches(value) {
  if (typeof value === 'number') {
    return value;
  }
  const match = String(value).trim().match(/^([\d.]+)\s*(px|in|mm|cm)?$/);
  if (!match) {
    return parseFloat(value);
  }
  const n = parseFloat(match[1]);
  const factor = UNIT_TO_INCHES[match[2] || 'in'];
  return n * factor;
}

function toElectronOptions(options = {}) {
  const out = {};

  if (options.format) {
    out.pageSize = options.format;
  }

  if (options.margin) {
    const m = options.margin;
    const margins = {};
    let any = false;
    for (const side of ['top', 'right', 'bottom', 'left']) {
      if (m[side] !== undefined) {
        margins[side] = toInches(m[side]);
        any = true;
      }
    }
    if (any) {
      // No marginType: printToPDF margins are { top, bottom, left, right } in inches.
      out.margins = margins;
    }
  }

  if (options.printBackground !== undefined) {
    out.printBackground = options.printBackground;
  }
  if (options.preferCSSPageSize !== undefined) {
    out.preferCSSPageSize = options.preferCSSPageSize;
  }

  return out;
}

/**
 * Render an HTML string to a PDF buffer using Electron's bundled Chromium.
 *
 * `electron` is injectable so the function is unit-testable without a real
 * Electron runtime; in production it defaults to `require('electron')`.
 *
 * @param {string} html - full or partial HTML document
 * @param {object} options - renderer options (see toElectronOptions)
 * @param {object} [electron] - injected electron module (for testing)
 * @returns {Promise<Buffer>} PDF bytes
 */
async function generatePdf(html, options, electron = require('electron')) {
  const { BrowserWindow } = electron;
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true }
  });
  try {
    // Base64 data URL avoids URL-length and encoding pitfalls for large HTML.
    const url = 'data:text/html;base64,' + Buffer.from(html, 'utf8').toString('base64');
    await win.loadURL(url);
    const buffer = await win.webContents.printToPDF(toElectronOptions(options));
    return Buffer.from(buffer);
  } finally {
    win.destroy();
  }
}

module.exports = { toElectronOptions, generatePdf };
