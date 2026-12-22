import { useState } from 'react';
import './Counter.css';

export function Counter() {
  const [count, setCount] = useState(0);

  return (
    <button type="button" className="counter" onClick={() => setCount((current) => current + 1)}>
      Count is {count}
    </button>
  );
}
