import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readCanonical, readDescription, readTitle } from './page';

const MARKER = 'SECRET BODY SENTENCE 7f3a';

/** A small HTML fixture in its own jsdom document. */
function page(head: string, title = '', body = `<p>${MARKER}</p><input value="${MARKER}">`): Document {
  const doc = document.implementation.createHTMLDocument(title);
  doc.head.insertAdjacentHTML('beforeend', head);
  doc.body.innerHTML = body;
  return doc;
}

describe('readTitle (R-14)', () => {
  test('og:title wins over document.title; whitespace collapsed, trimmed, cut to 1000', () => {
    expect(readTitle({ afterNavigation: false }, page('<meta property="og:title" content="  The\n  post  ">', 'Doc title'))).toBe('The post');
    expect(readTitle({ afterNavigation: false }, page('', '  A \t doc   title '))).toBe('A doc title');
    const long = readTitle({ afterNavigation: false }, page(`<meta property="og:title" content="${'x'.repeat(1500)}">`));
    expect(long).toHaveLength(1000);
  });

  test('after navigation only document.title, even with og:title present', () => {
    const doc = page('<meta property="og:title" content="First page">', 'Second page');
    expect(readTitle({ afterNavigation: true }, doc)).toBe('Second page');
  });

  test('an empty og:title falls back to document.title', () => {
    expect(readTitle({ afterNavigation: false }, page('<meta property="og:title" content="  ">', 'Doc'))).toBe('Doc');
  });

  test('no og:title and empty document.title → null', () => {
    expect(readTitle({ afterNavigation: false }, page('', '   '))).toBeNull();
    expect(readTitle({ afterNavigation: true }, page('<meta property="og:title" content="Only og">', ''))).toBeNull();
  });
});

describe('readDescription (R-15)', () => {
  test('og:description, else meta[name=description], trimmed and cut to 5000', () => {
    const both = page('<meta name="description" content="Plain"><meta property="og:description" content="  OG  ">');
    expect(readDescription({ afterNavigation: false }, both)).toBe('OG');
    expect(readDescription({ afterNavigation: false }, page('<meta name="description" content=" Plain ">'))).toBe('Plain');
    const long = page(`<meta name="description" content="${'y'.repeat(6000)}">`);
    expect(readDescription({ afterNavigation: false }, long)).toHaveLength(5000);
  });

  test('empty → omitted; after navigation → omitted', () => {
    expect(readDescription({ afterNavigation: false }, page('<meta name="description" content="   ">'))).toBeUndefined();
    expect(readDescription({ afterNavigation: false }, page(''))).toBeUndefined();
    expect(readDescription({ afterNavigation: true }, page('<meta property="og:description" content="OG">'))).toBeUndefined();
  });
});

describe('readCanonical (R-13)', () => {
  test('the raw href of link[rel=canonical], null if none', () => {
    expect(readCanonical(page('<link rel="canonical" href="https://ex.com/a">'))).toBe('https://ex.com/a');
    // Raw attribute, not the resolved URL: a relative canonical stays relative and is ignored later.
    expect(readCanonical(page('<link rel="canonical" href="/a">'))).toBe('/a');
    expect(readCanonical(page(''))).toBeNull();
  });
});

describe('reads nothing else from the page (R-16)', () => {
  test('no reader result contains the body text', () => {
    const doc = page(
      '<meta property="og:title" content="T"><meta name="description" content="D"><link rel="canonical" href="https://ex.com/a">',
      'Title',
    );
    const results = [
      readTitle({ afterNavigation: false }, doc),
      readTitle({ afterNavigation: true }, doc),
      readDescription({ afterNavigation: false }, doc),
      readCanonical(doc),
    ];
    for (const r of results) expect(String(r)).not.toContain(MARKER);
    // Meta tags in the body are not read either.
    const bodyOnly = page('', '', `<meta property="og:title" content="${MARKER}"><meta name="description" content="${MARKER}">`);
    expect(readTitle({ afterNavigation: false }, bodyOnly)).toBeNull();
    expect(readDescription({ afterNavigation: false }, bodyOnly)).toBeUndefined();
  });

  test('the article code uses no API that reads page text, form values or pixels', () => {
    const forbidden = ['textContent', 'innerText', 'innerHTML', 'outerHTML', 'getSelection', 'toDataURL', 'captureVisibleTab', '.value'];
    const root = process.cwd();
    for (const file of ['lib/webpage/page.ts', 'lib/articleCapture.ts', 'entrypoints/article.content.ts']) {
      const source = readFileSync(join(root, file), 'utf-8');
      for (const word of forbidden) expect(source, `${file} uses ${word}`).not.toContain(word);
    }
  });
});
