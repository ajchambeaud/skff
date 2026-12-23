import { openai } from '@ai-sdk/openai';

// The one place to change the model. The provider reads OPENAI_API_KEY from the environment.
// Pass it to the AI SDK: `generateText({ model, prompt })` or `streamText({ model, messages })`.
export const model = openai('gpt-5.6');
