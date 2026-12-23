import { describe, expect, it } from 'vitest';
import { creationTokens, resolveOptions, selectionToTokens } from '../src/options.js';

/** Without the extras that are on by default, to test one thing at a time. */
const bare = { defaultExtras: false };

describe('resolveOptions', () => {
  it('uses the template defaults when no option is given', () => {
    expect(selectionToTokens(resolveOptions('spa'))).toEqual(['ts', 'react', 'vite', 'tailwind', 'vitest', 'biome']);
    expect(selectionToTokens(resolveOptions('rest'))).toEqual(['ts', 'express', 'vitest', 'biome']);
  });

  it('overrides only the slot an option belongs to', () => {
    expect(resolveOptions('spa', ['js']).slots).toEqual({
      language: 'js',
      framework: 'react',
      bundler: 'vite',
      styling: 'tailwind',
    });
  });

  it('accepts options separated by spaces, commas or both', () => {
    const expected = resolveOptions('spa', ['js', 'css', 'vitest']);
    expect(resolveOptions('spa', ['js,css,vitest'])).toEqual(expected);
    expect(resolveOptions('spa', ['JS, css', 'vitest'])).toEqual(expected);
  });

  it('accepts restating a default', () => {
    expect(resolveOptions('spa', ['ts', 'react', 'vite', 'tailwind'])).toEqual(resolveOptions('spa'));
  });

  it('turns extras on and applies the default variant', () => {
    expect(resolveOptions('rest', ['ai']).extras).toEqual({ vitest: true, ai: 'anthropic', biome: true });
    expect(resolveOptions('rest', ['ai:openai'], bare).extras).toEqual({ ai: 'openai' });
    expect(resolveOptions('spa', ['chat'], bare).extras).toEqual({ chat: true });
  });

  it('turns default extras off with no-<name>', () => {
    expect(resolveOptions('rest', ['no-vitest']).extras).toEqual({ biome: true });
    expect(resolveOptions('spa', ['no-vitest', 'no-biome']).extras).toEqual({});
    expect(creationTokens('rest', resolveOptions('rest', ['no-biome', 'zod']))).toEqual([
      'ts',
      'express',
      'vitest',
      'zod',
      'no-biome',
    ]);
    expect(() => resolveOptions('rest', ['no-tailwind'])).toThrow(/Unknown option "no-tailwind"/);
  });

  it('reads stored options back without adding defaults', () => {
    expect(resolveOptions('rest', ['ts', 'express'], bare).extras).toEqual({});
    expect(resolveOptions('rest', ['vitest', 'vitest']).extras).toEqual({ vitest: true, biome: true });
  });

  it('turns on the extras another extra builds on, keeping an explicit variant', () => {
    expect(resolveOptions('rest', ['chat'], bare).extras).toEqual({ ai: 'anthropic', chat: true });
    expect(resolveOptions('rest', ['chat', 'ai:openai'], bare).extras).toEqual({ ai: 'openai', chat: true });
    expect(selectionToTokens(resolveOptions('rest', ['chat']))).toEqual([
      'ts',
      'express',
      'vitest',
      'ai:anthropic',
      'chat',
      'biome',
    ]);
  });

  it('rejects two options for the same slot', () => {
    expect(() => resolveOptions('spa', ['ts', 'js'])).toThrow(/conflict: both set the language/);
  });

  it('rejects unknown options and lists the available ones', () => {
    expect(() => resolveOptions('rest', ['tailwind'])).toThrow(/Unknown option "tailwind".*\n.*express/);
    expect(() => resolveOptions('rest', ['constructor'])).toThrow(/Unknown option/);
  });

  it('rejects unknown or unsupported variants', () => {
    expect(() => resolveOptions('rest', ['ai:gemini'])).toThrow(/Unknown variant "ai:gemini"/);
    expect(() => resolveOptions('spa', ['chat:openai'])).toThrow(/Use "chat" on its own/);
    expect(() => resolveOptions('spa', ['ai'])).toThrow(/Unknown option "ai"/);
    expect(() => resolveOptions('rest', ['ai', 'ai:openai'])).toThrow(/more than once/);
  });
});
