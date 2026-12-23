import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveOptions, type TemplateName } from '../src/options.js';
import { scaffold } from '../src/scaffold.js';

let targetDir: string;

beforeEach(async () => {
  targetDir = await mkdtemp(path.join(tmpdir(), 'skff-test-'));
});

afterEach(async () => {
  await rm(targetDir, { recursive: true, force: true });
});

// Most tests state their extras explicitly, so the default ones are left out unless asked for.
function create(template: TemplateName, options: string[] = [], empty = false, defaultExtras = false) {
  const selection = resolveOptions(template, options, { defaultExtras });
  return scaffold({ template, name: 'demo', targetDir, selection, empty });
}

const read = (file: string) => readFile(path.join(targetDir, file), 'utf8');
const readPackage = async () => JSON.parse(await read('package.json'));

describe('default extras', () => {
  it('gives a new rest project tests, lint and format out of the box', async () => {
    const files = await create('rest', [], false, true);

    expect(files).toContain('biome.json');
    expect(files).toContain('src/routes/health.test.ts');
    const pkg = await readPackage();
    expect(pkg.scripts).toMatchObject({
      test: 'vitest run --passWithNoTests',
      lint: 'biome check',
      format: 'biome check --write',
    });
    expect(pkg.skff.options).toEqual(['ts', 'express', 'vitest', 'biome']);
  });

  it('gives a new spa project the same', async () => {
    const files = await create('spa', [], false, true);

    expect(files).toContain('biome.json');
    expect(files).toContain('vitest.config.ts');
    expect(files).toContain('src/components/Counter.test.tsx');
    expect((await readPackage()).skff.options).toEqual(['ts', 'react', 'vite', 'tailwind', 'vitest', 'biome']);
  });

  it('leaves out a default extra on request and records it in the README command', async () => {
    const files = await create('rest', ['no-vitest'], false, true);

    expect(files).not.toContain('src/routes/health.test.ts');
    expect((await readPackage()).devDependencies).not.toHaveProperty('vitest');
    expect(await read('README.md')).toContain('skff rest demo --opt ts express biome no-vitest');
  });
});

