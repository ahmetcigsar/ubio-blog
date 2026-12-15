// Ziyaretçinin gerçek IP adresi. Hız sınırları, spam engeli ve site parolası bu adrese göre çalışır; bu yüzden
// başlıklara körü körüne güvenilmez: Cloudflare'in başlığı yalnızca isteği gerçekten Cloudflare getirdiyse,
// X-Forwarded-For ise yalnızca isteği yerel bir vekil (Traefik) getirdiyse okunur.
import { BlockList, isIP } from 'node:net';
import { ON_CLOUDFLARE } from '@platform/runtime';

// https://www.cloudflare.com/ips (Aralık 2026). Liste değişirse buraya eklenir.
const CLOUDFLARE = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
  '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
];
// Aynı makinedeki ya da Docker ağındaki vekiller.
const LOCAL = ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '100.64.0.0/10', '::1/128', 'fc00::/7', 'fe80::/10'];

const list = (cidrs: string[]) => {
  const b = new BlockList();
  for (const c of cidrs) {
    const [net, bits] = c.split('/');
    b.addSubnet(net!, Number(bits), isIP(net!) === 6 ? 'ipv6' : 'ipv4');
  }
  return b;
};
const cloudflare = list(CLOUDFLARE);
const local = list(LOCAL);

/** `::ffff:1.2.3.4` biçimindeki IPv4 adresini düz IPv4'e çevirir; geçersiz adres için boş döner. */
export function normalizeIp(raw: string | null | undefined) {
  const v = (raw ?? '').trim().replace(/^\[|\]$/g, '').replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
  return isIP(v) ? v : '';
}

const inList = (b: BlockList, ip: string) => {
  const kind = isIP(ip);
  return kind !== 0 && b.check(ip, kind === 6 ? 'ipv6' : 'ipv4');
};
export const isCloudflareIp = (ip: string) => inList(cloudflare, ip);
export const isLocalIp = (ip: string) => inList(local, ip);

/**
 * İstemci adresi:
 * 1. Bağlantı yerel bir vekilden geliyorsa (Traefik) X-Forwarded-For sağdan okunur ve yerel olmayan ilk girdi,
 *    yani vekillerimize bağlanan adres alınır. Ziyaretçinin kendi yazdığı soldaki girdiler dikkate alınmaz.
 * 2. Bu adres Cloudflare'inse ziyaretçinin adresi `cf-connecting-ip`'tedir.
 * 3. Değilse (sunucuya Cloudflare atlanarak gelinmiş) bağlanan adresin kendisi kullanılır.
 */
export function clientIp(headers: Headers, socketAddress: string | undefined, onCloudflare: boolean = ON_CLOUDFLARE) {
  // Site Cloudflare'de çalışıyorsa isteği her zaman o getirir ve başlığı kendisi yazar.
  if (onCloudflare) return normalizeIp(headers.get('cf-connecting-ip')) || 'unknown';
  const peer = peerAddress(headers, socketAddress);
  if (peer && isCloudflareIp(peer)) return normalizeIp(headers.get('cf-connecting-ip')) || peer;
  return peer || 'unknown';
}

/** Sunucumuza (ya da yerel vekile) bağlanan adres: yukarıdaki 1. adım. */
function peerAddress(headers: Headers, socketAddress: string | undefined) {
  const socket = normalizeIp(socketAddress);
  if (socket && !isLocalIp(socket)) return socket;
  const forwarded = (headers.get('x-forwarded-for') ?? '').split(',').map(normalizeIp).filter(Boolean);
  return forwarded.findLast((ip) => !isLocalIp(ip)) ?? forwarded[0] ?? socket;
}

/** Ziyaretçinin ülkesi (iki harf, örn. TR; Tor için T1). Başlık yalnızca istek gerçekten Cloudflare'den geldiyse okunur. */
export function clientCountry(headers: Headers, socketAddress: string | undefined, onCloudflare: boolean = ON_CLOUDFLARE) {
  const peer = onCloudflare ? null : peerAddress(headers, socketAddress);
  if (!onCloudflare && (!peer || !isCloudflareIp(peer))) return null;
  const c = (headers.get('cf-ipcountry') ?? '').toUpperCase();
  return /^[A-Z][A-Z0-9]$/.test(c) && c !== 'XX' ? c : null;
}
