import type { APIRoute } from 'astro';
import { sql } from 'drizzle-orm';
import { db } from '../db';

export const GET: APIRoute = () => {
  db.run(sql`select 1`);
  return new Response('ok');
};
