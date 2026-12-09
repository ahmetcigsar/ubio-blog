// Uygulama simgeleri: favicon.svg'den istenen boyutta PNG üretilir (ana ekran, paylaşım menüsü).
import { Resvg } from '@resvg/resvg-js';
import svg from '../../assets/icon.svg?raw';

const cache = new Map<string, Uint8Array>();

/** maskable: Android'in yuvarlak/kare kırpmasına uygun, kenarları dolu ve içeriği güvenli alanda. */
export function iconPng(size: number, maskable = false) {
  const key = `${size}:${maskable}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const source = maskable
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#04050c"/><g transform="translate(8 8) scale(0.75)">${inner}</g></svg>`
    : svg;
  const png = new Resvg(source, { fitTo: { mode: 'width', value: size } }).render().asPng();
  cache.set(key, png);
  return png;
}

export const pngResponse = (png: Uint8Array) =>
  new Response(png as BodyInit, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' } });
