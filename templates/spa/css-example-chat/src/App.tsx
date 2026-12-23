import { Chat } from './components/Chat';
import { Counter } from './components/Counter';

export function App() {
  return (
    <main className="page">
      <h1>{{name}}</h1>
      <Counter />
      <Chat />
    </main>
  );
}
