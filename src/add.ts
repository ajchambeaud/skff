import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SkffError } from './errors.js';
import {
  getTemplate,
  isTemplateName,
  parseTokens,
  resolveOptions,
  selectionToTokens,
  type Selection,
  type TemplateName,
} from './options.js';
import {
  type Files,
  isObject,
  isTestFile,
  type Json,
  layersFor,
  mergeEnv,
  readLayer,
  registerRoute,
  renderFiles,
  routesIn,
  sortKeys,
  withoutTypePackages,
  writeFiles,
} from './scaffold.js';

/** A project created by skff, as described by the `skff` field of its `package.json`. */
export interface Project {
  dir: string;
  pkg: Json;
  template: TemplateName;
  selection: Selection;
  language: string;
}

export interface AddResult {
  created: string[];
  /** Files the addition would have written that already exist. They are left untouched. */
  kept: string[];
  notes: string[];
  dependenciesChanged: boolean;
}

export async function loadProject(dir: string): Promise<Project> {
  const pkgPath = path.join(dir, 'package.json');
  if (!existsSync(pkgPath)) {
    throw new SkffError(`No package.json in ${dir}. Run "skff add" from the root of a project created by skff.`);
  }
  const pkg = JSON.parse(await readFile(pkgPath, 'utf8')) as Json;
  const meta = pkg.skff;
  if (!isObject(meta) || typeof meta.template !== 'string' || !isTemplateName(meta.template)) {
    throw new SkffError('This project was not created by skff: its package.json has no "skff" field.');
  }
  const options = Array.isArray(meta.options) ? meta.options.map(String) : [];
  // The stored options list exactly what the project has, so defaults must not be added back.
  const selection = resolveOptions(meta.template, options, { defaultExtras: false });
  return { dir, pkg, template: meta.template, selection, language: selection.slots.language! };
}

/** Turns on extras (such as `vitest` or `ai:openai`) in an existing project. Never overwrites a file. */
export async function addExtras(project: Project, rawTokens: readonly string[]): Promise<AddResult> {
  const { dir, template, language } = project;
  const def = getTemplate(template);
  const tokens = parseTokens(rawTokens);

  for (const token of tokens) {
    const name = token.split(':')[0]!;
    if (Object.hasOwn(def.extras, name)) continue;
    const isSlot = Object.values(def.slots).some((choices) => choices.includes(token));
    throw new SkffError(
      isSlot
        ? `"${token}" is chosen when the project is created and cannot be added later.`
        : `Unknown extra "${token}" for a ${template} project. Available: ${Object.keys(def.extras).join(', ')}`,
    );
  }

  const selection = resolveOptions(template, [...selectionToTokens(project.selection), ...tokens], {
    defaultExtras: false,
  });
  const added = Object.keys(selection.extras).filter((extra) => !Object.hasOwn(project.selection.extras, extra));
  if (added.length === 0) {
    throw new SkffError(`Nothing to add: this project already has ${tokens.join(', ')}.`);
  }

  const oldLayers = layersFor({ template, selection: project.selection, empty: false });
  const newLayers = layersFor({ template, selection, empty: false }).filter((layer) => !oldLayers.includes(layer));

  let files: Files = new Map();
  let fragment: Json = {};
  let env = '';
  for (const layer of newLayers) {
    const content = await readLayer(template, layer);
    fragment = mergeMissing(fragment, content.pkg);
    for (const [file, text] of content.files) {
      if (file === '_env.example') env = mergeEnv(env, text);
      else files.set(file, text);
    }
  }
  // A project that just gained a test runner also gets the tests of the examples it still has.
  if (added.includes('vitest')) {
    for (const layer of oldLayers) {
      for (const [file, text] of (await readLayer(template, layer)).files) {
        if (isTestFile(file)) files.set(file, text);
      }
    }
  }

  files = renderFiles(files, { template, name: String(project.pkg.name ?? ''), language });
  const exists = (file: string) => existsSync(path.join(dir, file));
  const hasRunner = Boolean(selection.extras.vitest);
  const created: Files = new Map();
  const kept: string[] = [];
  for (const [file, content] of files) {
    if (isTestFile(file)) {
      const source = file.replace('.test.', '.');
      if (!hasRunner || !(files.has(source) || exists(source))) continue;
    }
    if (exists(file)) kept.push(file);
    else created.set(file, content);
  }
  await writeFiles(dir, created);

  const notes: string[] = [];
  const newRoutes = routesIn(created);
  if (newRoutes.length > 0) notes.push(...(await mountRoutes(project, newRoutes)));
  if (kept.some((file) => /^src\/App\.[jt]sx$/.test(file)) && created.has(componentPath(project, 'Chat'))) {
    notes.push('Render <Chat /> from src/components/Chat wherever you want the chat to appear.');
  }

  if (env) {
    for (const file of ['.env.example', '.env']) {
      const current = exists(file) ? await readFile(path.join(dir, file), 'utf8') : '';
      const merged = mergeEnv(current, env);
      if (merged !== current) {
        await writeFile(path.join(dir, file), merged);
        if (!created.has(file)) notes.push(`Added variables to ${file}.`);
      }
    }
  }

  if (language === 'js') fragment.devDependencies = withoutTypePackages(fragment.devDependencies);
  const pkg = mergeMissing(project.pkg, fragment);
  for (const key of ['dependencies', 'devDependencies']) {
    if (pkg[key]) pkg[key] = sortKeys(pkg[key]);
  }
  pkg.skff = { template, options: selectionToTokens(selection) };
  await writeFile(path.join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);

  const dependenciesChanged = ['dependencies', 'devDependencies'].some(
    (key) => JSON.stringify(pkg[key]) !== JSON.stringify(project.pkg[key]),
  );
  return { created: [...created.keys()].sort(), kept: kept.sort(), notes, dependenciesChanged };
}

