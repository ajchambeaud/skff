import type { ErrorRequestHandler, RequestHandler } from 'express';

/** Answers any request that no route handled. Register it after every route. */
export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
};

/**
 * Turns an error thrown in a route (sync or async) into a JSON response.
 * Express recognizes an error handler by its four parameters, so keep `_next`.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // Errors such as a malformed JSON body carry their own 4xx status.
  const status = typeof err?.status === 'number' ? err.status : 500;
  if (status >= 500) console.error(err);

  res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
};
