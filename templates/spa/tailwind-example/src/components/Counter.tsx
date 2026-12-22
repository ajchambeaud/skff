import { useState } from 'react';

export function Counter() {
  const [count, setCount] = useState(0);

  return (
    <button
      type="button"
      className="rounded-md bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700"
      onClick={() => setCount((current) => current + 1)}
    >
      Count is {count}
    </button>
  );
}