describe('rest', () => {
  it('creates a TypeScript Express app with a health route by default', async () => {
    const files = await create('rest');

    expect(files).toEqual([
      '.env',
      '.env.example',
      '.gitignore',
      'README.md',
      'package.json',
      'src/app.ts',
      'src/middleware/errors.ts',
      'src/routes/health.ts',
      'src/server.ts',
      'tsconfig.json',
    ]);
    expect(await read('src/app.ts')).toBe(`import cors from 'cors';
import express from 'express';
import { errorHandler, notFound } from './middleware/errors';
import { healthRouter } from './routes/health';

export const app = express();

app.use(cors());
app.use(express.json());

app.use('/health', healthRouter);

app.use(notFound);
app.use(errorHandler);
`);
    expect(await read('.env')).toBe('PORT=3000\n');

    const pkg = await readPackage();
    expect(pkg.name).toBe('demo');
    expect(pkg.scripts.dev).toBe('tsx watch --env-file=.env src/server.ts');
    expect(pkg.skff).toEqual({ template: 'rest', options: ['ts', 'express'] });
  });

  it('leaves out every route with --empty', async () => {
    const files = await create('rest', ['vitest', 'ai'], true);

    expect(files).not.toContain('src/routes/health.ts');
    expect(files).not.toContain('src/routes/health.test.ts');
    expect(files).toContain('src/lib/ai.ts');
    expect(await read('src/app.ts')).not.toContain('Router');
    expect((await readPackage()).scripts.test).toBe('vitest run --passWithNoTests');
  });

  it('adds only the configured model and the provider key for ai', async () => {
    const files = await create('rest', ['ai:openai']);

    expect(files).not.toContain('src/routes/chat.ts');
    expect(await read('src/app.ts')).not.toContain('chat');
    expect(await read('src/lib/ai.ts')).toContain("from '@ai-sdk/openai'");
    expect(await read('.env.example')).toBe('PORT=3000\nOPENAI_API_KEY=\n');

    const { dependencies } = await readPackage();
    expect(dependencies).toHaveProperty('ai');
    expect(dependencies).toHaveProperty('@ai-sdk/openai');
    expect(dependencies).not.toHaveProperty('@ai-sdk/anthropic');
  });

  it('adds the chat route on request, bringing ai with it', async () => {
    const files = await create('rest', ['chat'], true);

    expect(files).toContain('src/lib/ai.ts');
    expect(await read('src/app.ts')).toContain("app.use('/chat', chatRouter)");
    expect(await read('.env.example')).toBe('PORT=3000\nANTHROPIC_API_KEY=\n');
    expect((await readPackage()).skff.options).toEqual(['ts', 'express', 'ai:anthropic', 'chat']);
  });

  it('generates plain JavaScript that Node can run directly', async () => {
    const files = await create('rest', ['js', 'vitest', 'chat']);

    expect(files.filter((file) => /\.tsx?$/.test(file) || file === 'tsconfig.json')).toEqual([]);
    expect(await read('src/server.js')).toContain("from './app.js'");
    expect(await read('src/routes/health.test.js')).toContain("from '../app.js'");

    const chat = await read('src/routes/chat.js');
    expect(chat).toContain("from '../lib/ai.js'");
    expect(chat).not.toMatch(/\bUIMessage\b/);
    expect(chat).toContain('  toUIMessageStream,\n} from');
    expect(chat).toContain('const { messages } = req.body;');

    const pkg = await readPackage();
    expect(pkg.scripts.dev).toBe('node --watch --env-file=.env src/server.js');
    expect(Object.keys(pkg.devDependencies)).toEqual(['supertest', 'vitest']);
  });

  it('mounts every example route above the error handlers', async () => {
    await create('rest', ['chat', 'zod', 'vitest']);

    const app = await read('src/app.ts');
    expect(app).toContain(`import { chatRouter } from './routes/chat';
import { healthRouter } from './routes/health';
import { itemsRouter } from './routes/items';
`);
    expect(app).toContain(`app.use('/chat', chatRouter);
app.use('/health', healthRouter);
app.use('/items', itemsRouter);

app.use(notFound);`);
    expect(await read('src/routes/items.test.ts')).toContain("post('/items')");
    expect((await readPackage()).dependencies).toHaveProperty('zod');
  });

  it('adds only the validation middleware for zod with --empty', async () => {
    const files = await create('rest', ['zod'], true);

    expect(files).toContain('src/middleware/validate.ts');
    expect(files).not.toContain('src/routes/items.ts');
  });

  it('adds Biome with lint and format scripts', async () => {
    const files = await create('rest', ['biome']);

    expect(files).toContain('biome.json');
    const pkg = await readPackage();
    expect(pkg.scripts.lint).toBe('biome check');
    expect(pkg.devDependencies).toHaveProperty('@biomejs/biome');
  });
});

