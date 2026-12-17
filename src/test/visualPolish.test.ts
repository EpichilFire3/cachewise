import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolve, rootVars, unconditional } from './theme';

// Spec Behaviour 54 (Addendum 2): one sans-serif type scale (one body size, at most three heading
// sizes); numeric columns right-aligned with tabular figures; tables with a distinct header row and
// row separators; no new UI dependency, runtime or build-time (no CSS framework, component library,
// font package or toolchain). The stylesheet and the manifest are read as files, the contracts the
// bundle names for this criterion.

const css = readFileSync(fileURLToPath(new URL('../ui/styles.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const SCALE = ['0.875rem', '1rem', '1.125rem', '1.5rem', '2.25rem'];

describe('styles', () => {
  it('declares a sans-serif font family', () => {
    expect(css).toMatch(/font-family\s*:[^;}]*sans-serif/);
  });

  // ui-revision Behaviour 3 supersedes Ruling 10: the scale is body 1rem, small 0.875rem, h3 1.125rem,
  // h2 1.5rem and h1 2.25rem, five sizes. A var() is read through the root rule before counting.
  it('uses at most five font sizes, each on the scale', () => {
    const vars = rootVars(unconditional);
    const sizes = new Set(
      [...css.matchAll(/font-size\s*:\s*([^;}]+)/g)]
        .map((m) => resolve((m[1] ?? '').trim(), vars).trim())
        .filter((v) => !['inherit', 'initial', 'unset'].includes(v)),
    );

    expect({ count: sizes.size <= 5, offScale: [...sizes].filter((v) => !SCALE.includes(v)) }).toEqual({ count: true, offScale: [] });
  });

  it('declares tabular figures', () => {
    expect(css).toMatch(/font-variant-numeric\s*:[^;}]*tabular-nums|font-feature-settings\s*:[^;}]*["']tnum["']/);
  });

  it('right-aligns a column', () => {
    expect(css).toMatch(/text-align\s*:\s*right/);
  });

  it('styles the table header cells', () => {
    expect(css).toMatch(/(^|[^\w-])th(ead)?\b[^{}]*\{/m);
  });

  it('separates table rows with a border', () => {
    expect(css).toMatch(/(^|[^\w-])(td|tr)\b[^{}]*\{[^}]*border/m);
  });
});

interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')) as Manifest;

// The kinds Behaviour 54 rules out, by their common packages. The base manifest's own list is not in
// the bundle, so this is a denylist, not a comparison (partial row in the ledger).
const UI_PACKAGES =
  /^(tailwindcss|@tailwindcss\/|bootstrap|react-bootstrap|bulma|daisyui|@mui\/|@material-ui\/|@chakra-ui\/|antd|@ant-design\/|@radix-ui\/|@headlessui\/|@mantine\/|primereact|semantic-ui|styled-components|@emotion\/|@stitches\/|@vanilla-extract\/|unocss|@unocss\/|@fontsource|@fontsource-variable\/|typeface-|sass|less|stylus)/;

describe('package manifest', () => {
  it('adds no CSS framework, component library or font package', () => {
    const names = [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})];

    expect(names.filter((name) => UI_PACKAGES.test(name))).toEqual([]);
  });
});
