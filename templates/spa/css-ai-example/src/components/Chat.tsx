import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useState } from 'react';
import './Chat.css';

// The API key lives on the server: this component only knows the server's URL.
const transport = new DefaultChatTransport({
  api: `${import.meta.env.VITE_API_URL}/chat`,
});

export function Chat() {
  const { messages, sendMessage, status, error } = useChat({ transport });
  const [input, setInput] = useState('');

  return (
    <section className="chat">
      <ul className="chat-messages">
        {messages.map((message) => (
          <li key={message.id}>
            <strong>{message.role === 'user' ? 'You' : 'AI'}: </strong>
            {message.parts.map((part, index) =>
              part.type === 'text' ? <span key={index}>{part.text}</span> : null,
            )}
          </li>
        ))}
      </ul>

      {error && <p className="chat-error">Something went wrong. Is the API running?</p>}

      <form
        className="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!input.trim()) return;
          sendMessage({ text: input });
          setInput('');
        }}
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Say something..."
          aria-label="Message"
        />
        <button type="submit" disabled={status !== 'ready'}>
          Send
        </button>
      </form>
    </section>
  );
}
