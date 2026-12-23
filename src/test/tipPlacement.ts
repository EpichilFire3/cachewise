import { readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ESTree, parseSync } from 'vite';

// Where a working list can land, read from the source of src/ui rather than from a drawn page, so a branch no test
// draws (an unpriced warning, an empty state) is read too (bug #89). In Accessible a Tip, and the WorkingList it
// prints, puts a definition list where it stands unless a collector above it (Sentence, WithWorkings, TipRow) moves
// the list after the element that holds it; HTML allows no list inside an element whose content is phrasing alone.
// Each top-level declaration of a file is a unit. A unit places what it renders: a JSX element, or a name that holds
// JSX (a component, a constant, or a local such as LiveCard's lastTokens). A unit that places a list outside any
// collector and outside any phrasing element passes the list on to wherever it is placed itself. A unit that every
// placement puts under a collector is collected wherever it is used, so what it does inside is safe. JSX passed as a
// prop is read as if it stood among the receiving component's children. Not read: JSX a function call returns.

/** Host elements whose content is phrasing alone (summary and headings also take headings), as JSX writes them; workingsOutsideParagraphs.test.ts reads the same list. */
export const PHRASING_ONLY: ReadonlySet<string> = new Set(['p', 'span', 'small', 'strong', 'em', 'b', 'i', 'code', 'time', 'label', 'button', 'summary', 'legend', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/** Components whose children's workings print after them, in lib/workingStore.ts's context. */
const COLLECTORS = new Set(['components/Sentence.tsx#Sentence', 'components/WithWorkings.tsx#WithWorkings', 'components/TipRow.tsx#TipRow']);

/** What puts a list where it stands: a figure, the list itself, and a collector, whose list follows its children. */
const LISTS = new Set(['components/Tip.tsx#Tip', 'components/WorkingList.tsx#WorkingList', ...COLLECTORS]);

/** A list placed inside phrasing content with no collector above it. */
export interface Misplaced {
  /** Relative to src/ui. */
  file: string;
  line: number;
  /** The name placed, as written. */
  what: string;
  /** The nearest phrasing element above it. */
  inside: string;
}

/** One element or fragment above a placement, nearest last. */
type Above = { host: string } | { unit: string };

interface Placement {
  /** The unit placed, as file#name. */
  target: string;
  what: string;
  at: number;
  above: Above[];
}

interface Unit {
  key: string;
  file: string;
  source: string;
  placements: Placement[];
}

/** A field of a parsed node is a node when it is an object with a string type: every node of the tree parseSync returns carries one, and nothing else in it does. */
const isNode = (value: unknown): value is ESTree.Node => typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';

/** Every node held in a field of the node, with the field's name, whatever its type; read from the parsed object itself. */
function childrenOf(node: ESTree.Node): [string, ESTree.Node][] {
  const fields: [string, unknown][] = Object.entries(node);
  return fields.flatMap(([key, value]): [string, ESTree.Node][] =>
    Array.isArray(value) ? value.filter(isNode).map((child): [string, ESTree.Node] => [key, child]) : isNode(value) ? [[key, value]] : [],
  );
}

/** The slots whose value is what the expression renders, so a bare name there is placed, not merely read. */
const RENDERED: Record<string, string[]> = {
  JSXExpressionContainer: ['expression'],
  ConditionalExpression: ['consequent', 'alternate'],
  LogicalExpression: ['left', 'right'],
  ParenthesizedExpression: ['expression'],
  ReturnStatement: ['argument'],
  ArrowFunctionExpression: ['body'],
  ArrayExpression: ['elements'],
};

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** Whether JSX is reachable from the node without entering a function. */
function holdsJsx(node: ESTree.Node): boolean {
  if (node.type === 'JSXElement' || node.type === 'JSXFragment') return true;
  if (FUNCTIONS.has(node.type)) return false;
  return childrenOf(node).some(([, child]) => holdsJsx(child));
}

/** The file an import names, relative to src/ui, or null for a package; a planted source may import a file it does not hold. */
function importedFile(from: string, spec: string, files: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  return [base, `${base}.ts`].find((path) => files.has(path)) ?? `${base}.tsx`;
}

/** The units of one file, each with what it places. */
function unitsOf(file: string, source: string, files: Set<string>): Unit[] {
  const { program, errors } = parseSync(file, source, { lang: file.endsWith('.tsx') ? 'tsx' : 'ts' });
  if (errors.length > 0) throw new Error(`${file} does not parse: ${errors.map((e) => e.message).join('; ')}`);
  const names = new Map<string, string>();
  const declared: [string, ESTree.Node][] = [];
  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      const target = importedFile(file, statement.source.value, files);
      for (const spec of statement.specifiers) {
        // An imported name is an identifier, or a string such as `import { 'a-b' as c }`; a namespace or default import is read as the default.
        const imported = spec.type !== 'ImportSpecifier' ? 'default' : spec.imported.type === 'Literal' ? spec.imported.value : spec.imported.name;
        if (target) names.set(spec.local.name, `${target}#${imported}`);
      }
      continue;
    }
    const declaration = statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration' ? statement.declaration : statement;
    if (!declaration) continue;
    if (declaration.type === 'FunctionDeclaration' && declaration.id) declared.push([declaration.id.name, declaration]);
    if (declaration.type === 'VariableDeclaration') {
      for (const one of declaration.declarations) {
        if (one.id.type === 'Identifier' && one.init) declared.push([one.id.name, one.init]);
      }
    }
  }
  for (const [name] of declared) names.set(name, `${file}#${name}`);

  return declared.map(([name, body]) => {
    const placements: Placement[] = [];
    // A local that holds JSX is placed where it is used, not where it is declared.
    const locals = new Map<string, ESTree.Node>();
    const collectLocals = (node: ESTree.Node): void => {
      if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init && holdsJsx(node.init)) locals.set(node.id.name, node.init);
      for (const [, child] of childrenOf(node)) collectLocals(child);
    };
    collectLocals(body);

    const walking = new Set<string>();
    const walk = (node: ESTree.Node, above: Above[], isRendered: boolean): void => {
      if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && locals.has(node.id.name)) return;
      if (node.type === 'Identifier' && isRendered) {
        const name = node.name;
        const local = locals.get(name);
        if (local && !walking.has(name)) {
          walking.add(name);
          walk(local, above, true);
          walking.delete(name);
        }
        const target = names.get(name);
        if (target && !local) placements.push({ target, what: name, at: node.start, above });
        return;
      }
      if (node.type === 'JSXElement') {
        // A member name such as Context.Provider places nothing of its own.
        const tagName = node.openingElement.name;
        const tag = tagName.type === 'JSXIdentifier' ? tagName.name : null;
        let inner = above;
        if (tag && /^[a-z]/.test(tag)) inner = [...above, { host: tag }];
        else if (tag) {
          const target = names.get(tag) ?? `?#${tag}`;
          placements.push({ target, what: tag, at: node.start, above });
          inner = [...above, { unit: target }];
        }
        for (const attribute of node.openingElement.attributes) {
          if (attribute.type === 'JSXAttribute' && attribute.value) walk(attribute.value, inner, true);
        }
        for (const child of node.children) walk(child, inner, true);
        return;
      }
      const rendered = RENDERED[node.type] ?? [];
      for (const [key, child] of childrenOf(node)) walk(child, above, rendered.includes(key));
    };
    walk(body, [], true);
    return { key: `${file}#${name}`, file, source, placements };
  });
}