describe('spa', () => {
  it('creates a TypeScript React app with Tailwind and a Counter by default', async () => {
    const files = await create('spa');

    expect(files).toEqual([
      '.env',
      '.env.example',
      '.gitignore',
      'README.md',
      'index.html',
      'package.json',
      'src/App.tsx',
      'src/components/Counter.tsx',
      'src/index.css',
      'src/main.tsx',
      'tsconfig.json',
      'vite.config.ts',
    ]);
    expect(await read('.env')).toBe('VITE_API_URL=http://localhost:3000\n');
    expect(await read('index.html')).toContain('<title>demo</title>');
    expect(await read('src/App.tsx')).toContain('<Counter />');
    expect(await read('vite.config.ts')).toContain('tailwindcss()');
    expect((await readPackage()).devDependencies).toHaveProperty('tailwindcss');
  });

  it('renders only a heading with --empty', async () => {
    const files = await create('spa', ['vitest'], true);

    expect(files).not.toContain('src/components/Counter.tsx');
    expect(files).not.toContain('src/components/Counter.test.tsx');
    expect(files).toContain('vitest.config.ts');
    expect(await read('src/App.tsx')).toContain('<h1 className="text-3xl font-bold">demo</h1>');
  });

  it('swaps Tailwind for plain CSS', async () => {
    await create('spa', ['css']);

    expect(await read('vite.config.ts')).not.toContain('tailwind');
    expect(await read('src/index.css')).not.toContain('tailwind');
    expect(await read('src/components/Counter.tsx')).toContain("import './Counter.css'");
    expect((await readPackage()).devDependencies).not.toHaveProperty('tailwindcss');
  });

  it('adds a chat component that points at VITE_API_URL', async () => {
    await create('spa', ['chat']);

    expect(await read('src/App.tsx')).toContain('<Counter />\n      <Chat />');
    expect(await read('src/components/Chat.tsx')).toContain('import.meta.env.VITE_API_URL');
    expect(await read('.env')).toBe('VITE_API_URL=http://localhost:3000\n');
    expect(JSON.stringify(await readPackage())).not.toContain('API_KEY');
  });

  it('renders the chat alone with --empty', async () => {
    const files = await create('spa', ['chat', 'css'], true);

    expect(files).toContain('src/components/Chat.css');
    expect(files).not.toContain('src/components/Counter.tsx');
    expect(await read('src/App.tsx')).toContain('<Chat />');
    expect(await read('src/App.tsx')).not.toContain('Counter');
  });

  it('generates JSX without types', async () => {
    const files = await create('spa', ['js', 'vitest']);

    expect(files.filter((file) => /\.tsx?$/.test(file) || file === 'tsconfig.json')).toEqual([]);
    expect(await read('index.html')).toContain('src="/src/main.jsx"');
    expect(await read('src/main.jsx')).toContain('createRoot(root).render(');
    expect(await read('src/main.jsx')).toContain('<App />');

    const pkg = await readPackage();
    expect(pkg.scripts.build).toBe('vite build');
    expect(pkg.devDependencies).not.toHaveProperty('typescript');
    expect(pkg.devDependencies).not.toHaveProperty('@types/react');
  });
});

describe('script', () => {
  it('creates a script with a single main function, tests, lint and env loading by default', async () => {
    const files = await create('script', [], false, true);

    expect(files).toEqual([
      '.env',
      '.env.example',
      '.gitignore',
      'README.md',
      'biome.json',
      'package.json',
      'src/greeting.test.ts',
      'src/greeting.ts',
      'src/main.ts',
      'tsconfig.json',
    ]);
    expect(await read('src/main.ts')).toContain("console.log(greeting('demo'));");
    expect(await read('src/main.ts')).toContain('main().catch(');

    const pkg = await readPackage();
    expect(pkg.scripts.start).toBe('tsx --env-file=.env src/main.ts');
    expect(pkg.scripts.dev).toBe('tsx watch --env-file=.env src/main.ts');
    expect(pkg.skff.options).toEqual(['ts', 'vitest', 'biome']);
  });

  it('keeps only the empty main function with --empty', async () => {
    const files = await create('script', [], true);

    expect(files).not.toContain('src/greeting.ts');
    expect(await read('src/main.ts')).toContain('// Start here.');
  });

  it('adds the configured model and its key for ai, and nothing else', async () => {
    const files = await create('script', ['ai']);

    expect(files).toContain('src/lib/ai.ts');
    expect(await read('.env')).toContain('ANTHROPIC_API_KEY=\n');
    const { dependencies } = await readPackage();
    expect(Object.keys(dependencies)).toEqual(['@ai-sdk/anthropic', 'ai']);
  });

  it('adds the fetch helper and its variables for http', async () => {
    const files = await create('script', ['http', 'js']);

    expect(files).toContain('src/lib/api.js');
    expect(await read('src/lib/api.js')).toContain('export async function api(method, path, body, headers = {}) {');
    expect(await read('.env.example')).toContain('API_URL=\nAPI_KEY=\n');
    expect(await read('src/main.js')).toContain("from './greeting.js'");
    expect((await readPackage()).scripts.start).toBe('node --env-file=.env src/main.js');
  });
});
