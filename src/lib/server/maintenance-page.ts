// Bakım sayfası: seçilen şablonda (minimalist, maksimalist, fütüristik) tek parça HTML. Ziyaretçiye ara katmandaki
// kapı (gate.ts) 503 ile, panele önizleme olarak (yonetim/bakim-onizleme) 200 ile verilir. Sayfa sitenin geri
// kalanından bağımsızdır: kendi stilini ve sayacını taşır, yalnızca yazı tipini ve görselleri siteden alır.
import { createHash } from 'node:crypto';
import fontLatin from '../../assets/fonts/mona-sans-latin.woff2?url';
import fontLatinExt from '../../assets/fonts/mona-sans-latin-ext.woff2?url';
import fontTurkish from '../../assets/fonts/site-sans-turkish.woff2?url';
import { dirOf, intlTag, localSetting, t, type Locale } from '../i18n';
import { describeLink, isSocial, type Social } from '../social';
import type { MaintenancePage, MaintenanceTemplate } from '../maintenance';
import { getAvatar, getSettings, listLinks } from './content';
import { imageUrl } from './images';
import { maintenancePage, maintenanceSince } from './site-settings';

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Sayfanın içeriği. Önizlemede paneldeki kaydedilmemiş değerler buraya gelir. */
export interface MaintenanceContent {
  page: MaintenancePage;
  head: string;
  text: string;
  since: string | null;
}

/** Kayıtlı ayarlardan bir dildeki içerik. */
export function maintenanceContent(locale: Locale): MaintenanceContent {
  const s = getSettings();
  const d = t(locale);
  return {
    page: maintenancePage(),
    head: localSetting(s, 'maintenanceHead', locale) || d.maintenanceTitle,
    text: localSetting(s, 'maintenance', locale) || d.maintenanceText,
    since: maintenanceSince(),
  };
}

