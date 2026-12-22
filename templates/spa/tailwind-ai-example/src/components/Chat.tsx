import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useState } from 'react';

// The API key lives on the server: this component only knows the server's URL.
const transport = new DefaultChatTransport({
  api: `${import.meta.env.VITE_API_URL}/chat`,
});

export function Chat() {
  const { messages, sendMessage, status, error } = useChat({ transport });
  const [input, setInput] = useState('');

  return (
    <section className="flex w-full flex-col gap-4">
      <ul className="flex flex-col gap-2">
        {messages.map((message) => (
          <li key={message.id} className="rounded-md bg-slate-100 px-3 py-2">
            <strong>{message.role === 'user' ? 'You' : 'AI'}: </strong>
            {message.parts.map((part, index) =>
              part.type === 'text' ? <span key={index}>{part.text}</span> : null,
            )}
          </li>
        ))}
      </ul>

      {error && <p className="text-red-600">Something went wrong. Is the API running?</p>}

      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!input.trim()) return;
          sendMessage({ text: input });
          setInput('');
        }}
      >
        <input
          className="flex-1 rounded-md border border-slate-300 px-3 py-2"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Say something..."
          aria-label="Message"
        />
        <button
          type="submit"
          className="rounded-md bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-50"
          disabled={status !== 'ready'}
        >
          Send
        </button>
      </form>
    </section>
  );
}
