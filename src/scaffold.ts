import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'sucrase';
import { creationTokens, selectionToTokens, type Selection, type TemplateName } from './options.js';

const templatesRoot = fileURLToPath(new URL('../templates', import.meta.url));

export interface ProjectConfig {
  template: TemplateName;
  /** Used as the package name and in the generated files. */
  name: string;
  targetDir: string;
  selection: Selection;
  /** Skip the example code and keep only the configured toolchain. */
  empty: boolean;
}

export type Json = Record<string, unknown>;
export type Files = Map<string, string>;

/**
 * A project is built by stacking template layers (folders under
 * `templates/<template>/`). Later layers override files of earlier ones.
 */
export function layersFor(config: Pick<ProjectConfig, 'template' | 'selection' | 'empty'>): string[] {
  const { template, selection, empty } = config;
  const { language, styling } = selection.slots;
  const { vitest, ai, chat, zod, http, biome } = selection.extras;
  const example = !empty;

  const layers: Record<TemplateName, Array<string | false | undefined>> = {
    spa: [
      'base',
      language,
      styling,
      example && `${styling}-example`,
      vitest && 'vitest',
      chat && 'chat',
      chat && `${styling}-chat`,
      chat && `${styling}-${example ? 'example' : 'empty'}-chat`,
      biome && 'biome',
    ],
    rest: [
      'base',
      language,
      example && 'example',
      vitest && 'vitest',
      ai && 'ai',
      ai && `ai-${ai}`,
      chat && 'chat',
      zod && 'zod',
      zod && example && 'zod-example',
      biome && 'biome',
    ],
    // A script has no example code to leave out: it is a single main function either way.
    script: [
      'base',
      language,
      vitest && 'vitest',
      ai && 'ai',
      ai && `ai-${ai}`,
      http && 'http',
      biome && 'biome',
    ],
  };

  return layers[template].filter((layer): layer is string => Boolean(layer));
}

/** Writes the project to `config.targetDir` and returns the files it created. */
export async function scaffold(config: ProjectConfig): Promise<string[]> {
  const { template, selection } = config;
  const language = selection.slots.language!;
  let files: Files = new Map();
  let pkg: Json = {};

  for (const layer of layersFor(config)) {
    const content = await readLayer(template, layer);
    pkg = deepMerge(pkg, content.pkg);
    for (const [file, text] of content.files) {
      // Every layer contributes its own variables to the env file.
      files.set(file, file === '_env.example' ? mergeEnv(files.get(file) ?? '', text) : text);
    }
  }

  // Example tests sit next to their source in the layers, and only ship with a test runner.
  if (!selection.extras.vitest) {
    files = new Map([...files].filter(([file]) => !isTestFile(file)));
  }

  if (template === 'rest') {
    let app = files.get('src/app.ts')!;
    for (const route of routesIn(files)) app = registerRoute(app, route) ?? app;
    files.set('src/app.ts', app);
  }

  files = renderFiles(files, { template, name: config.name, language });
  if (language === 'js') pkg.devDependencies = withoutTypePackages(pkg.devDependencies);

  files.set('package.json', `${JSON.stringify(finalizePackage(pkg, config), null, 2)}\n`);
  files.set('README.md', readme(config, pkg));
  await writeFiles(config.targetDir, files);

  // `.env` is gitignored, so create it from the committed example.
  if (files.has('.env.example')) {
    await copyFile(path.join(config.targetDir, '.env.example'), path.join(config.targetDir, '.env'));
    files.set('.env', '');
  }

  return [...files.keys()].sort();
}

