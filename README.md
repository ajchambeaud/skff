# skff

Scaffold a ready-to-code project in seconds. Built for live coding interviews, where the first five minutes should not go to wiring up a toolchain.

```bash
npx skff spa my-app
npx skff rest my-service
npx skff script my-script
```

Each command creates the project, installs its dependencies and initializes a git repository. Every project comes with tests (Vitest) and with lint and format commands (Biome) already working. Run `npm run dev` and start coding.

> "skff" comes from *scaffold* and is pronounced "skiff".

## Usage

```
skff <template> <name> [--opt <options...>] [--empty]
```

Run `skff` with no arguments for an interactive setup. Inside a project, [`skff add`](#adding-to-an-existing-project) creates routes and components and turns on extras later.

### Templates

| Template | Defaults                                         | What you get                                          |
| -------- | ------------------------------------------------ | ----------------------------------------------------- |
| `spa`    | `ts` `react` `vite` `tailwind` `vitest` `biome`  | A React app with one example component (`Counter`) and its test |
| `rest`   | `ts` `express` `vitest` `biome`                  | An Express API with one example route (`GET /health`) and its test |
| `script` | `ts` `vitest` `biome`                            | A command-line script: one `main()` function in `src/main.ts`, run with `npm start` |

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
| `script` | language  | **`ts`**, `js`      |

Extras add tooling and features. `vitest` and `biome` are on by default; the rest are turned on the same way as any option. Turn a default extra off with `no-<name>`:

```bash
skff rest my-service --opt no-biome            # no linter or formatter
skff spa my-app --opt no-vitest no-biome       # the bare template
```

| Extra | `spa` | `rest` | `script` |
| ----- | ----- | ------ | -------- |
| `vitest` (default) | Vitest, Testing Library and a test for the example component | Vitest, Supertest and a test for each example route | Vitest, ready for your first test |
| `biome` (default) | Biome for linting and formatting (`npm run lint`, `npm run format`) | The same | The same |
| `ai` | — | The AI SDK with the model configured in `src/lib/ai.ts` and the provider key in `.env` | The same |
| `chat` | A chat component built on the AI SDK's `useChat` | A streaming `POST /chat` route (turns on `ai`) | — |
| `zod` | — | Zod, a `validateBody` middleware and an example route that uses it | — |
| `http` | — | — | A typed `fetch` helper with auth and error handling in `src/lib/api.ts` |

```bash
skff rest my-service --opt zod ai
skff spa my-app --opt chat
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
skff rest . --opt zod
```

### Scripts

The `script` template is for exercises that are a program rather than an app, such as consuming an API and printing the result. `src/main.ts` is the only source file: a single `main()` function that is called at the bottom, where a failure is logged and sets a non-zero exit code. There is no example code to delete.

```bash
skff script my-script
cd my-script
npm start        # run once
npm run dev      # run again on every save
```

Both commands load `.env` with Node's `--env-file` flag, so the script reads its configuration from `process.env` without extra code.

```bash
skff script my-script --opt http       # adds the api() helper, API_URL and API_KEY
skff script my-script --opt ai         # adds the configured model and its key
```

With `http`, calling an API is one line per request, and a non-2xx response throws an `ApiError` that carries the status and the parsed body:

```ts
import { ApiError, api } from './lib/api';

const account = await api<Account>('POST', '/v1/accounts', { name: 'Ada' });
```

### Adding to an existing project

Run `skff add` from the root of a project that skff created.

```bash
skff add route users            # src/routes/users.ts, mounted at /users in src/app.ts
skff add component UserCard     # src/components/UserCard.tsx
skff add zod chat               # turn on extras after the fact
```

- `add route` and `add component` also create a test when the project has Vitest. Several names can be given at once.
- Adding an extra installs its dependencies, writes its files and mounts its example routes. It never overwrites a file you already have, and it keeps the versions and scripts your `package.json` already defines.
- The language, framework and styling are chosen when the project is created and cannot be changed with `add`.
- `add route` is for `rest` projects and `add component` for `spa` projects; extras can be added to any template that offers them.

### Validation

The `zod` extra adds `validateBody`, a middleware that checks `req.body` against a schema and responds `400` with the failing fields when it does not match:

```ts
const createItemSchema = z.object({
  name: z.string().min(1),
  quantity: z.number().int().positive().default(1),
});

itemsRouter.post('/', validateBody(createItemSchema), (req, res) => {
  const input: z.infer<typeof createItemSchema> = req.body; // validated, defaults applied
  // ...
});
```

### AI

The `ai` extra is the minimum needed to start on an AI feature: it installs the [AI SDK](https://ai-sdk.dev), which works with several model providers through one API, adds the provider's key to `.env`, and creates `src/lib/ai.ts`, the one place where the model is chosen. Paste your key and import `model` wherever you need it.

```bash
skff rest my-service --opt ai          # Anthropic, reads ANTHROPIC_API_KEY
skff rest my-service --opt ai:openai   # OpenAI, reads OPENAI_API_KEY
```

```ts
import { generateText } from 'ai';
import { model } from './lib/ai';

const { text } = await generateText({ model, prompt: 'Name three colors.' });
```

The `chat` extra is a complete feature on top of that. On `rest` it adds a streaming `POST /chat` route and turns on `ai` if it is not on yet. On `spa` it adds a `Chat` component that talks to the API at `VITE_API_URL`; the API key never reaches the browser. A `rest` project with `chat` is a matching backend: start both and the chat works.

```bash
skff rest my-service --opt chat            # ai (Anthropic) + the chat route
skff rest my-service --opt chat ai:openai  # the same, with OpenAI
skff spa my-app --opt chat
```

### Flags

| Flag            | Description                                         |
| --------------- | --------------------------------------------------- |
| `-o, --opt`     | Override the template defaults and turn on extras   |
| `--empty`       | Skip the example code                               |
| `--no-install`  | Do not install dependencies                         |
| `--no-git`      | Do not initialize a git repository                  |
| `--force`       | Write into a folder that is not empty               |
| `--pm <name>`   | Package manager: `npm`, `pnpm`, `yarn` or `bun`. Defaults to the one that ran skff |

`skff add` accepts `--no-install`.

## What the projects look like

```
my-service/                 my-app/
├── src/                    ├── src/
│   ├── middleware/         │   ├── components/
│   │   └── errors.ts       │   │   └── Counter.tsx
│   ├── routes/             │   ├── App.tsx
│   │   └── health.ts       │   ├── index.css
│   ├── app.ts              │   └── main.tsx
│   └── server.ts           ├── .env
├── .env                    ├── .env.example
├── .env.example            ├── index.html
├── package.json            ├── package.json
└── tsconfig.json           ├── tsconfig.json
                            └── vite.config.ts
```

- `rest` separates `app.ts` (the Express app) from `server.ts` (the listener), so tests can import the app without opening a port. CORS is enabled so a `spa` project can call it.
- `rest` answers errors in JSON: an unknown route gives `404`, and an error thrown in a route, async or not, gives `500` through the handler in `middleware/errors.ts`.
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

Templates live in `templates/<template>/<layer>/`; a layer that several templates use unchanged lives in `templates/shared/`. A project is built by stacking layers: a later layer overrides the files of an earlier one, `package.json` files are merged, `_env.example` files are concatenated, and every file under `src/routes/` is mounted in `app.ts`. Example tests sit next to their source and are only copied when `vitest` is on. Templates are written in TypeScript; the JavaScript flavor is generated by stripping the types.

## License

MIT
