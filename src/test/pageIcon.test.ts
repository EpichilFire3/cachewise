import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// Spec Behaviour 5: the page head carries an icon written inline as an SVG data address, five bands
// in the heat ramp's colours; no image file is requested for it. The page is index.html at the repo
// root, read as text. A data address cannot read the stylesheet's custom properties, so the bands'
// colours are the ramp's hex values (Ruling 12).

const page = readRepoFile('../../index.html');

function iconHrefs(): string[] {
  return [...page.matchAll(/<link\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((tag) => (/\srel=["']([^"']*)["']/i.exec(tag)?.[1] ?? '').toLowerCase().split(/\s+/).includes('icon'))
    .map((tag) => {
      const href = /\shref=(?:"([^"]*)"|'([^']*)')/i.exec(tag);
      return href?.[1] ?? href?.[2] ?? '';
    });
}

function decoded(href: string): string {
  const comma = href.indexOf(',');
  const head = href.slice(0, comma);
  const data = href.slice(comma + 1);
  return head.endsWith(';base64') ? Buffer.from(data, 'base64').toString('utf8') : decodeURIComponent(data);
}

describe('page head', () => {
  it('holds one icon link whose address begins with data:image/svg+xml', () => {
    expect(iconHrefs().map((href) => href.slice(0, 'data:image/svg+xml'.length))).toEqual(['data:image/svg+xml']);
  });

  it('draws the icon in the five heat ramp colours', () => {
    const svg = iconHrefs().map(decoded).join(' ').toLowerCase();

    expect(['#2b2a6b', '#7a2a8f', '#c43a6e', '#ec7a2c', '#f6c443'].filter((colour) => !svg.includes(colour))).toEqual([]);
  });
});
