import { anthropic } from '@ai-sdk/anthropic';

// The one place to change the model. The provider reads ANTHROPIC_API_KEY from the environment.
export const model = anthropic('claude-opus-5-6');
