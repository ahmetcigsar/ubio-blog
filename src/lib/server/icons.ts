// Uygulama simgeleri: site simgesinden istenen boyutta PNG üretilir (sekme, ana ekran, paylaşım menüsü).
// Simge Site → Görünüm'den yüklenebilir; yüklenmemişse sitenin kendi işareti (assets/icon.svg) kullanılır.
import { Resvg } from '@resvg/resvg-js';
import builtin from '../../assets/icon.svg?raw';
import { getSetting } from './site-settings';

const cache = new Map<string, Uint8Array>();

/** Yüklenen simge SVG ise kendisi; resimse 64×64'lük bir SVG'nin içine yerleştirilir (kare kırpılır). */
export function iconSvg() {
  const custom = getSetting('siteIcon');
  if (!custom) return builtin;
  if (custom.startsWith('<') || custom.startsWith('﻿')) return custom;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64"><image width="64" height="64" preserveAspectRatio="xMidYMid slice" href="${custom}" xlink:href="${custom}"/></svg>`;
}

/** maskable: Android'in yuvarlak/kare kırpmasına uygun, kenarları dolu ve içeriği güvenli alanda. */
export function iconPng(size: number, maskable = false) {
  const version = getSetting('siteIconV') ?? '';
  const key = `${version}:${size}:${maskable}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const svg = iconSvg();
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  // İç kısım, kaynağın kendi viewBox'ıyla iç içe bir <svg> olarak taşınır: yüklenen simgenin ölçüsü ne olursa olsun sığar.
  const viewBox = svg.match(/<svg[^>]*\sviewBox="([^"]+)"/)?.[1];
  const nested = viewBox ? `<svg viewBox="${viewBox}" width="48" height="48" x="8" y="8">${inner}</svg>` : `<g transform="translate(8 8) scale(0.75)">${inner}</g>`;
  const source = maskable
    ? `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64"><rect width="64" height="64" fill="#04050c"/>${nested}</svg>`
    : svg;
  let png: Uint8Array;
  try {
    png = new Resvg(source, { fitTo: { mode: 'width', value: size } }).render().asPng();
  } catch (err) {
    // Bozuk bir simge yüklendiyse site kendi işaretine döner.
    console.error('[simge]', err);
    png = new Resvg(builtin, { fitTo: { mode: 'width', value: size } }).render().asPng();
  }
  if (cache.size > 40) cache.clear();
  cache.set(key, png);
  return png;
}

export const pngResponse = (png: Uint8Array) =>
  new Response(png as BodyInit, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' } });
