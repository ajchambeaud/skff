import {
  convertToModelMessages,
  pipeUIMessageStreamToResponse,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from 'ai';
import { Router } from 'express';
import { model } from '../lib/ai';

export const chatRouter = Router();

// Streams the reply in the format the AI SDK's `useChat` hook consumes.
chatRouter.post('/', async (req, res) => {
  const { messages }: { messages: UIMessage[] } = req.body;

  const result = streamText({
    model,
    instructions: 'You are a helpful assistant.',
    messages: await convertToModelMessages(messages),
  });

  await pipeUIMessageStreamToResponse({
    response: res,
    stream: toUIMessageStream({ stream: result.stream }),
  });
});
