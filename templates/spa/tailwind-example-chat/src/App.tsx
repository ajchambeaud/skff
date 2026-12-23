import { Chat } from './components/Chat';
import { Counter } from './components/Counter';

export function App() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col items-start gap-6 p-8">
      <h1 className="text-3xl font-bold">{{name}}</h1>
      <Counter />
      <Chat />
    </main>
  );
}