interface View {
  locale: Locale;
  d: ReturnType<typeof t>;
  name: string;
  avatar: string | null;
  socials: Social[];
  head: string;
  text: string;
  until: number | null;
  left: { d: number; h: number; m: number; s: number; done: boolean } | null;
  /** 0–100; bakıma girilen an ve tahmini dönüş biliniyorsa. */
  progress: number | null;
  /** "15 Aralık 18.00" */
  backAt: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

function view(locale: Locale, c: MaintenanceContent, now = Date.now()): View {
  const d = t(locale);
  const s = getSettings();
  const avatarRow = getAvatar();
  const until = c.page.until ? Date.parse(c.page.until) : null;
  const since = c.since ? Date.parse(c.since) : null;
  let left: View['left'] = null;
  let progress: number | null = null;
  if (until) {
    const ms = Math.max(0, until - now);
    left = { d: Math.floor(ms / 864e5), h: Math.floor(ms / 36e5) % 24, m: Math.floor(ms / 6e4) % 60, s: Math.floor(ms / 1e3) % 60, done: ms === 0 };
    if (since && until > since) progress = Math.min(100, Math.max(0, ((now - since) / (until - since)) * 100));
  }
  const backAt = until
    ? new Intl.DateTimeFormat(intlTag(locale), { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(until))
    : null;
  return {
    locale,
    d,
    name: s.name || 'Ahmet',
    avatar: avatarRow ? imageUrl(avatarRow, 480) : null,
    socials: c.page.socials ? listLinks().map((l) => describeLink(l, locale, d.emailLabel)).filter(isSocial) : [],
    head: c.head,
    text: c.text,
    until,
    left,
    progress,
    backAt,
  };
}

// --- Ortak parçalar ---

const FONTS = `@font-face{font-family:'Mona Sans Variable';font-style:normal;font-display:swap;font-weight:200 900;font-stretch:75% 125%;src:url('${fontLatin}') format('woff2-variations');unicode-range:U+0000-00FF,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:'Mona Sans Variable';font-style:normal;font-display:swap;font-weight:200 900;font-stretch:75% 125%;src:url('${fontLatinExt}') format('woff2-variations');unicode-range:U+0100-011D,U+0120-012F,U+0132-015D,U+0160-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F}
@font-face{font-family:'Mona Sans Variable';font-style:normal;font-display:swap;font-weight:200 900;font-stretch:75% 125%;src:url('${fontTurkish}') format('woff2-variations');unicode-range:U+011E-011F,U+0130-0131,U+015E-015F}`;

const BASE = `*,*::before,*::after{box-sizing:border-box}html,body{margin:0}body{min-height:100dvh;font-family:'Mona Sans Variable',system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
a{color:inherit}img{display:block;max-width:100%}.tnum{font-variant-numeric:tabular-nums}
html:not(.done) [data-when=done],.done [data-when=wait],[data-cd-days][hidden]{display:none!important}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition:none!important}}`;

/** Sayaç ve ilerleme: her saniye [data-cd] öğelerini günceller. Süre dolunca sayfaya `done` sınıfı eklenir;
 *  "kendiliğinden aç" seçiliyse birkaç saniye sonra sayfa yenilenir (önizlemede yenilenmez). */
const SCRIPT = `(()=>{const r=document.documentElement,u=Date.parse(r.dataset.until||""),s=Date.parse(r.dataset.since||"");if(!u)return;const p2=n=>String(n).padStart(2,"0");let fired=false;
const tick=()=>{const l=Math.max(0,u-Date.now()),v={d:Math.floor(l/864e5),h:Math.floor(l/36e5)%24,m:Math.floor(l/6e4)%60,s:Math.floor(l/1e3)%60};
for(const k in v)for(const e of document.querySelectorAll('[data-cd="'+k+'"]'))e.textContent=k==="d"?String(v.d):p2(v[k]);
for(const e of document.querySelectorAll("[data-cd-days]"))e.hidden=v.d===0;
if(s&&u>s){const p=Math.min(100,Math.max(0,(Date.now()-s)/(u-s)*100));r.style.setProperty("--p",p.toFixed(2));for(const e of document.querySelectorAll('[data-cd="p"]'))e.textContent=String(Math.floor(p))}
if(!l&&!fired){fired=true;r.classList.add("done");if(r.dataset.auto&&!r.dataset.preview)setTimeout(()=>location.reload(),4000)}};tick();setInterval(tick,1000)})();`;
const SCRIPT_HASH = `'sha256-${createHash('sha256').update(SCRIPT).digest('base64')}'`;

function icon(s: Social, cls = '') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${esc(s.icon.path)}"/></svg>`;
}

function avatar(v: View, cls: string) {
  return v.avatar ? `<img class="${cls}" src="${esc(v.avatar)}" alt="" width="96" height="96">` : `<span class="${cls}" aria-hidden="true">${esc(v.name.slice(0, 1).toUpperCase())}</span>`;
}

/** Sayaç hücreleri: gün hücresi yalnızca bir günden uzun bekleyişte görünür. */
function cells(v: View, cell: (key: 'd' | 'h' | 'm' | 's', value: string, unit: string) => string) {
  if (!v.left) return '';
  const { d } = v;
  return [
    `<div data-cd-days${v.left.d === 0 ? ' hidden' : ''}>${cell('d', String(v.left.d), d.maintenancePage.days)}</div>`,
    cell('h', pad(v.left.h), d.maintenancePage.hours),
    cell('m', pad(v.left.m), d.maintenancePage.minutes),
    cell('s', pad(v.left.s), d.maintenancePage.seconds),
  ].join('');
}

// --- Minimalist: bol boşluk, tek başlık, nefes alan bir nokta ve sayfanın dibinde ince bir ilerleme çizgisi. ---

function minimal(v: View) {
  const { d } = v;
  const css = `:root{color-scheme:light dark;--bg:light-dark(#f7f8fa,#0a0b0e);--ink:light-dark(#0f1218,#eef0f5);--ink-2:light-dark(#5b6172,#959bad);--line:light-dark(rgb(15 18 24/.1),rgb(255 255 255/.1));--c:light-dark(#0a7ea6,#4ad8ff)}
body{display:grid;grid-template-rows:auto 1fr auto;background:var(--bg);color:var(--ink);padding:clamp(1.25rem,4vw,3rem)}
header{display:flex;align-items:center;gap:.75rem;font-size:.9375rem;font-weight:600}
.av{width:2.25rem;height:2.25rem;border-radius:50%;object-fit:cover;display:grid;place-items:center;background:var(--line);font-weight:700}
main{align-self:center;max-width:46rem;padding:clamp(3rem,10vh,6rem) 0}
h1{margin:0;font-size:clamp(2.6rem,7.5vw,5.75rem);line-height:.98;font-weight:640;font-stretch:112%;letter-spacing:-.04em;text-wrap:balance}
.dot{display:inline-block;width:.17em;height:.17em;margin-left:.06em;border-radius:50%;background:var(--c);vertical-align:baseline;animation:breathe 2.4s ease-in-out infinite}
@keyframes breathe{50%{opacity:.25;transform:scale(.7)}}
p{margin:1.5rem 0 0;max-width:34ch;font-size:clamp(1.0625rem,1.6vw,1.25rem);line-height:1.55;color:var(--ink-2);text-wrap:pretty}
.when{display:flex;flex-wrap:wrap;align-items:baseline;gap:.35rem 1rem;margin-top:2.5rem;font-size:.9375rem;color:var(--ink-2)}.when b{color:var(--ink);font-weight:600}
footer{display:flex;flex-wrap:wrap;gap:.5rem 1.5rem;font-size:.875rem}footer a{color:var(--ink-2);text-decoration:none;display:inline-flex;align-items:center;gap:.45rem;min-height:2.75rem}footer a:hover{color:var(--ink)}footer svg{width:1rem;height:1rem;fill:currentColor}
.bar{position:fixed;left:0;right:0;bottom:0;height:3px;background:var(--line)}.bar i{display:block;height:100%;width:calc(var(--p,0)*1%);background:var(--c);transition:width 1s linear}`;
  const when = v.left
    ? `<div class="when tnum"><span data-when="wait">${esc(d.maintenancePage.back)} <b>${esc(v.backAt!)}</b></span><span data-when="wait"><span data-cd-days${v.left.d === 0 ? ' hidden' : ''}><b data-cd="d">${v.left.d}</b> ${esc(d.maintenancePage.days)} </span><b><span data-cd="h">${pad(v.left.h)}</span>:<span data-cd="m">${pad(v.left.m)}</span>:<span data-cd="s">${pad(v.left.s)}</span></b></span><b data-when="done">${esc(d.maintenancePage.soon)}</b></div>`
    : '';
  const body = `<header>${avatar(v, 'av')}<span>${esc(v.name)}</span></header>
<main><h1>${esc(v.head)}<span class="dot" aria-hidden="true"></span></h1><p>${esc(v.text)}</p>${when}</main>
<footer>${v.socials.map((s) => `<a href="${esc(s.url)}" rel="me noopener">${icon(s)}${esc(s.name)}</a>`).join('')}</footer>
${v.progress !== null ? `<div class="bar" role="progressbar" aria-label="${esc(d.maintenancePage.progress)}" aria-valuenow="${Math.floor(v.progress)}" aria-valuemin="0" aria-valuemax="100"><i></i></div>` : ''}`;
  return { css, body };
}

// --- Maksimalist: canlı renk lekeleri üzerinde karolar; dev başlık, bölüm renklerinde sayaç, marka renginde hesaplar. ---

function maximal(v: View) {
  const { d } = v;
  const css = `:root{color-scheme:light dark;--bg:light-dark(#eceef3,#060709);--tile:light-dark(#fff,#101217);--ink:light-dark(#0e1119,#f1f3f8);--ink-2:light-dark(#545a6d,#9aa0b3);--line:light-dark(rgb(16 22 40/.08),rgb(255 255 255/.08));
--write:light-dark(#2f6bff,#5b8cff);--watch:light-dark(#ec2f7b,#ff5c9b);--read:light-dark(#0fae7b,#3ee0a4);--listen:light-dark(#7b4dff,#a78bfa);--signal:light-dark(#0a95c4,#4ad8ff)}
body{background:var(--bg);color:var(--ink);padding:clamp(.75rem,2.5vw,2rem);overflow-x:hidden}
.blobs{position:fixed;inset:0;z-index:-1;overflow:hidden;filter:blur(70px);opacity:light-dark(.55,.45)}
.blobs i{position:absolute;width:46vmax;height:46vmax;border-radius:50%;animation:drift 22s ease-in-out infinite alternate}
.blobs i:nth-child(1){background:var(--write);left:-12vmax;top:-14vmax}.blobs i:nth-child(2){background:var(--watch);right:-14vmax;top:8vmax;animation-delay:-6s}.blobs i:nth-child(3){background:var(--read);left:18vmax;bottom:-22vmax;animation-delay:-12s}.blobs i:nth-child(4){background:var(--listen);right:10vmax;bottom:-10vmax;width:30vmax;height:30vmax;animation-delay:-3s}
@keyframes drift{to{transform:translate(6vmax,-5vmax) scale(1.12)}}
.grid{max-width:76rem;margin:0 auto;display:grid;gap:clamp(.6rem,1.2vw,.9rem);grid-template-columns:repeat(4,1fr);min-height:calc(100dvh - 2*clamp(.75rem,2.5vw,2rem));grid-auto-rows:minmax(8.5rem,auto)}
.t{position:relative;overflow:hidden;border-radius:1.75rem;background:var(--tile);box-shadow:inset 0 0 0 1px var(--line),0 30px 60px -45px rgb(0 0 0/.45);padding:clamp(1.1rem,2.2vw,1.75rem);animation:rise .7s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i,0)*70ms)}
@keyframes rise{from{opacity:0;transform:translateY(18px) scale(.98)}}
.hero{grid-column:span 3;grid-row:span 3;display:flex;flex-direction:column;justify-content:space-between;gap:2rem;color:#fff;background:radial-gradient(120% 90% at 0% 0%,var(--listen),transparent 60%),radial-gradient(100% 90% at 100% 0%,var(--watch),transparent 55%),radial-gradient(120% 100% at 100% 100%,var(--signal),transparent 60%),var(--write)}
.who{display:flex;align-items:center;gap:.75rem;font-weight:650;font-size:1rem}
.av{width:3rem;height:3rem;border-radius:1rem;object-fit:cover;display:grid;place-items:center;background:rgb(255 255 255/.2);font-weight:800;box-shadow:0 0 0 3px rgb(255 255 255/.35)}
.hero h1{margin:0;font-size:clamp(2.75rem,8.4vw,8rem);line-height:.9;font-weight:820;font-stretch:125%;letter-spacing:-.045em;text-wrap:balance}
.hero p{margin:1.25rem 0 0;max-width:38ch;font-size:clamp(1.05rem,1.6vw,1.3rem);line-height:1.5;color:rgb(255 255 255/.86)}
.side{grid-column:span 1;grid-row:span 3;display:grid;gap:inherit;grid-auto-rows:1fr}
.side>[data-cd-days]{display:contents}
.n{display:flex;flex-direction:column;justify-content:flex-end;border-radius:1.75rem;padding:1.1rem 1.25rem;color:#fff;animation:rise .7s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i,0)*70ms)}
.n b{font-size:clamp(2.6rem,5.2vw,4.4rem);line-height:.9;font-weight:820;font-stretch:120%;letter-spacing:-.04em}.n span{font-size:.9rem;font-weight:600;opacity:.85;margin-top:.35rem}
.n.d{background:var(--write)}.n.h{background:var(--watch)}.n.m{background:var(--read)}.n.s{background:var(--listen)}
.side .one{grid-row:span 4;display:flex;flex-direction:column;justify-content:space-between;color:#fff;background:repeating-linear-gradient(-45deg,var(--watch) 0 22px,var(--listen) 22px 44px);background-size:200% 200%;animation:stripes 6s linear infinite,rise .7s both}
@keyframes stripes{to{background-position:62px 0}}
.one b{font-size:clamp(1.6rem,2.6vw,2.2rem);line-height:1;font-weight:800;font-stretch:118%;letter-spacing:-.03em;background:rgb(0 0 0/.18);padding:.5rem .7rem;border-radius:1rem;width:fit-content}
.prog{grid-column:span 4;display:grid;grid-template-columns:auto 1fr;align-items:center;gap:1.25rem 2rem}
.prog .pct{font-size:clamp(2.75rem,6vw,4.75rem);line-height:1;font-weight:820;font-stretch:125%;letter-spacing:-.05em}
.prog .pct small{font-size:.45em;color:var(--ink-2)}
.track{height:1.4rem;border-radius:999px;background:var(--line);overflow:hidden}.track i{display:block;height:100%;width:calc(var(--p,0)*1%);border-radius:inherit;background:linear-gradient(90deg,var(--write),var(--listen),var(--watch),var(--signal),var(--read));background-size:200% 100%;animation:flow 4s linear infinite;transition:width 1s linear}
@keyframes flow{to{background-position:-200% 0}}
.prog .lbl{grid-column:1/-1;display:flex;justify-content:space-between;gap:1rem;font-size:.9rem;color:var(--ink-2)}.prog .lbl b{color:var(--ink)}
.soc{grid-column:span 4;display:grid;grid-template-columns:repeat(auto-fit,minmax(11rem,1fr));gap:inherit;padding:0;background:none;box-shadow:none;overflow:visible}
.soc a{--b:var(--brand,var(--ink));position:relative;overflow:hidden;display:flex;align-items:center;gap:.8rem;min-height:4.75rem;padding:1rem 1.15rem;border-radius:1.5rem;background:var(--b);color:#fff;text-decoration:none;font-weight:650;transition:transform .25s}
.soc a:not([style]){color:var(--tile)}
.soc a:hover{transform:translateY(-3px) rotate(-1deg)}.soc svg{width:1.6rem;height:1.6rem;fill:currentColor;flex:none}.soc .bg{position:absolute;right:-.6rem;bottom:-1rem;width:5rem;height:5rem;opacity:.18}
.soc small{display:block;font-weight:500;opacity:.8;font-size:.8rem}
@media (max-width:860px){.grid{grid-template-columns:repeat(2,1fr)}.hero{grid-column:span 2;grid-row:auto;min-height:62dvh}.side{grid-column:span 2;grid-row:auto;grid-auto-flow:column;grid-auto-columns:1fr;grid-auto-rows:auto}.side .one{grid-row:auto;min-height:9rem}.n{min-height:7rem;padding:.9rem;border-radius:1.4rem}.n b{font-size:clamp(1.9rem,9vw,2.6rem)}.n span{font-size:.8rem}.prog,.soc{grid-column:span 2}.prog{grid-template-columns:1fr}}`;
  const tiles = v.left
    ? `<div class="side" data-when="wait">${cells(v, (k, value, unit) => `<div class="n ${k}" style="--i:${{ d: 2, h: 3, m: 4, s: 5 }[k]}"><b class="tnum" data-cd="${k}">${value}</b><span>${esc(unit)}</span></div>`)}</div>
<div class="side" data-when="done"><div class="t one" style="--i:2"><span></span><b>${esc(d.maintenancePage.soon)}</b></div></div>`
    : `<div class="side"><div class="t one" style="--i:2">${avatar(v, 'av')}<b>${esc(v.name)}</b></div></div>`;
  const prog = v.progress !== null
    ? `<section class="t prog" style="--i:6"><div class="pct tnum"><span data-cd="p">${Math.floor(v.progress)}</span><small>%</small></div><div class="track" role="progressbar" aria-label="${esc(d.maintenancePage.progress)}" aria-valuenow="${Math.floor(v.progress)}" aria-valuemin="0" aria-valuemax="100"><i></i></div><div class="lbl"><span>${esc(d.maintenancePage.progress)}</span><span>${esc(d.maintenancePage.back)} <b>${esc(v.backAt!)}</b></span></div></section>`
    : v.backAt
      ? `<section class="t prog" style="--i:6"><div class="lbl"><span>${esc(d.maintenancePage.back)}</span><b>${esc(v.backAt)}</b></div></section>`
      : '';
  const soc = v.socials.length
    ? `<nav class="t soc" style="--i:7">${v.socials.map((s) => `<a href="${esc(s.url)}" rel="me noopener"${s.color ? ` style="--brand:${esc(s.color)}"` : ''}>${icon(s, 'bg')}${icon(s)}<span>${esc(s.name)}${s.handle ? `<small>${esc(s.handle)}</small>` : ''}</span></a>`).join('')}</nav>`
    : '';
  const body = `<div class="blobs" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
<main class="grid"><section class="t hero" style="--i:1"><div class="who">${avatar(v, 'av')}<span>${esc(v.name)}</span></div><div><h1>${esc(v.head)}</h1><p>${esc(v.text)}</p></div></section>${tiles}${prog}${soc}</main>`;
  return { css, body };
}

// --- Fütüristik: her zaman koyu; hareket eden ızgara zemin, dönen ışık halkaları, cam hücrelerde sayaç. ---

function futuristic(v: View) {
  const { d } = v;
  const css = `:root{color-scheme:dark;--bg:#03050b;--ink:#e8f6ff;--ink-2:#8aa0b8;--c:#4ad8ff;--v:#a78bfa;--glass:rgb(140 200 255/.06);--edge:rgb(140 220 255/.18);--mono:ui-monospace,'SF Mono','JetBrains Mono',Menlo,Consolas,monospace}
body{background:radial-gradient(80% 60% at 50% 0%,rgb(74 216 255/.14),transparent 60%),radial-gradient(60% 50% at 50% 100%,rgb(167 139 250/.16),transparent 70%),var(--bg);color:var(--ink);overflow:hidden;display:grid;grid-template-rows:auto 1fr auto;padding:clamp(1rem,3vw,2rem)}
body::before{content:'';position:fixed;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgb(255 255 255/.025) 0 1px,transparent 1px 3px);z-index:3}
body::after{content:'';position:fixed;left:0;right:0;top:-20%;height:20%;pointer-events:none;background:linear-gradient(to bottom,transparent,rgb(74 216 255/.07),transparent);animation:scan 7s linear infinite;z-index:3}
@keyframes scan{to{transform:translateY(700%)}}
.floor{position:fixed;left:-50%;right:-50%;bottom:-6vh;height:52vh;z-index:-1;background-image:linear-gradient(rgb(74 216 255/.32) 1px,transparent 1px),linear-gradient(90deg,rgb(74 216 255/.32) 1px,transparent 1px);background-size:64px 64px;transform:perspective(380px) rotateX(64deg);transform-origin:50% 0;-webkit-mask-image:linear-gradient(to bottom,transparent,#000 35%);mask-image:linear-gradient(to bottom,transparent,#000 35%);animation:floor 2.4s linear infinite}
@keyframes floor{to{background-position:0 64px}}
.top{display:flex;justify-content:space-between;align-items:center;gap:1rem;font:500 .8125rem/1 var(--mono);color:var(--ink-2);text-transform:uppercase;letter-spacing:.12em}
.who{display:flex;align-items:center;gap:.7rem;color:var(--ink)}.av{width:2rem;height:2rem;border-radius:.6rem;object-fit:cover;display:grid;place-items:center;background:var(--glass);box-shadow:0 0 0 1px var(--edge),0 0 18px rgb(74 216 255/.35)}
.blink{display:inline-block;width:.55em;height:1em;background:var(--c);vertical-align:-.15em;margin-left:.2em;animation:blink 1s steps(1) infinite}@keyframes blink{50%{opacity:0}}
main{align-self:center;justify-self:center;display:grid;justify-items:center;text-align:center;gap:clamp(1.1rem,2.5vh,1.75rem);width:min(100%,60rem)}
.core{position:relative;width:clamp(9rem,22vmin,13rem);aspect-ratio:1;display:grid;place-items:center}
.core svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.core circle{fill:none;transform-origin:center;transform-box:fill-box}
.r1{stroke:var(--c);stroke-width:1.2;stroke-dasharray:4 7;animation:spin 18s linear infinite;filter:drop-shadow(0 0 6px var(--c))}
.r2{stroke:var(--v);stroke-width:2.5;stroke-dasharray:60 30 8 30;animation:spin 9s linear infinite reverse;filter:drop-shadow(0 0 8px var(--v))}
.r3{stroke:rgb(232 246 255/.15);stroke-width:1}
.r4{stroke:var(--c);stroke-width:3;stroke-linecap:round;transform:rotate(-90deg);stroke-dasharray:calc(var(--p,0)*2.6389) 263.89;transition:stroke-dasharray 1s linear;filter:drop-shadow(0 0 10px var(--c))}
@keyframes spin{to{transform:rotate(360deg)}}
.pulse{width:28%;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle,#fff,var(--c) 40%,transparent 70%);animation:pulse 2.2s ease-in-out infinite;box-shadow:0 0 50px 10px rgb(74 216 255/.35)}@keyframes pulse{50%{transform:scale(.72);opacity:.65}}
.pct{font:600 clamp(1.6rem,4.4vmin,2.4rem)/1 var(--mono);letter-spacing:-.02em;text-shadow:0 0 18px var(--c)}.pct small{font-size:.5em;color:var(--ink-2)}
h1{margin:0;font-size:clamp(2.2rem,6.6vw,5.4rem);line-height:.95;font-weight:760;font-stretch:125%;letter-spacing:-.02em;text-transform:uppercase;background:linear-gradient(100deg,var(--c),#fff 45%,var(--v));-webkit-background-clip:text;background-clip:text;color:transparent;text-wrap:balance;filter:drop-shadow(0 0 24px rgb(74 216 255/.25))}
p{margin:0;max-width:44ch;font-size:clamp(1rem,1.5vw,1.15rem);line-height:1.6;color:var(--ink-2);text-wrap:pretty}
.cd{display:flex;gap:clamp(.4rem,1.4vw,.8rem)}.cd>[data-cd-days]{display:contents}
.cell{min-width:clamp(4.2rem,11vw,6rem);padding:.85rem .6rem .7rem;border-radius:1rem;background:var(--glass);box-shadow:inset 0 0 0 1px var(--edge),0 0 30px -10px rgb(74 216 255/.5);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.cell b{display:block;font:600 clamp(1.8rem,5vw,3rem)/1 var(--mono);color:#fff;text-shadow:0 0 14px var(--c)}.cell span{display:block;margin-top:.45rem;font:500 .6875rem/1 var(--mono);text-transform:uppercase;letter-spacing:.16em;color:var(--ink-2)}
.soon{font:600 1rem/1 var(--mono);text-transform:uppercase;letter-spacing:.2em;color:var(--c);text-shadow:0 0 12px var(--c)}
.line{width:min(100%,32rem);height:4px;border-radius:9px;background:rgb(255 255 255/.07);overflow:hidden}.line i{display:block;height:100%;width:calc(var(--p,0)*1%);background:linear-gradient(90deg,var(--v),var(--c));box-shadow:0 0 14px var(--c);transition:width 1s linear}
nav{display:flex;flex-wrap:wrap;justify-content:center;gap:.6rem}nav a{width:2.9rem;height:2.9rem;display:grid;place-items:center;border-radius:.9rem;background:var(--glass);box-shadow:inset 0 0 0 1px var(--edge);color:var(--ink-2);transition:color .2s,box-shadow .2s,transform .2s}
nav a:hover{color:#fff;transform:translateY(-2px);box-shadow:inset 0 0 0 1px var(--c),0 0 22px rgb(74 216 255/.45)}nav svg{width:1.15rem;height:1.15rem;fill:currentColor}
@media (max-width:600px){.top .back{display:none}body{overflow:auto}}`;
  const ring = `<svg viewBox="0 0 100 100" aria-hidden="true"><circle class="r3" cx="50" cy="50" r="49"/><circle class="r1" cx="50" cy="50" r="46"/><circle class="r2" cx="50" cy="50" r="38"/>${v.progress !== null ? '<circle class="r3" cx="50" cy="50" r="42"/><circle class="r4" cx="50" cy="50" r="42"/>' : ''}</svg>`;
  const center = v.progress !== null ? `<div class="pct tnum"><span data-cd="p">${Math.floor(v.progress)}</span><small>%</small></div>` : '<div class="pulse"></div>';
  const cd = v.left
    ? `<div class="cd tnum" data-when="wait">${cells(v, (k, value, unit) => `<div class="cell"><b data-cd="${k}">${value}</b><span>${esc(unit)}</span></div>`)}</div><div class="soon" data-when="done">${esc(d.maintenancePage.soon)}</div>`
    : '';
  const line = v.progress !== null ? `<div class="line" role="progressbar" aria-label="${esc(d.maintenancePage.progress)}" aria-valuenow="${Math.floor(v.progress)}" aria-valuemin="0" aria-valuemax="100"><i></i></div>` : '';
  const body = `<div class="floor" aria-hidden="true"></div>
<header class="top"><span class="who">${avatar(v, 'av')}${esc(v.name)}<span class="blink" aria-hidden="true"></span></span>${v.backAt ? `<span class="back tnum">${esc(d.maintenancePage.back)} · ${esc(v.backAt)}</span>` : ''}</header>
<main><div class="core">${ring}${center}</div><h1>${esc(v.head)}</h1><p>${esc(v.text)}</p>${cd}${line}</main>
<footer>${v.socials.length ? `<nav>${v.socials.map((s) => `<a href="${esc(s.url)}" rel="me noopener" aria-label="${esc(s.name)}">${icon(s)}</a>`).join('')}</nav>` : ''}</footer>`;
  return { css, body };
}

const TEMPLATES: Record<MaintenanceTemplate, (v: View) => { css: string; body: string }> = { minimal, maximal, futuristic };

/** Bakım sayfasının HTML'i. `preview`: panel önizlemesi (sayfa süre dolunca yenilenmez). */
export function maintenanceHtml(locale: Locale, content: MaintenanceContent, opts: { preview?: boolean } = {}) {
  const v = view(locale, content);
  const { css, body } = TEMPLATES[content.page.template](v);
  const attrs = [
    v.until ? `data-until="${new Date(v.until).toISOString()}"` : '',
    v.until && content.since ? `data-since="${esc(content.since)}"` : '',
    content.page.autoOpen ? 'data-auto="1"' : '',
    opts.preview ? 'data-preview="1"' : '',
    v.left?.done ? 'class="done"' : '',
    v.progress !== null ? `style="--p:${v.progress.toFixed(2)}"` : '',
  ].filter(Boolean).join(' ');
  return `<!doctype html><html lang="${v.locale}" dir="${dirOf(v.locale)}" ${attrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(v.head)} · ${esc(v.name)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="${fontLatin}" as="font" type="font/woff2" crossorigin>
<style>${FONTS}\n${BASE}\n${css}</style></head><body>${body}${v.until ? `<script>${SCRIPT}</script>` : ''}</body></html>`;
}

/** Ziyaretçiye verilen bakım yanıtı: 503 ve tahmini dönüşe göre Retry-After (arama motorları o zaman yeniden dener). */
export function maintenanceResponse(locale: Locale) {
  const content = maintenanceContent(locale);
  const until = content.page.until ? Date.parse(content.page.until) : 0;
  const retry = until > Date.now() ? Math.min(Math.max(Math.ceil((until - Date.now()) / 1000), 60), 86400) : 3600;
  return new Response(maintenanceHtml(locale, content), {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Retry-After': String(retry) },
  });
}

/** Önizleme yanıtının CSP'si: panel sayfası onu kendi içinde (iframe) gösterebilsin diye frame-ancestors 'self'. */
export const PREVIEW_CSP = [
  "default-src 'self'",
  `script-src ${SCRIPT_HASH}`,
  "style-src 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
