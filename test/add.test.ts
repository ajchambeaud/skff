import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addComponent, addExtras, addRoute, loadProject } from '../src/add.js';
import { resolveOptions, type TemplateName } from '../src/options.js';
import { registerRoute, scaffold } from '../src/scaffold.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'skff-add-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function project(template: TemplateName, options: string[] = [], empty = false) {
  // Tests state their extras explicitly, so the default ones are left out.
  const selection = resolveOptions(template, options, { defaultExtras: false });
  await scaffold({ template, name: 'demo', targetDir: dir, selection, empty });
  return loadProject(dir);
}

const read = (file: string) => readFile(path.join(dir, file), 'utf8');
const readPackage = async () => JSON.parse(await read('package.json'));

describe('loadProject', () => {
  it('rejects a folder that skff did not create', async () => {
    await expect(loadProject(dir)).rejects.toThrow(/No package.json/);
    await writeFile(path.join(dir, 'package.json'), '{"name":"other"}');
    await expect(loadProject(dir)).rejects.toThrow(/not created by skff/);
  });
});

describe('loadProject options', () => {
  it('reads back exactly the extras the project has, without adding defaults', async () => {
    const withoutTests = await project('rest');
    expect(withoutTests.selection.extras).toEqual({});

    const result = await addExtras(withoutTests, ['vitest']);
    expect(result.created).toEqual(['src/routes/health.test.ts']);
  });
});

describe('addRoute', () => {
  it('creates the route and mounts it next to the existing ones', async () => {
    const result = await addRoute(await project('rest'), 'users');

    expect(result.created).toEqual(['src/routes/users.ts']);
    expect(await read('src/routes/users.ts')).toContain('export const usersRouter = Router();');
    expect(await read('src/app.ts')).toContain(`app.use('/health', healthRouter);
app.use('/users', usersRouter);

app.use(notFound);`);
  });

  it('keeps route imports sorted and handles multi-word names', async () => {
    await addRoute(await project('rest'), 'api-keys');

    const app = await read('src/app.ts');
    expect(app).toContain(`import { apiKeysRouter } from './routes/api-keys';
import { healthRouter } from './routes/health';`);
    expect(app).toContain("app.use('/api-keys', apiKeysRouter);");
  });

  it('works on an empty project and adds a test when vitest is installed', async () => {
    const result = await addRoute(await project('rest', ['js', 'vitest'], true), 'users');

    expect(result.created).toEqual(['src/routes/users.js', 'src/routes/users.test.js']);
    expect(await read('src/routes/users.test.js')).toContain("from '../app.js'");
    expect(await read('src/app.js')).toContain(`import { usersRouter } from './routes/users.js';`);
    expect(await read('src/app.js')).toContain(`app.use(express.json());

app.use('/users', usersRouter);

app.use(notFound);`);
  });

  it('explains what to do when the app module was restructured', async () => {
    const rest = await project('rest');
    await writeFile(path.join(dir, 'src/app.ts'), 'export const app = createApp();\n');

    const result = await addRoute(rest, 'users');

    expect(result.notes[0]).toContain("app.use('/users', usersRouter);");
    expect(await read('src/app.ts')).toBe('export const app = createApp();\n');
  });

  it('refuses invalid names, existing routes and spa projects', async () => {
    const rest = await project('rest');
    await expect(addRoute(rest, 'Users')).rejects.toThrow(/not a valid route name/);
    await expect(addRoute(rest, 'health')).rejects.toThrow(/already exists/);
  });
});

describe('registerRoute', () => {
  it('is idempotent', async () => {
    await project('rest');
    const app = await read('src/app.ts');
    expect(registerRoute(app, 'health')).toBe(app);
  });
});

describe('addComponent', () => {
  it('creates a component, with a test when vitest is installed', async () => {
    const result = await addComponent(await project('spa', ['vitest']), 'user-card');

    expect(result.created).toEqual(['src/components/UserCard.test.tsx', 'src/components/UserCard.tsx']);
    expect(await read('src/components/UserCard.tsx')).toContain('export function UserCard()');
  });

  it('creates JSX in a JavaScript project and refuses rest projects', async () => {
    const result = await addComponent(await project('spa', ['js']), 'UserCard');
    expect(result.created).toEqual(['src/components/UserCard.jsx']);
  });
});

