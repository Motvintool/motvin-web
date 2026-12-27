import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * The guard for any feature, by shape — not by name. It reads every file of the site (a new feature's, like a Motion
 * library's, included) and finds each function that asks the backend for data and gets a list back. Such a function
 * must ask for a batch (`offset` / `limit`) or for things by id (`ids`) — or be named below, with why it may get all
 * of something (a menu of choices, one app's own data). A new function that fetches a whole list fails the build
 * (`npm run build` runs this first) until it pages, or someone names it here on purpose.
 *
 * Components don't ask the backend themselves: they use a data file (checked here), or one of the site's own small
 * routes named below.
 */
const WHOLE_ON_PURPOSE: Record<string, string> = {
  'app/sitemap.ts#listedApps': 'the sitemap must list every app page (address and date only)',
  'lib/inspirations/askBuddy.ts#askBuddy': 'one Buddy answer',
  'lib/inspirations/api.ts#appPrototype': 'one capture of one app, played as a prototype',
  'lib/inspirations/api.ts#appOverview': 'one app’s page: its platforms, flows (names) and numbers',
  'lib/inspirations/api.ts#patternCounts': 'menu numbers: each pattern category and pattern with its count',
  'lib/inspirations/api.ts#typeScreens': 'one app’s screens of one type, compared side by side',
  'lib/inspirations/api.ts#getScreen': 'one screen, with the flows and patterns it is in',
  'lib/inspirations/api.ts#getFlow': 'one flow and its screens',
  'lib/inspirations/api.ts#listElements': 'menu numbers: each UI element kind with its count',
  'lib/studio/fontCatalog.ts#catalogue': 'server only: Fontsource has no paging, so the font list is read once a day and /api/fonts hands it out in pages',
};

/** Files outside the Inspirations loader, each with why (another library, admin and agent tools, sign-in). */
const OTHER_PARTS: Record<string, string> = {
  'lib/api/client.ts': 'the Icons library’s own client',
  'components/plugins/IconsDemo.tsx': 'the Icons library demo',
  'lib/inspirations/admin.ts': 'admin tools (signed-in admin only)',
  'lib/inspirations/admin-chatbot/ingestJobs.ts': 'the admin assistant',
  'lib/server/agent.ts': 'the admin assistant’s model calls',
  'lib/server/assistant.ts': 'the admin assistant’s library state',
  'lib/mcp/oauth.ts': 'MCP sign-in',
  'lib/mcp/usage.ts': 'one person’s MCP usage',
};

/** The site's own small routes a component may call directly (each answers one thing, or is admin-only). */
const OWN_ROUTES = /^['"`]\/api\/(store-stats|buddy|search-box|crawler\/)/;

const SRC = join(__dirname, '..', '..');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}
const all = files(SRC);

type Fetcher = { key: string; paged: boolean; list: boolean };

function fetchers(): Fetcher[] {
  const program = ts.createProgram(all, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve,
    skipLibCheck: true,
    baseUrl: join(SRC, '..'),
    paths: { '@/*': ['src/*'] },
  });
  const checker = program.getTypeChecker();
  const holdsList = (type: ts.Type) => checker.isArrayType(type) || checker.getPropertiesOfType(type).some((p) => checker.isArrayType(checker.getTypeOfSymbol(p)));
  const out: Fetcher[] = [];
  for (const file of all) {
    const rel = relative(SRC, file);
    if (OTHER_PARTS[rel]) continue;
    const source = program.getSourceFile(file);
    if (!source) continue;
    const visit = (node: ts.Node) => {
      let name: string | null = null;
      let fn: ts.FunctionLikeDeclaration | null = null;
      if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name) [name, fn] = [node.name.getText(), node];
      if (ts.isPropertyAssignment(node) && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) [name, fn] = [node.name.getText(), node.initializer];
      if (ts.isVariableDeclaration(node) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) [name, fn] = [node.name.getText(), node.initializer];
      // A function that asks for data itself (request / fetch), and what it gives back.
      if (name && fn?.body && /\b(request|fetch)\s*[<(]/.test(fn.body.getText())) {
        const signature = checker.getSignatureFromDeclaration(fn);
        const returned = signature ? checker.getAwaitedType(checker.getReturnTypeOfSignature(signature)) : undefined;
        out.push({
          key: `${rel}#${name}`,
          list: Boolean(returned && holdsList(returned)),
          paged: /\b(offset|limit|step)\b/.test(fn.getText()) || fn.parameters.some((p) => /^ids$/.test(p.name.getText())),
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return out;
}

describe('every data function that gets a list asks for a batch (any file, any feature)', () => {
  const found = fetchers();

  it('reads the data functions (the guard is really looking)', () => {
    expect(found.filter((f) => f.list).length).toBeGreaterThan(10);
  });

  it('none gets a whole list, unless named on purpose', () => {
    const wrong = found.filter((f) => f.list && !f.paged && !WHOLE_ON_PURPOSE[f.key]).map((f) => `${f.key} gets a list with no offset/limit or ids`);
    expect(wrong).toEqual([]);
  });

  it('components ask the backend only through a data file, or the site’s own small routes', () => {
    const wrong: string[] = [];
    for (const file of all) {
      const rel = relative(SRC, file);
      if (!rel.startsWith('components/') || OTHER_PARTS[rel]) continue;
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\bfetch\(\s*([^,)]+)/g)) {
        const target = m[1].trim();
        // A picture or file by its own address (a variable holding a src) is not a data call.
        if (/^(src|url|href|logo|file|image|blob|path|dataUrl)\b/i.test(target)) continue;
        if (!OWN_ROUTES.test(target)) wrong.push(`${rel}: fetch(${target.slice(0, 60)})`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the names above are all still real', () => {
    const keys = new Set(found.map((f) => f.key));
    expect(Object.keys(WHOLE_ON_PURPOSE).filter((k) => !keys.has(k))).toEqual([]);
  });
});
