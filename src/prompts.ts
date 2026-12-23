import * as p from '@clack/prompts';
import { defaultExtras, getTemplate, templateNames, templates, type TemplateName } from './options.js';

export interface PromptAnswers {
  template: TemplateName;
  name: string;
  tokens: string[];
  empty: boolean;
}

/** Thrown when the user presses Ctrl+C in a prompt. */
export class PromptCancelled extends Error {}

function unwrap<T>(value: T): Exclude<T, symbol> {
  if (p.isCancel(value)) throw new PromptCancelled();
  return value as Exclude<T, symbol>;
}

export async function askForName(): Promise<string> {
  return unwrap(
    await p.text({
      message: 'Project name',
      placeholder: 'my-app',
      validate: (value) => (value?.trim() ? undefined : 'A name is required.'),
    }),
  ).trim();
}

/** The interactive flow that runs when `skff` is called without arguments. */
export async function askForProject(): Promise<PromptAnswers> {
  const template = unwrap(
    await p.select({
      message: 'Template',
      options: templateNames.map((name) => ({ value: name, label: name, hint: templates[name].description })),
    }),
  );
  const name = await askForName();
  const def = getTemplate(template);
  const tokens: string[] = [];

  // Only ask about slots that actually offer a choice.
  for (const [slot, choices] of Object.entries(def.slots)) {
    if (choices.length < 2) continue;
    tokens.push(
      unwrap(
        await p.select({
          message: slot[0]!.toUpperCase() + slot.slice(1),
          options: choices.map((choice) => ({ value: choice, label: choice })),
        }),
      ),
    );
  }

  const extras = unwrap(
    await p.multiselect({
      message: 'Extras (space to toggle)',
      options: Object.entries(def.extras).map(([extra, { description }]) => ({
        value: extra,
        label: extra,
        hint: description,
      })),
      initialValues: defaultExtras(template),
      required: false,
    }),
  );

  // Defaults the user switched off have to be stated, or they would come back.
  for (const extra of defaultExtras(template)) {
    if (!extras.includes(extra)) tokens.push(`no-${extra}`);
  }

  // An extra can build on another one (chat needs ai): ask about that one too.
  for (const extra of [...extras]) {
    for (const required of def.extras[extra]?.requires ?? []) {
      if (!extras.includes(required)) extras.splice(extras.indexOf(extra), 0, required);
    }
  }

  for (const extra of extras) {
    const variants = def.extras[extra]?.variants;
    if (!variants) {
      tokens.push(extra);
      continue;
    }
    const variant = unwrap(
      await p.select({
        message: `Provider for ${extra}`,
        options: variants.map((choice) => ({ value: choice, label: choice })),
      }),
    );
    tokens.push(`${extra}:${variant}`);
  }

  const example = unwrap(await p.confirm({ message: 'Include example code?', initialValue: true }));

  return { template, name, tokens, empty: !example };
}
