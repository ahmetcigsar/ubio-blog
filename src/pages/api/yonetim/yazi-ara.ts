// Yazılar listesindeki aramanın metin kısmı: gövdesinde ya da özetinde aranan kelimelerin hepsi geçen yazılar
// ve her biri için eşleşmenin geçtiği yerden kısa bir alıntı.
import type { APIRoute } from 'astro';
import { searchPostBodies } from '../../../lib/server/post-list';

export const GET: APIRoute = ({ url }) => Response.json({ hits: searchPostBodies((url.searchParams.get('q') ?? '').slice(0, 120)) });
