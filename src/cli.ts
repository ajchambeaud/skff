#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import * as p from '@clack/prompts';
import { Command } from 'commander';
import pc from 'picocolors';
import { addComponent, addExtras, addRoute, type AddResult, loadProject } from './add.js';
import { SkffError } from './errors.js';
import {
  defaultExtras,
  getTemplate,
  isTemplateName,
  parseTokens,
  resolveOptions,
  selectionToTokens,
  templateNames,
  templates,
} from './options.js';
import { askForName, askForProject, PromptCancelled } from './prompts.js';
import { scaffold } from './scaffold.js';

const { version } = createRequire(import.meta.url)('../package.json') as { version: string };

const packageManagers = ['npm', 'pnpm', 'yarn', 'bun'] as const;
type PackageManager = (typeof packageManagers)[number];

/** Files that may already exist in the target folder without counting as "not empty". */
const ignoredExisting = new Set(['.git', '.DS_Store']);

interface CliOptions {
  opt?: string[];
  empty?: boolean;
  install: boolean;
  git: boolean;
  force?: boolean;
  pm?: string;
}

const interactive = Boolean(process.stdout.isTTY && process.stdin.isTTY);

const program = new Command();

program
  .name('skff')
  .description('Scaffold a ready-to-code project in seconds.')
  .version(version)
  .argument('[template]', `project template: ${templateNames.join(', ')}`)
  .argument('[name]', 'project folder to create ("." for the current folder)')
  .option('-o, --opt <options...>', 'override the template defaults, e.g. --opt js vitest')
  .option('--empty', 'skip the example code, keep only the configured toolchain')
  .option('--no-install', 'do not install dependencies')
  .option('--no-git', 'do not initialize a git repository')
  .option('--force', 'write into a folder that is not empty')
  .option('--pm <name>', `package manager: ${packageManagers.join(', ')}`)
  .addHelpText(
    'after',
    `
Examples:
  $ skff spa my-app                      ts + react + vite + tailwind, with vitest and biome
  $ skff spa my-app --opt js css         override only what differs from the defaults
  $ skff rest my-service --opt zod ai    express API with validation and a configured AI model
  $ skff rest my-service --opt no-biome  leave out a default extra
  $ skff script my-script --opt http     script with a main() and a fetch helper
  $ skff rest . --empty                  bare project in the current folder
  $ skff                                 interactive mode

Inside a project created by skff:
  $ skff add route users                 new route, mounted in the app
  $ skff add component UserCard          new component
  $ skff add vitest zod                  turn on extras after the fact

Run "skff list" to see every template and option.`,
  )
  .action(run);

program.command('list').description('show the templates and their options').action(printList);

program
  .command('add')
  .description('add a route, a component or extras to the skff project in the current folder')
  .argument('<what>', '"route", "component", or an extra such as vitest')
  .argument('[names...]', 'names of the routes or components, or more extras')
  .option('--no-install', 'do not install new dependencies')
  .action(runAdd);

try {
  await program.parseAsync();
} catch (error) {
  if (error instanceof PromptCancelled) {
    p.cancel('Cancelled.');
    process.exit(130);
  }
  if (error instanceof SkffError) {
    console.error(`${pc.red('error')} ${error.message}`);
    process.exit(1);
  }
  throw error;
}

async function run(templateArg: string | undefined, nameArg: string | undefined, options: CliOptions) {
  let template = templateArg;
  let name = nameArg;
  let tokens = options.opt ?? [];
  let empty = options.empty ?? false;

  if (!template) {
    if (!interactive) program.help();
    p.intro(pc.inverse(' skff '));
    const answers = await askForProject();
    ({ template, name, empty } = answers);
    tokens = [...answers.tokens, ...tokens];
  }

  if (!isTemplateName(template)) {
    throw new SkffError(`Unknown template "${template}". Available: ${templateNames.join(', ')}`);
  }
  if (!name) {
    if (!interactive) throw new SkffError(`Missing project name. Usage: skff ${template} <name>`);
    name = await askForName();
  }

  const selection = resolveOptions(template, tokens);
  const pm = resolvePackageManager(options.pm);
  const targetDir = path.resolve(name);
  const projectName = path.basename(targetDir);

  if (!/^[a-z0-9][a-z0-9._-]*$/.test(projectName)) {
    throw new SkffError(
      `"${projectName}" is not a valid project name. Use lowercase letters, digits, "-", "_" and ".".`,
    );
  }
  if (!options.force) await assertEmpty(targetDir);

  await scaffold({ template, name: projectName, targetDir, selection, empty });
  report(`Created ${pc.bold(projectName)} ${pc.dim(`(${selectionToTokens(selection).join(', ')})`)}`);

  let installed = false;
  if (options.install) {
    installed = await step(`Installing dependencies with ${pm}`, () => exec(pm, ['install'], targetDir));
  }
  if (options.git && !(await succeeds('git', ['rev-parse', '--is-inside-work-tree'], targetDir))) {
    await step('Initializing git repository', async () => {
      await exec('git', ['init', '--quiet'], targetDir);
      await exec('git', ['add', '--all'], targetDir);
      // Fails when git has no user configured; the repository is still initialized.
      await succeeds('git', ['commit', '--quiet', '--message', 'Initial commit from skff'], targetDir);
    });
  }

  const nextSteps = [
    targetDir !== process.cwd() && `cd ${path.relative(process.cwd(), targetDir)}`,
    !installed && `${pm} install`,
    selection.extras.ai && 'add your API key to .env',
    selection.extras.http && 'set API_URL and API_KEY in .env',
    template === 'script' ? `${pm} start` : `${pm} run dev`,
  ].filter(Boolean);

  const message = `Next steps:\n${nextSteps.map((line) => `  ${line}`).join('\n')}`;
  if (interactive) p.outro(message);
  else console.log(`\n${message}`);
}

