import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../app';

describe('POST /items', () => {
  it('creates an item and applies the schema defaults', async () => {
    const response = await request(app).post('/items').send({ name: 'Pen' });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ name: 'Pen', quantity: 1 });
  });

  it('rejects a body that does not match the schema', async () => {
    const response = await request(app).post('/items').send({ name: '', quantity: 'many' });

    expect(response.status).toBe(400);
    expect(Object.keys(response.body.issues)).toEqual(['name', 'quantity']);
  });
});
