import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql, one } from '../db.js';
import { AppError } from '../errors.js';
import { instagramBriefs } from '../services/instagram.js';
export async function instagramRoutes(app: FastifyInstance) {
 app.get('/api/instagram', instagramBriefs);
 app.patch('/api/instagram/:id', async req => {
  const id = z.object({ id: z.string().uuid() }).parse(req.params).id;
  const { status } = z.object({ status: z.enum(['new', 'used', 'dismissed']) }).parse(req.body);
  const row = await one(sql`UPDATE instagram_briefs SET status=${status},updated_at=now() WHERE id=${id}::uuid RETURNING *`);
  if (!row) throw new AppError(404, 'Бриф не найден');
  return row;
 });
}