/** Reads one layer. Its `package.json` is returned apart because it is merged, not copied. */
export async function readLayer(template: TemplateName, layer: string): Promise<{ files: Files; pkg: Json }> {
  // A layer that several templates use as is lives once, under `shared/`.
  const own = path.join(templatesRoot, template, layer);
  const layerDir = existsSync(own) ? own : path.join(templatesRoot, 'shared', layer);
  const entries = await readdir(layerDir, { recursive: true, withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(layerDir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();

  const files: Files = new Map();
  let pkg: Json = {};
  for (const file of names) {
    const content = await readFile(path.join(layerDir, file), 'utf8');
    if (file === 'package.json') pkg = JSON.parse(content) as Json;
    else files.set(file, content);
  }
  return { files, pkg };
}

/** Turns template files into project files: real dotfile names, the project name, and JavaScript if asked. */
export function renderFiles(
  files: Files,
  options: { template: TemplateName; name: string; language: string },
): Files {
  const rendered = mapFiles(files, (file, content) => [
    restoreDotfile(file),
    content.replaceAll('{{name}}', options.name),
  ]);
  return options.language === 'js' ? toJavaScript(rendered, options.template) : rendered;
}

export async function writeFiles(dir: string, files: Files): Promise<void> {
  for (const [file, content] of files) {
    const destination = path.join(dir, file);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, content);
  }
}

export function isTestFile(file: string): boolean {
  return /\.test\.[jt]sx?$/.test(file);
}

/** Appends the variables of `addition` that `base` does not define yet. */
export function mergeEnv(base: string, addition: string): string {
  const defined = new Set(base.split('\n').map((line) => line.split('=')[0]));
  const missing = addition.split('\n').filter((line) => line.trim() && !defined.has(line.split('=')[0]));
  if (missing.length === 0) return base;
  const separator = base === '' || base.endsWith('\n') ? '' : '\n';
  return `${base}${separator}${missing.join('\n')}\n`;
}

/** Names of the routes among `files`, e.g. `src/routes/health.ts` gives `health`. */
export function routesIn(files: Iterable<string> | Files): string[] {
  const names = files instanceof Map ? files.keys() : files;
  return [...names]
    .filter((file) => !isTestFile(file))
    .map((file) => /^src\/routes\/([^/]+)\.[jt]s$/.exec(file)?.[1])
    .filter((route): route is string => Boolean(route))
    .sort();
}

/** `user-profiles` becomes `userProfilesRouter`. */
export function routeIdentifier(route: string): string {
  return `${route.replace(/-+([a-z0-9])/g, (_, char: string) => char.toUpperCase())}Router`;
}

/**
 * Imports a router in the app module and mounts it at `/<route>`, above the
 * not-found handler. Returns `undefined` when the module no longer has the
 * shape skff generated, so the caller can ask for a manual edit instead.
 */
export function registerRoute(appSource: string, route: string, importExtension = ''): string | undefined {
  const identifier = routeIdentifier(route);
  if (new RegExp(`\\b${identifier}\\b`).test(appSource)) return appSource;

  const lines = appSource.split('\n');
  const lastImport = lines.findLastIndex((line) => /^import\b/.test(line) || /^\} from /.test(line));
  const notFound = lines.findIndex((line) => line.startsWith('app.use(notFound'));
  if (lastImport === -1 || notFound === -1 || notFound < lastImport) return undefined;

  const mount = `app.use('/${route}', ${identifier});`;
  let previous = notFound - 1;
  while (previous > lastImport && lines[previous]!.trim() === '') previous--;
  if (/^app\.use\('\//.test(lines[previous]!)) lines.splice(previous + 1, 0, mount);
  else lines.splice(notFound, 0, mount, '');

  // Keep the route imports in alphabetical order, the way formatters sort them.
  const importPath = `./routes/${route}${importExtension}`;
  const importLine = `import { ${identifier} } from '${importPath}';`;
  const nextImport = lines.findIndex((line, index) => {
    const existing = /^import .* from '(\.\/routes\/[^']+)';$/.exec(line)?.[1];
    return index <= lastImport && existing !== undefined && existing > importPath;
  });
  lines.splice(nextImport === -1 ? lastImport + 1 : nextImport, 0, importLine);

  return lines.join('\n');
}

export function deepMerge(target: Json, source: Json): Json {
  const result: Json = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const existing = result[key];
    result[key] = isObject(existing) && isObject(value) ? deepMerge(existing, value) : value;
  }
  return result;
}

export function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sortKeys(value: unknown): Json | undefined {
  if (!isObject(value)) return undefined;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}

/** A JavaScript project has no use for `@types/*` packages. */
export function withoutTypePackages(dependencies: unknown): Json | undefined {
  if (!isObject(dependencies)) return undefined;
  return Object.fromEntries(Object.entries(dependencies).filter(([name]) => !name.startsWith('@types/')));
}

function mapFiles(files: Files, fn: (file: string, content: string) => [string, string]): Files {
  return new Map([...files].map(([file, content]) => fn(file, content)));
}

/** npm strips some dotfiles from published packages, so templates store `.gitignore` as `_gitignore`. */
function restoreDotfile(file: string): string {
  const base = path.posix.basename(file);
  return base.startsWith('_') ? path.posix.join(path.posix.dirname(file), `.${base.slice(1)}`) : file;
}

/** Templates are authored in TypeScript; the JavaScript flavor is the same code with the types removed. */
function toJavaScript(files: Files, template: TemplateName): Files {
  return mapFiles(files, (file, content) => {
    if (file === 'index.html') return [file, content.replaceAll('.tsx"', '.jsx"')];

    const match = /^(.*)\.(ts|tsx)$/.exec(file);
    if (!match) return [file, content];

    const isJsx = match[2] === 'tsx';
    let code = stripTypes(content, isJsx);
    // Paths that name a TypeScript file explicitly (config imports, setup files) follow the rename.
    code = code.replace(/(['"]\.{1,2}\/[^'"]*)\.ts(x?)(?=['"])/g, '$1.js$2');
    if (template !== 'spa') {
      // Node resolves ESM imports literally, so relative imports need their extension.
      code = code.replace(/(from\s+['"])(\.{1,2}\/[^'"]+)(['"])/g, (statement, start, specifier, end) =>
        /\.[a-z]+$/.test(specifier) ? statement : `${start}${specifier}.js${end}`,
      );
    }
    return [`${match[1]}.${isJsx ? 'jsx' : 'js'}`, code];
  });
}

function stripTypes(source: string, isJsx: boolean): string {
  const { code } = transform(source, {
    transforms: isJsx ? ['typescript', 'jsx'] : ['typescript'],
    jsxRuntime: 'preserve',
    disableESTransforms: true,
  });
  // The transform keeps line numbers, so a line that only held types is now blank. Drop those.
  const before = source.split('\n');
  const after = code.split('\n');
  if (before.length !== after.length) return code;
  return after
    .filter((line, index) => line.trim() !== '' || before[index]!.trim() === '')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+/, '');
}

function finalizePackage(pkg: Json, config: ProjectConfig): Json {
  return {
    name: config.name,
    private: true,
    version: '0.0.0',
    type: 'module',
    scripts: pkg.scripts,
    dependencies: sortKeys(pkg.dependencies),
    devDependencies: sortKeys(pkg.devDependencies),
    skff: {
      template: config.template,
      options: selectionToTokens(config.selection),
    },
  };
}

function readme(config: ProjectConfig, pkg: Json): string {
  const scripts = Object.keys((pkg.scripts ?? {}) as Json)
    .map((script) => `- \`npm run ${script}\``)
    .join('\n');
  const command = ['skff', config.template, config.name, '--opt', ...creationTokens(config.template, config.selection)];
  if (config.empty) command.push('--empty');

  return `# ${config.name}

## Scripts

${scripts}

---

Scaffolded with [skff](https://www.npmjs.com/package/skff): \`${command.join(' ')}\`
`;
}
