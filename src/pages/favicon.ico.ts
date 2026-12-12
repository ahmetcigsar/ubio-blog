// /favicon.ico: SVG simgeyi tanımayan istemciler (eski tarayıcılar, bazı RSS okuyucular ve botlar) bu adresi
// kendiliğinden ister. Simge site simgesinden üretilen 48 piksellik PNG'dir; ICO kabı PNG taşıyabilir.
import { iconPng } from '../lib/server/icons';
import { getSetting } from '../lib/server/site-settings';

let ico: { version: string; data: Uint8Array } | undefined;
function build() {
  const png = iconPng(48);
  const head = new DataView(new ArrayBuffer(22));
  head.setUint16(2, 1, true); // tür: simge
  head.setUint16(4, 1, true); // görsel sayısı
  head.setUint8(6, 48); // genişlik
  head.setUint8(7, 48); // yükseklik
  head.setUint16(10, 1, true); // renk düzlemi
  head.setUint16(12, 32, true); // piksel başına bit
  head.setUint32(14, png.byteLength, true);
  head.setUint32(18, 22, true); // PNG'nin dosyadaki yeri
  const out = new Uint8Array(22 + png.byteLength);
  out.set(new Uint8Array(head.buffer), 0);
  out.set(png, 22);
  return out;
}

export const GET = () => {
  const version = getSetting('siteIconV') ?? '';
  if (ico?.version !== version) ico = { version, data: build() };
  return new Response(ico.data as BodyInit, { headers: { 'Content-Type': 'image/x-icon', 'Cache-Control': 'public, max-age=604800' } });
};