async function runAdd(what: string, names: string[], options: { install: boolean }) {
  const project = await loadProject(process.cwd());
  const results: AddResult[] = [];

  if (what === 'route' || what === 'component') {
    if (names.length === 0) throw new SkffError(`Missing name. Usage: skff add ${what} <name>`);
    for (const name of names) {
      results.push(await (what === 'route' ? addRoute(project, name) : addComponent(project, name)));
    }
  } else {
    results.push(await addExtras(project, [what, ...names]));
  }

  for (const file of results.flatMap((result) => result.created)) report(`Created ${pc.bold(file)}`);
  for (const file of results.flatMap((result) => result.kept)) {
    console.log(pc.dim(`  kept your ${file}`));
  }
  for (const note of results.flatMap((result) => result.notes)) console.log(`  ${note}`);

  if (results.some((result) => result.dependenciesChanged)) {
    const pm = projectPackageManager(project.dir);
    if (options.install) await step(`Installing dependencies with ${pm}`, () => exec(pm, ['install'], project.dir));
    else console.log(`  Run "${pm} install" to install the new dependencies.`);
  }
}

/** The package manager a project already uses, judging by its lockfile. */
function projectPackageManager(dir: string): PackageManager {
  const lockfiles: Array<[string, PackageManager]> = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
  ];
  return lockfiles.find(([file]) => existsSync(path.join(dir, file)))?.[1] ?? 'npm';
}

function printList() {
  for (const name of templateNames) {
    const def = getTemplate(name);
    const defaults = [...Object.values(def.slots).map((choices) => choices[0]), ...defaultExtras(name)];
    console.log(`\n${pc.bold(name)}  ${pc.dim(templates[name].description)}`);
    console.log(`  defaults  ${defaults.join(' ')}`);
    for (const [slot, choices] of Object.entries(def.slots)) {
      console.log(`  ${slot.padEnd(10)}${choices.join(pc.dim(' | '))}`);
    }
    console.log('  extras');
    for (const [extra, { description, variants }] of Object.entries(def.extras)) {
      const variantList = variants ? ` ${pc.dim(`(${variants.map((v) => `${extra}:${v}`).join(', ')})`)}` : '';
      const optOut = def.extras[extra]?.default ? pc.dim(` (default, turn off with no-${extra})`) : '';
      console.log(`    ${extra.padEnd(8)}${description}${variantList}${optOut}`);
    }
  }
  console.log(`\nCreate:  skff <template> <name> [--opt ${pc.dim('<options...>')}] [--empty]`);
  console.log(`Extend:  skff add route ${pc.dim('<name>')} | skff add component ${pc.dim('<Name>')} | skff add ${pc.dim('<extras...>')}\n`);
}

function resolvePackageManager(requested: string | undefined): PackageManager {
  // Set by the package manager when skff runs through npx, pnpm dlx, bunx, ...
  const detected = process.env.npm_config_user_agent?.split('/')[0];
  const [pm = 'npm'] = parseTokens([requested ?? detected ?? 'npm']);
  if ((packageManagers as readonly string[]).includes(pm)) return pm as PackageManager;
  if (requested) {
    throw new SkffError(`Unknown package manager "${requested}". Available: ${packageManagers.join(', ')}`);
  }
  return 'npm';
}

async function assertEmpty(dir: string) {
  const entries = await readdir(dir).catch(() => []);
  const existing = entries.filter((entry) => !ignoredExisting.has(entry));
  if (existing.length > 0) {
    throw new SkffError(
      `${dir} is not empty (found ${existing.slice(0, 3).join(', ')}${existing.length > 3 ? ', ...' : ''}).\n` +
        'Pick another name, or pass --force to write into it anyway.',
    );
  }
}

function report(message: string) {
  if (interactive) p.log.success(message);
  else console.log(message);
}

/** Runs a slow task behind a spinner. A failure is reported but does not abort the scaffold. */
async function step(label: string, task: () => Promise<unknown>): Promise<boolean> {
  const spinner = interactive ? p.spinner() : undefined;
  if (spinner) spinner.start(label);
  else console.log(`${label}...`);
  try {
    await task();
    spinner?.stop(label);
    return true;
  } catch (error) {
    const failure = `${label} failed`;
    if (spinner) spinner.error(failure);
    else console.error(failure);
    console.error(pc.dim(error instanceof Error ? error.message : String(error)));
    return false;
  }
}

function exec(command: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(output.trim() || `${command} exited with code ${code}`));
    });
  });
}

function succeeds(command: string, args: string[], cwd: string): Promise<boolean> {
  return exec(command, args, cwd).then(
    () => true,
    () => false,
  );
}
