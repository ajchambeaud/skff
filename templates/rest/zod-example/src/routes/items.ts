import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../middleware/validate';

// The schema describes a valid body and is the single source of truth for its type.
const createItemSchema = z.object({
  name: z.string().min(1),
  quantity: z.number().int().positive().default(1),
});

type CreateItem = z.infer<typeof createItemSchema>;
type Item = CreateItem & { id: number };

const items: Item[] = [];

export const itemsRouter = Router();

itemsRouter.get('/', (_req, res) => {
  res.json(items);
});

itemsRouter.post('/', validateBody(createItemSchema), (req, res) => {
  const input: CreateItem = req.body;
  const item = { id: items.length + 1, ...input };
  items.push(item);

  res.status(201).json(item);
});