/** Creates `src/routes/<name>` and mounts it at `/<name>`. */
export async function addRoute(project: Project, name: string): Promise<AddResult> {
  if (project.template !== 'rest') {
    throw new SkffError(`Routes can only be added to a rest project; this is a ${project.template} project.`);
  }
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) {
    throw new SkffError(`"${name}" is not a valid route name. Use lowercase words separated by "-", e.g. "user-profiles".`);
  }

  const router = `${camelCase(name)}Router`;
  const files: Files = new Map([
    [
      `src/routes/${name}.ts`,
      `import { Router } from 'express';

export const ${router} = Router();

${router}.get('/', (_req, res) => {
  res.json([]);
});
`,
    ],
  ]);
  if (hasDependency(project, 'vitest')) {
    files.set(
      `src/routes/${name}.test.ts`,
      `import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../app';

describe('GET /${name}', () => {
  it('responds with an empty list', async () => {
    const response = await request(app).get('/${name}');

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });
});
`,
    );
  }

  const created = await writeNew(project, files);
  return { created, kept: [], notes: await mountRoutes(project, [name]), dependenciesChanged: false };
}

/** Creates `src/components/<Name>`, plus a test when the project has a test runner. */
export async function addComponent(project: Project, rawName: string): Promise<AddResult> {
  if (project.template !== 'spa') {
    throw new SkffError(`Components can only be added to a spa project; this is a ${project.template} project.`);
  }
  const name = pascalCase(rawName);
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) {
    throw new SkffError(`"${rawName}" is not a valid component name. Use PascalCase, e.g. "UserCard".`);
  }

  const files: Files = new Map([
    [
      `src/components/${name}.tsx`,
      `export function ${name}() {
  return <div>${name}</div>;
}
`,
    ],
  ]);
  if (hasDependency(project, 'vitest')) {
    files.set(
      `src/components/${name}.test.tsx`,
      `import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ${name} } from './${name}';

describe('${name}', () => {
  it('renders', () => {
    render(<${name} />);

    expect(screen.getByText('${name}')).toBeInTheDocument();
  });
});
`,
    );
  }

  const created = await writeNew(project, files);
  return { created, kept: [], notes: [], dependenciesChanged: false };
}

/** Renders generated files for the project's language and refuses to overwrite existing ones. */
async function writeNew(project: Project, files: Files): Promise<string[]> {
  const rendered = renderFiles(files, {
    template: project.template,
    name: String(project.pkg.name ?? ''),
    language: project.language,
  });
  const existing = [...rendered.keys()].filter((file) => existsSync(path.join(project.dir, file)));
  if (existing.length > 0) throw new SkffError(`${existing.join(', ')} already exists.`);
  await writeFiles(project.dir, rendered);
  return [...rendered.keys()].sort();
}

/** Mounts routes in the app module, or explains how to when the module was restructured. */
async function mountRoutes(project: Project, routes: string[]): Promise<string[]> {
  const extension = project.language === 'js' ? 'js' : 'ts';
  const appFile = `src/app.${extension}`;
  const appPath = path.join(project.dir, appFile);
  const notes: string[] = [];
  let source = existsSync(appPath) ? await readFile(appPath, 'utf8') : undefined;

  for (const route of routes) {
    const updated = source && registerRoute(source, route, project.language === 'js' ? '.js' : '');
    if (updated) {
      source = updated;
      notes.push(`Mounted /${route} in ${appFile}.`);
    } else {
      notes.push(`Could not update ${appFile}. Mount the route yourself: app.use('/${route}', ${camelCase(route)}Router);`);
    }
  }
  if (source) await writeFile(appPath, source);
  return notes;
}

function componentPath(project: Project, name: string): string {
  return `src/components/${name}.${project.language === 'js' ? 'jsx' : 'tsx'}`;
}

function hasDependency(project: Project, name: string): boolean {
  return [project.pkg.dependencies, project.pkg.devDependencies].some(
    (dependencies) => isObject(dependencies) && Object.hasOwn(dependencies, name),
  );
}

/** Like a deep merge, but values the project already has always win. */
function mergeMissing(target: Json, source: Json): Json {
  const result: Json = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const existing = result[key];
    if (existing === undefined) result[key] = value;
    else if (isObject(existing) && isObject(value)) result[key] = mergeMissing(existing, value);
  }
  return result;
}

function camelCase(name: string): string {
  return name.replace(/-+([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

function pascalCase(name: string): string {
  const camel = name.replace(/[-_\s]+([A-Za-z0-9])/g, (_, char: string) => char.toUpperCase());
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}
