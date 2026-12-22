# skff

Scaffold a ready-to-code project in seconds. Built for live coding interviews, where the first five minutes should not go to wiring up a toolchain.

```bash
npx skff spa my-app
npx skff rest my-service
```

Each command creates the project, installs its dependencies and initializes a git repository. Run `npm run dev` and start coding.

> "skff" comes from *scaffold* and is pronounced "skiff".

## Usage

```
skff <template> <name> [--opt <options...>] [--empty]
```

Run `skff` with no arguments for an interactive setup.

### Templates

| Template | Defaults                           | What you get                                         |
| -------- | ---------------------------------- | ---------------------------------------------------- |
| `spa`    | `ts` `react` `vite` `tailwind`     | A React app with one example component (`Counter`)   |
| `rest`   | `ts` `express`                     | An Express API with one example route (`GET /health`) |

### Options

`--opt` overrides the defaults, so you only type what differs from them. Options can be separated by spaces or commas.

```bash
skff spa my-app                    # ts + react + vite + tailwind
skff spa my-app --opt js           # js + react + vite + tailwind
skff spa my-app --opt js css       # js + react + vite + plain CSS
skff rest my-service --opt js      # js + express
```

| Template | Slot      | Choices             |
| -------- | --------- | ------------------- |
| `spa`    | language  | **`ts`**, `js`      |
| `spa`    | styling   | **`tailwind`**, `css` |
| `rest`   | language  | **`ts`**, `js`      |

Extras are off by default and are turned on the same way:

| Extra    | `spa`                                                    | `rest`                                              |
| -------- | -------------------------------------------------------- | --------------------------------------------------- |
| `vitest` | Vitest, Testing Library and a test for the example component | Vitest, Supertest and a test for the example route |
| `ai`     | A chat component built on the AI SDK's `useChat`         | The AI SDK and a streaming `POST /chat` route       |

```bash
skff rest my-service --opt vitest ai
skff spa my-app --opt vitest ai
```

Run `skff list` to print every template and option.

### Starting from scratch

`--empty` keeps the configured toolchain and leaves out the example code, for when the exercise asks you to start from nothing.

```bash
skff rest my-service --empty       # the server listens, with no routes
skff spa my-app --empty            # the app renders a heading and nothing else
```

Use `.` as the name to scaffold into the current folder, for example a repository the interviewer already created:

```bash
skff rest . --opt vitest
```

### AI

The `ai` extra uses the [AI SDK](https://ai-sdk.dev), which works with several model providers through one API.

On `rest`, it installs the SDK, adds the provider's key to `.env`, and creates `src/lib/ai.ts` (the one place where the model is chosen) and a streaming `POST /chat` route.

```bash
skff rest my-service --opt ai          # Anthropic, reads ANTHROPIC_API_KEY
skff rest my-service --opt ai:openai   # OpenAI, reads OPENAI_API_KEY
```

On `spa`, it adds a `Chat` component that talks to the API at `VITE_API_URL`. The API key never reaches the browser. A `rest` project created with `--opt ai` is a matching backend: start both and the chat works.

### Flags

| Flag            | Description                                         |
| --------------- | --------------------------------------------------- |
| `-o, --opt`     | Override the template defaults and turn on extras   |
| `--empty`       | Skip the example code                               |
| `--no-install`  | Do not install dependencies                         |
| `--no-git`      | Do not initialize a git repository                  |
| `--force`       | Write into a folder that is not empty               |
| `--pm <name>`   | Package manager: `npm`, `pnpm`, `yarn` or `bun`. Defaults to the one that ran skff |

## What the projects look like

```
my-service/                 my-app/
├── src/                    ├── src/
│   ├── routes/             │   ├── components/
│   │   └── health.ts       │   │   └── Counter.tsx
│   ├── app.ts              │   ├── App.tsx
│   └── server.ts           │   ├── index.css
├── .env                    │   └── main.tsx
├── .env.example            ├── index.html
├── package.json            ├── package.json
└── tsconfig.json           ├── tsconfig.json
                            └── vite.config.ts
```

- `rest` separates `app.ts` (the Express app) from `server.ts` (the listener), so tests can import the app without opening a port. CORS is enabled so a `spa` project can call it.
- `spa` ships a `.env` with `VITE_API_URL=http://localhost:3000`, the address of a `rest` project. Read it with `import.meta.env.VITE_API_URL`.
- `rest` loads its `.env` with Node's built-in `--env-file` flag; there is no `dotenv` dependency.
- `.env` is gitignored and `.env.example` is committed.

## Requirements

Node.js 22.12 or later, on macOS or Linux. Node.js 26 (the current LTS) is recommended.

The `spa` tests run on jsdom, which needs Node.js 22.22, 24.15, or 26 and later.

## Development

```bash
npm install
npm test          # unit tests
npm run build     # compile to dist/
node dist/cli.js spa /tmp/my-app
```

Templates live in `templates/<template>/<layer>/`. A project is built by stacking layers: a later layer overrides the files of an earlier one, `package.json` files are merged, and `_env.example` files are concatenated. Templates are written in TypeScript; the JavaScript flavor is generated by stripping the types.

## License

MIT