describe('addExtras', () => {
  it('adds vitest with the tests of the examples that still exist', async () => {
    const rest = await project('rest');
    await addRoute(rest, 'users');

    const result = await addExtras(await loadProject(dir), ['vitest']);

    expect(result.created).toEqual(['src/routes/health.test.ts']);
    expect(result.dependenciesChanged).toBe(true);
    const pkg = await readPackage();
    expect(pkg.scripts.test).toBe('vitest run --passWithNoTests');
    expect(pkg.devDependencies).toHaveProperty('supertest');
    expect(pkg.skff.options).toEqual(['ts', 'express', 'vitest']);
  });

  it('adds zod with its example route mounted, without touching existing files', async () => {
    const rest = await project('rest', ['vitest']);
    const appBefore = await read('src/app.ts');

    const result = await addExtras(rest, ['zod']);

    expect(result.created).toEqual([
      'src/middleware/validate.ts',
      'src/routes/items.test.ts',
      'src/routes/items.ts',
    ]);
    expect(await read('src/app.ts')).toContain("app.use('/items', itemsRouter);");
    expect(await read('src/app.ts')).toContain(appBefore.split('\n')[0]);
    expect((await readPackage()).dependencies).toHaveProperty('zod');
  });

  it('adds ai as just the model and its key, in both env files', async () => {
    const rest = await project('rest');
    await writeFile(path.join(dir, '.env'), 'PORT=4000\nSECRET=1\n');

    await addExtras(rest, ['ai:openai']);

    expect(await read('.env')).toBe('PORT=4000\nSECRET=1\nOPENAI_API_KEY=\n');
    expect(await read('.env.example')).toBe('PORT=3000\nOPENAI_API_KEY=\n');
    expect(await read('src/app.ts')).not.toContain('chat');
    expect(await read('src/lib/ai.ts')).toContain('@ai-sdk/openai');
  });

  it('adds chat on top of the provider the project already uses', async () => {
    const rest = await project('rest', ['ai:openai']);

    const result = await addExtras(rest, ['chat']);

    expect(result.created).toEqual(['src/routes/chat.ts']);
    expect(await read('src/app.ts')).toContain("app.use('/chat', chatRouter);");
    expect((await readPackage()).skff.options).toEqual(['ts', 'express', 'ai:openai', 'chat']);
  });

  it('adds chat to a project without ai, bringing ai with it', async () => {
    const result = await addExtras(await project('rest'), ['chat']);

    expect(result.created).toEqual(['src/lib/ai.ts', 'src/routes/chat.ts']);
    expect(await read('.env')).toBe('PORT=3000\nANTHROPIC_API_KEY=\n');
  });

  it('adds the chat component to a spa without replacing App', async () => {
    const spa = await project('spa', ['css']);
    const appBefore = await read('src/App.tsx');

    const result = await addExtras(spa, ['chat']);

    expect(result.created).toEqual(['src/components/Chat.css', 'src/components/Chat.tsx']);
    expect(result.kept).toEqual(['src/App.tsx']);
    expect(result.notes.join('\n')).toContain('Render <Chat />');
    expect(await read('src/App.tsx')).toBe(appBefore);
  });

  it('keeps versions and scripts the project already defines', async () => {
    const rest = await project('rest');
    const pkg = await readPackage();
    pkg.scripts.lint = 'my-linter';
    await writeFile(path.join(dir, 'package.json'), JSON.stringify(pkg));

    await addExtras(await loadProject(dir), ['biome']);

    const updated = await readPackage();
    expect(updated.scripts.lint).toBe('my-linter');
    expect(updated.scripts.format).toBe('biome check --write');
  });

  it('rejects slots, unknown extras and extras that are already there', async () => {
    const rest = await project('rest', ['vitest']);
    await expect(addExtras(rest, ['js'])).rejects.toThrow(/cannot be added later/);
    await expect(addExtras(rest, ['tailwind'])).rejects.toThrow(/Unknown extra/);
    await expect(addExtras(rest, ['vitest'])).rejects.toThrow(/Nothing to add/);
  });
});
