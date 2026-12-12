// Yazılar listesindeki aramanın metin kısmı: gövdesinde ya da özetinde aranan kelimelerin hepsi geçen yazılar.
import type { APIRoute } from 'astro';
import { searchPostBodies } from '../../../lib/server/post-list';

export const GET: APIRoute = ({ url }) => Response.json({ ids: searchPostBodies((url.searchParams.get('q') ?? '').slice(0, 120)) });
