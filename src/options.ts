import { SkffError } from './errors.js';

export interface ExtraDef {
  description: string;
  /** Selectable with `name:variant`. The first variant is the default. */
  variants?: readonly string[];
  /** Other extras this one builds on. They are turned on with it. */
  requires?: readonly string[];
  /** On unless the user opts out with `no-<name>`. */
  default?: boolean;
}

export interface TemplateDef {
  description: string;
  /** Each slot holds mutually exclusive choices. The first choice is the default. */
  slots: Readonly<Record<string, readonly string[]>>;
  /** Opt-in additions, off by default. */
  extras: Readonly<Record<string, ExtraDef>>;
}

export const templates = {
  spa: {
    description: 'Single-page app',
    slots: {
      language: ['ts', 'js'],
      framework: ['react'],
      bundler: ['vite'],
      styling: ['tailwind', 'css'],
    },
    extras: {
      vitest: { description: 'Vitest + Testing Library', default: true },
      chat: { description: 'Chat component (AI SDK useChat) that talks to the API at VITE_API_URL' },
      biome: { description: 'Biome for linting and formatting', default: true },
    },
  },
  rest: {
    description: 'REST API',
    slots: {
      language: ['ts', 'js'],
      framework: ['express'],
    },
    extras: {
      vitest: { description: 'Vitest + Supertest', default: true },
      ai: { description: 'AI SDK with the model configured in src/lib/ai.ts', variants: ['anthropic', 'openai'] },
      chat: { description: 'Streaming POST /chat route', requires: ['ai'] },
      zod: { description: 'Zod with a body-validation middleware' },
      biome: { description: 'Biome for linting and formatting', default: true },
    },
  },
  script: {
    description: 'Command-line script',
    slots: {
      language: ['ts', 'js'],
    },
    extras: {
      vitest: { description: 'Vitest', default: true },
      ai: { description: 'AI SDK with the model configured in src/lib/ai.ts', variants: ['anthropic', 'openai'] },
      http: { description: 'Typed fetch helper with auth and error handling in src/lib/api.ts' },
      biome: { description: 'Biome for linting and formatting', default: true },
    },
  },
} as const satisfies Record<string, TemplateDef>;

export type TemplateName = keyof typeof templates;

export const templateNames = Object.keys(templates) as TemplateName[];

export function isTemplateName(value: string): value is TemplateName {
  return Object.hasOwn(templates, value);
}

export function getTemplate(name: TemplateName): TemplateDef {
  return templates[name];
}

/** The resolved choice for every slot, plus the extras that were turned on. */
export interface Selection {
  slots: Record<string, string>;
  extras: Record<string, string | true>;
}

/** Every token `--opt` accepts for a template. */
export function availableOptions(template: TemplateName): string[] {
  const def = getTemplate(template);
  const extras = Object.entries(def.extras).flatMap(([name, extra]) => [
    name,
    ...(extra.variants ?? []).map((variant) => `${name}:${variant}`),
  ]);
  const optOuts = defaultExtras(template).map((name) => `no-${name}`);
  return [...Object.values(def.slots).flat(), ...extras, ...optOuts];
}

/** The extras a new project gets without asking for them. */
export function defaultExtras(template: TemplateName): string[] {
  const def = getTemplate(template);
  return Object.keys(def.extras).filter((name) => def.extras[name]!.default);
}

/** Accepts `--opt js css`, `--opt js,css` and any mix of the two. */
export function parseTokens(raw: readonly string[]): string[] {
  return raw
    .flatMap((value) => value.split(/[\s,]+/))
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Applies `--opt` tokens as overrides on top of the template defaults.
 *
 * Pass `defaultExtras: false` to read back the options stored in a project, which
 * list exactly what the project has.
 */
export function resolveOptions(
  template: TemplateName,
  rawTokens: readonly string[] = [],
  { defaultExtras: applyDefaults = true }: { defaultExtras?: boolean } = {},
): Selection {
  const def = getTemplate(template);
  const slots = Object.fromEntries(Object.entries(def.slots).map(([slot, choices]) => [slot, choices[0]!]));
  const explicit = new Map<string, string>();
  const extras: Selection['extras'] = {};
  if (applyDefaults) {
    for (const name of defaultExtras(template)) extras[name] = def.extras[name]!.variants?.[0] ?? true;
  }
  const explicitExtras = new Set<string>();

  for (const token of parseTokens(rawTokens)) {
    if (token.startsWith('no-') && Object.hasOwn(def.extras, token.slice(3))) {
      delete extras[token.slice(3)];
      continue;
    }

    const slot = Object.keys(def.slots).find((key) => def.slots[key]!.includes(token));
    if (slot) {
      const previous = explicit.get(slot);
      if (previous && previous !== token) {
        throw new SkffError(`Options "${previous}" and "${token}" conflict: both set the ${slot}.`);
      }
      explicit.set(slot, token);
      slots[slot] = token;
      continue;
    }

    const [name = '', variant, ...rest] = token.split(':');
    const extra = Object.hasOwn(def.extras, name) ? def.extras[name] : undefined;
    if (!extra || rest.length > 0) {
      throw new SkffError(
        `Unknown option "${token}" for the ${template} template.\nAvailable: ${availableOptions(template).join(', ')}`,
      );
    }
    if (variant !== undefined && !extra.variants?.includes(variant)) {
      const hint = extra.variants
        ? `Available: ${extra.variants.map((v) => `${name}:${v}`).join(', ')}`
        : `Use "${name}" on its own.`;
      throw new SkffError(`Unknown variant "${token}" for the ${template} template. ${hint}`);
    }

    const value = extra.variants ? (variant ?? extra.variants[0]!) : true;
    if (explicitExtras.has(name) && extras[name] !== value) {
      throw new SkffError(`Option "${name}" was given more than once with different variants.`);
    }
    explicitExtras.add(name);
    extras[name] = value;
  }

  for (const name of Object.keys(extras)) {
    for (const required of def.extras[name]!.requires ?? []) {
      if (!Object.hasOwn(extras, required)) extras[required] = def.extras[required]!.variants?.[0] ?? true;
    }
  }

  // List the extras in the order the template declares them, whatever order they were typed in.
  const ordered = Object.fromEntries(
    Object.keys(def.extras)
      .filter((name) => Object.hasOwn(extras, name))
      .map((name) => [name, extras[name]!]),
  );
  return { slots, extras: ordered };
}

/** The `--opt` tokens that recreate a selection from scratch, including opt-outs of default extras. */
export function creationTokens(template: TemplateName, selection: Selection): string[] {
  const optOuts = defaultExtras(template)
    .filter((name) => !Object.hasOwn(selection.extras, name))
    .map((name) => `no-${name}`);
  return [...selectionToTokens(selection), ...optOuts];
}

/** The selection as `--opt` tokens, e.g. `['ts', 'express', 'ai:openai']`. */
export function selectionToTokens(selection: Selection): string[] {
  return [
    ...Object.values(selection.slots),
    ...Object.entries(selection.extras).map(([name, value]) => (value === true ? name : `${name}:${value}`)),
  ];
}
