import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// ui-revision Behaviour 3 (ticket #48): "no request leaves 127.0.0.1", and the technical constraint that
// rules out "any request to a font or icon service". The page index.html and both stylesheets are read as
// files: no tag of the page loads from another server, and no url() or @import of a stylesheet points at
// one. A url that starts with http:, https: or // is another server's.

const REMOTE = /^(https?:)?\/\//i;

function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('local assets', () => {
  it('loads no script, stylesheet, font or image from another server in index.html', () => {
    const page = readRepoFile('../../index.html').replace(/<!--[\s\S]*?-->/g, '');
    const refs = [...page.matchAll(/<(?:link|script|img|iframe|source)\b[^>]*>/gi)].flatMap((m) =>
      [...m[0].matchAll(/\s(?:src|href)\s*=\s*["']([^"']*)["']/gi)].map((r) => r[1] ?? ''),
    );

    expect(refs.filter((u) => REMOTE.test(u.trim()))).toEqual([]);
  });

  it('points no url() of the stylesheets at another server', () => {
    const sheets = [withoutComments(readRepoFile('../ui/styles.css')), withoutComments(readRepoFile('../ui/shell.css'))];
    const urls = sheets.flatMap((text) => [...text.matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/g)].map((m) => m[1] ?? ''));

    expect({ imports: sheets.some((text) => /@import/i.test(text)), remote: urls.filter((u) => REMOTE.test(u.trim())) }).toEqual({
      imports: false,
      remote: [],
    });
  });
});
