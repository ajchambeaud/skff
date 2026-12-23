const API_URL = process.env.API_URL ?? '';
const API_KEY = process.env.API_KEY ?? '';

/** A response outside the 2xx range. `body` holds the parsed error payload, if any. */
export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

/**
 * Calls the API and returns the parsed JSON body, or throws an `ApiError`.
 * Adjust the auth header to what the API expects. `headers` adds to the defaults.
 */
export async function api<T>(method: string, path: string, body?: unknown, headers = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await response.text();
  const parsed: T = text ? JSON.parse(text) : undefined;
  if (!response.ok) {
    const message = `${method} ${path} failed: ${response.status} ${text}`;
    throw new ApiError(response.status, parsed, message);
  }

  return parsed;
}
