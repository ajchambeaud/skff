import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'sucrase';
import { selectionToTokens, type Selection, type TemplateName } from './options.js';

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

type Json = Record<string, unknown>;
type Files = Map<string, string>;

/**
 * A project is built by stacking template layers (folders under
 * `templates/<template>/`). Later layers override files of earlier ones.
 */
export function layersFor(config: ProjectConfig): string[] {
  const { template, selection, empty } = config;
  const { language, styling } = selection.slots;
  const { vitest, ai } = selection.extras;
  const example = !empty;

  const layers: Array<string | false | undefined> =
    template === 'spa'
      ? [
          'base',
          language,
          styling,
          example && `${styling}-example`,
          vitest && 'vitest',
          vitest && example && 'vitest-example',
          ai && 'ai',
          ai && example && `${styling}-ai-example`,
        ]
      : [
          'base',
          language,
          example && 'example',
          vitest && 'vitest',
          vitest && example && 'vitest-example',
          ai && 'ai',
          ai && `ai-${ai}`,
          ai && example && 'ai-example',
        ];

  return layers.filter((layer): layer is string => Boolean(layer));
}

/** Writes the project to `config.targetDir` and returns the files it created. */
export async function scaffold(config: ProjectConfig): Promise<string[]> {
  let files: Files = new Map();
  let pkg: Json = {};

  for (const layer of layersFor(config)) {
    const layerDir = path.join(templatesRoot, config.template, layer);
    for (const file of await listFiles(layerDir)) {
      const content = await readFile(path.join(layerDir, file), 'utf8');
      if (file === 'package.json') {
        pkg = deepMerge(pkg, JSON.parse(content) as Json);
      } else if (file === '_env.example') {
        // Every layer contributes its own variables.
        files.set(file, (files.get(file) ?? '') + content);
      } else {
        files.set(file, content);
      }
    }
  }

  files = mapFiles(files, (file, content) => [restoreDotfile(file), content.replaceAll('{{name}}', config.name)]);

  if (config.selection.slots.language === 'js') {
    files = toJavaScript(files, config.template);
    pkg.devDependencies = omitKeys(pkg.devDependencies, (dep) => dep.startsWith('@types/'));
  }

  files.set('package.json', `${JSON.stringify(finalizePackage(pkg, config), null, 2)}\n`);
  files.set('README.md', readme(config, pkg));

  for (const [file, content] of files) {
    const destination = path.join(config.targetDir, file);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, content);
  }

  // `.env` is gitignored, so create it from the committed example.
  if (files.has('.env.example')) {
    await copyFile(path.join(config.targetDir, '.env.example'), path.join(config.targetDir, '.env'));
    files.set('.env', '');
  }

  return [...files.keys()].sort();
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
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
    if (template === 'rest') {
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
  return after.filter((line, index) => line.trim() !== '' || before[index]!.trim() === '').join('\n');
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
  const command = ['skff', config.template, config.name, '--opt', ...selectionToTokens(config.selection)];
  if (config.empty) command.push('--empty');

  return `# ${config.name}

## Scripts

${scripts}

---

Scaffolded with [skff](https://www.npmjs.com/package/skff): \`${command.join(' ')}\`
`;
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepMerge(target: Json, source: Json): Json {
  const result: Json = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const existing = result[key];
    result[key] = isObject(existing) && isObject(value) ? deepMerge(existing, value) : value;
  }
  return result;
}

function sortKeys(value: unknown): Json | undefined {
  if (!isObject(value)) return undefined;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}

function omitKeys(value: unknown, shouldOmit: (key: string) => boolean): Json | undefined {
  if (!isObject(value)) return undefined;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !shouldOmit(key)));
}
