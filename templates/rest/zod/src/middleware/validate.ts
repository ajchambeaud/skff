import type { RequestHandler } from 'express';
import { type ZodType, z } from 'zod';

/**
 * Validates `req.body` against a schema. On success the body is replaced by the
 * parsed value (defaults applied, unknown keys removed); otherwise it responds 400.
 */
export function validateBody(schema: ZodType): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({
        error: 'Invalid request body',
        issues: z.flattenError(result.error).fieldErrors,
      });
      return;
    }

    req.body = result.data;
    next();
  };
}
