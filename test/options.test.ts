import { describe, expect, it } from 'vitest';
import { resolveOptions, selectionToTokens } from '../src/options.js';

describe('resolveOptions', () => {
  it('uses the template defaults when no option is given', () => {
    expect(selectionToTokens(resolveOptions('spa'))).toEqual(['ts', 'react', 'vite', 'tailwind']);
    expect(selectionToTokens(resolveOptions('rest'))).toEqual(['ts', 'express']);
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
    expect(resolveOptions('rest', ['vitest', 'ai']).extras).toEqual({ vitest: true, ai: 'anthropic' });
    expect(resolveOptions('rest', ['ai:openai']).extras).toEqual({ ai: 'openai' });
    expect(resolveOptions('spa', ['chat']).extras).toEqual({ chat: true });
  });

  it('turns on the extras another extra builds on, keeping an explicit variant', () => {
    expect(resolveOptions('rest', ['chat']).extras).toEqual({ ai: 'anthropic', chat: true });
    expect(resolveOptions('rest', ['chat', 'ai:openai']).extras).toEqual({ ai: 'openai', chat: true });
    expect(selectionToTokens(resolveOptions('rest', ['biome', 'chat']))).toEqual([
      'ts',
      'express',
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
