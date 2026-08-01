// Tests for the Electron-based PDF generation adapter.
// These tests run in plain Node/jest — no real Electron runtime required.
const { toElectronOptions, generatePdf } = require('./electronPdf');

/**
 * Build a fake `electron` module with a BrowserWindow that records interactions.
 * `overrides` lets a test force loadURL/printToPDF behavior.
 */
function makeFakeElectron(overrides = {}) {
  const calls = { created: [], loadedUrls: [], printOptions: [], destroyed: [] };
  const webContents = {
    loadURL: overrides.loadURL || (async (url) => { calls.loadedUrls.push(url); }),
    printToPDF:
      overrides.printToPDF ||
      (async (opts) => {
        calls.printOptions.push(opts);
        return Buffer.from('%PDF-1.4 FAKE');
      })
  };
  class BrowserWindow {
    constructor(pref) {
      this.pref = pref;
      this.webContents = webContents;
      calls.created.push(pref);
    }
    async loadURL(url) {
      return webContents.loadURL(url);
    }
    destroy() {
      calls.destroyed.push(this);
    }
  }
  return { BrowserWindow, _calls: calls, _webContents: webContents };
}

describe('generatePdf', () => {
  test('returns the buffer produced by webContents.printToPDF', async () => {
    const fake = makeFakeElectron();
    const result = await generatePdf('<h1>hi</h1>', { format: 'A4' }, fake);
    expect(result).toEqual(Buffer.from('%PDF-1.4 FAKE'));
  });

  test('creates an offscreen (show:false) BrowserWindow', async () => {
    const fake = makeFakeElectron();
    await generatePdf('<p>x</p>', {}, fake);
    expect(fake._calls.created).toHaveLength(1);
    expect(fake._calls.created[0]).toMatchObject({ show: false });
  });

  test('loads the HTML into the window via a data URL', async () => {
    const fake = makeFakeElectron();
    await generatePdf('<p>hello world</p>', {}, fake);
    expect(fake._calls.loadedUrls).toHaveLength(1);
    const url = fake._calls.loadedUrls[0];
    expect(url.startsWith('data:text/html;base64,')).toBe(true);
    const decoded = Buffer.from(url.split(',')[1], 'base64').toString('utf8');
    expect(decoded).toContain('hello world');
  });

  test('passes Electron-mapped options to printToPDF', async () => {
    const fake = makeFakeElectron();
    await generatePdf('<p>x</p>', { format: 'A4', printBackground: true }, fake);
    expect(fake._calls.printOptions[0]).toEqual({ pageSize: 'A4', printBackground: true });
  });

  test('destroys the window after a successful render', async () => {
    const fake = makeFakeElectron();
    await generatePdf('<p>x</p>', {}, fake);
    expect(fake._calls.destroyed).toHaveLength(1);
  });

  test('destroys the window and rethrows when printToPDF fails', async () => {
    const fake = makeFakeElectron({
      printToPDF: async () => {
        throw new Error('printer on fire');
      }
    });
    await expect(generatePdf('<p>x</p>', {}, fake)).rejects.toThrow('printer on fire');
    expect(fake._calls.destroyed).toHaveLength(1);
  });
});

describe('toElectronOptions', () => {
  test('maps format "A4" to pageSize "A4"', () => {
    expect(toElectronOptions({ format: 'A4' })).toMatchObject({ pageSize: 'A4' });
  });

  test('converts px-string margins to inches (printToPDF margins are in inches)', () => {
    const mapped = toElectronOptions({
      margin: { top: '50px', right: '50px', bottom: '50px', left: '50px' }
    });
    // printToPDF's margins object has NO marginType field
    expect(mapped.margins).not.toHaveProperty('marginType');
    expect(mapped.margins.top).toBeCloseTo(50 / 96, 5);
    expect(mapped.margins.bottom).toBeCloseTo(50 / 96, 5);
    expect(mapped.margins.left).toBeCloseTo(50 / 96, 5);
    expect(mapped.margins.right).toBeCloseTo(50 / 96, 5);
  });

  test('converts mm, cm, and in margin strings to inches', () => {
    expect(toElectronOptions({ margin: { top: '25mm' } }).margins.top).toBeCloseTo(25 / 25.4, 5);
    expect(toElectronOptions({ margin: { top: '2.5cm' } }).margins.top).toBeCloseTo(2.5 / 2.54, 5);
    expect(toElectronOptions({ margin: { top: '1in' } }).margins.top).toBeCloseTo(1, 5);
  });

  test('treats bare numeric margin values as inches', () => {
    expect(toElectronOptions({ margin: { top: 1 } }).margins.top).toBeCloseTo(1, 5);
  });

  test('does not set marginType (printToPDF does not use it)', () => {
    const mapped = toElectronOptions({ margin: { top: '1in', bottom: '1in' } });
    expect(mapped.margins).not.toHaveProperty('marginType');
  });

  test('does not set margins when no margin option is given', () => {
    expect(toElectronOptions({ format: 'A4' })).not.toHaveProperty('margins');
  });

  test('passes through printBackground and preferCSSPageSize', () => {
    const mapped = toElectronOptions({
      printBackground: true,
      preferCSSPageSize: true
    });
    expect(mapped.printBackground).toBe(true);
    expect(mapped.preferCSSPageSize).toBe(true);
  });

  test('regression: default 50px margins map to sub-inch values that fit A4', () => {
    // The renderer's default margin is 50px on all sides. These must convert
    // to inch values well within an A4 page (8.27in x 11.69in), otherwise
    // printToPDF rejects with "margins must be less than or equal to pageSize".
    const mapped = toElectronOptions({
      format: 'A4',
      margin: { top: '50px', right: '50px', bottom: '50px', left: '50px' }
    });
    expect(mapped.margins.top).toBeLessThan(11.69);
    expect(mapped.margins.bottom).toBeLessThan(11.69);
    expect(mapped.margins.left).toBeLessThan(8.27);
    expect(mapped.margins.right).toBeLessThan(8.27);
  });

  test('regression (integration): real generatePdf sends valid inch margins to printToPDF', async () => {
    // End-to-end through the real adapter (only Electron is faked): the default
    // renderer options must reach printToPDF as inch-based margins without a
    // marginType field. This guards the full render->generatePdf->map chain.
    const fake = makeFakeElectron();
    await generatePdf(
      '<p>hello</p>',
      {
        format: 'A4',
        margin: { top: '50px', right: '50px', bottom: '50px', left: '50px' },
        printBackground: true,
        preferCSSPageSize: true
      },
      fake
    );
    const opts = fake._calls.printOptions[0];
    expect(opts).not.toHaveProperty('margins.marginType');
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(opts.margins[side]).toBeCloseTo(50 / 96, 10);
    }
    expect(opts.pageSize).toBe('A4');
  });
});