const isCollector = (above: Above): boolean => 'unit' in above && COLLECTORS.has(above.unit);

function phrasingIn(above: Above[]): string | null {
  for (let i = above.length - 1; i >= 0; i--) {
    const one = above[i];
    if (one && 'host' in one && PHRASING_ONLY.has(one.host)) return one.host;
  }
  return null;
}

/** Every list the sources can place inside phrasing content with no collector above it; `sources` maps a path relative to src/ui to its text. */
export function misplacedLists(sources: Map<string, string>): Misplaced[] {
  const files = new Set(sources.keys());
  const units = [...sources].flatMap(([file, source]) => unitsOf(file, source, files));
  const users = new Map<string, { unit: Unit; placement: Placement }[]>();
  for (const unit of units) for (const placement of unit.placements) users.set(placement.target, [...(users.get(placement.target) ?? []), { unit, placement }]);

  // Collected everywhere: placed at least once, and every placement is under a collector or inside a unit collected everywhere.
  const collected = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const unit of units) {
      const uses = users.get(unit.key) ?? [];
      if (collected.has(unit.key) || uses.length === 0) continue;
      if (uses.every(({ unit: user, placement }) => placement.above.some(isCollector) || collected.has(user.key))) {
        collected.add(unit.key);
        grew = true;
      }
    }
  }

  // Passes a list on: places one with nothing above it that moves or holds it.
  const lists = new Set(LISTS);
  for (let grew = true; grew; ) {
    grew = false;
    for (const unit of units) {
      if (lists.has(unit.key)) continue;
      if (unit.placements.some((p) => lists.has(p.target) && !p.above.some(isCollector) && phrasingIn(p.above) === null)) {
        lists.add(unit.key);
        grew = true;
      }
    }
  }

  // A local used twice is walked twice; each place is named once.
  const found = new Map<string, Misplaced>();
  for (const unit of units) {
    if (collected.has(unit.key)) continue;
    for (const p of unit.placements) {
      const inside = phrasingIn(p.above);
      if (!lists.has(p.target) || inside === null || p.above.some(isCollector)) continue;
      const one = { file: unit.file, line: unit.source.slice(0, p.at).split('\n').length, what: p.what, inside };
      found.set(`${one.file}:${one.line}:${one.what}:${one.inside}`, one);
    }
  }
  return [...found.values()];
}

const UI = fileURLToPath(new URL('../ui/', import.meta.url));

/** Every .tsx file under src/ui, by its path relative to src/ui. */
export function uiSources(): Map<string, string> {
  const paths = readdirSync(UI, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.tsx'));
  return new Map(paths.map((path) => [path.split('\\').join('/'), readFileSync(`${UI}${path}`, 'utf8')]));
}
