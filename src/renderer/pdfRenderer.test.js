// Tests for PDFRenderer — use an injected fake PDF generator so no real
// Electron runtime is needed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const PDFRenderer = require('./pdfRenderer');

const { generatePdf: electronGeneratePdf } = require('./electronPdf');

function tmpOutputPath(name = 'out.pdf') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md2pdf-'));
  return path.join(dir, name);
}

describe('PDFRenderer construction', () => {
  test('uses the Electron generatePdf adapter by default when no deps given', () => {
    const renderer = new PDFRenderer();
    expect(renderer.generatePdf).toBe(electronGeneratePdf);
  });

  test('uses an injected generatePdf when provided', () => {
    const custom = async () => Buffer.from('x');
    const renderer = new PDFRenderer({}, { generatePdf: custom });
    expect(renderer.generatePdf).toBe(custom);
  });
});

describe('PDFRenderer.render', () => {
  test('calls the injected generator with styled HTML and writes its buffer to disk', async () => {
    const calls = [];
    const fakeGenerate = async (html, options) => {
      calls.push({ html, options });
      return Buffer.from('%PDF-1.4 RENDERED');
    };
    const renderer = new PDFRenderer({}, { generatePdf: fakeGenerate });
    const out = tmpOutputPath('doc.pdf');

    await renderer.render('<p>hello</p>', out);

    // generator was called once, with the html wrapped/styled and merged options
    expect(calls).toHaveLength(1);
    expect(calls[0].html).toContain('<p>hello</p>');
    expect(calls[0].options).toMatchObject({ format: 'A4', printBackground: true });

    // the buffer the generator returned was written verbatim to the output path
    expect(fs.readFileSync(out)).toEqual(Buffer.from('%PDF-1.4 RENDERED'));
  });

  test('merges customOptions over the renderer defaults when calling the generator', async () => {
    const calls = [];
    const fakeGenerate = async (html, options) => {
      calls.push(options);
      return Buffer.from('pdf');
    };
    const renderer = new PDFRenderer({}, { generatePdf: fakeGenerate });
    const out = tmpOutputPath();

    await renderer.render('<p>x</p>', out, { format: 'Letter', landscape: true });

    expect(calls[0]).toMatchObject({ format: 'Letter', landscape: true, printBackground: true });
  });

  test('creates a nested output directory when it does not exist', async () => {
    const fakeGenerate = async () => Buffer.from('pdf');
    const renderer = new PDFRenderer({}, { generatePdf: fakeGenerate });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md2pdf-'));
    const nested = path.join(dir, 'a', 'b', 'c', 'deep.pdf');

    await renderer.render('<p>x</p>', nested);

    expect(fs.existsSync(nested)).toBe(true);
  });

  test('wraps errors thrown by the generator with a descriptive message', async () => {
    const boom = async () => { throw new Error('boom'); };
    const renderer = new PDFRenderer({}, { generatePdf: boom });
    const out = tmpOutputPath();

    await expect(renderer.render('<p>x</p>', out)).rejects.toThrow('Failed to render PDF: boom');
  });
});
