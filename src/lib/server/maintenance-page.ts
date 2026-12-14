// Bakım sayfası: seçilen temada (minimalist, maksimalist ya da matrix) tek parça HTML. Ziyaretçiye ara katmandaki
// kapı (gate.ts) 503 ile, panele önizleme olarak (yonetim/bakim-onizleme) 200 ile verilir.
//
// Performans kuralları (her tema için):
// - Tek istek: stil ve sayaç sayfanın içinde; dış CSS/JS yok. Yazı tipi varsayılan olarak cihazınki (dosya inmez);
//   site yazı tipi seçilirse yalnızca gereken alt küme iner. Profil görseli kapatılabilir.
// - İçerik ilk karede görünür: giriş hareketi yalnızca kaydırma, saydamlıktan başlamaz (en büyük içerik gecikmez).
// - Hareket yalnızca transform ve opacity ile (ekran kartında çalışır, sayfa yeniden çizilmez). Bulanıklaştırma,
//   filtre, cam efekti, hareketli arka plan yok. İlerleme genişlikle değil scaleX ile büyür.
// - Sayaç sekme görünmezken durur; "hareketi azalt" seçili cihazda animasyon yok.
import { createHash } from 'node:crypto';
import fontLatin from '../../assets/fonts/mona-sans-latin.woff2?url';
import fontLatinExt from '../../assets/fonts/mona-sans-latin-ext.woff2?url';
import fontTurkish from '../../assets/fonts/site-sans-turkish.woff2?url';
import { dirOf, intlTag, localSetting, t, type Locale } from '../i18n';
import { describeLink, isSocial, type Social } from '../social';
import { MAINTENANCE_ACCENTS, type MaintenancePage, type MaintenanceTemplate } from '../maintenance';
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
  /** `since` gerçek değil, önizleme için uydurulmuş bir örnek: ilerleme çizilir ama başlangıç anı yazılmaz. */
  sample?: boolean;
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
  page: MaintenancePage;
  name: string;
  avatar: string | null;
  socials: Social[];
  head: string;
  text: string;
  until: number | null;
  left: { d: number; h: number; m: number; s: number; done: boolean } | null;
  /** 0–100; bakıma girilen an ve tahmini dönüş biliniyorsa. */
  progress: number | null;
  /** "15 Aralık 18:00" */
  backAt: string | null;
  /** Bakıma girilen an (ISO); bilinmiyorsa null. */
  since: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

function view(locale: Locale, c: MaintenanceContent, now = Date.now()): View {
  const d = t(locale);
  const s = getSettings();
  const avatarRow = c.page.avatar ? getAvatar() : null;
  const until = c.page.until ? Date.parse(c.page.until) : null;
  const since = c.since ? Date.parse(c.since) : null;
  let left: View['left'] = null;
  let progress: number | null = null;
  if (until) {
    const ms = Math.max(0, until - now);
    left = { d: Math.floor(ms / 864e5), h: Math.floor(ms / 36e5) % 24, m: Math.floor(ms / 6e4) % 60, s: Math.floor(ms / 1e3) % 60, done: ms === 0 };
    if (since && until > since) progress = Math.min(100, Math.max(0, ((now - since) / (until - since)) * 100));
  }
  return {
    locale,
    d,
    page: c.page,
    name: s.name || 'Ahmet',
    // En küçük kopya (480 px webp) yeter: sayfada en çok 64 px görünür.
    avatar: avatarRow ? imageUrl(avatarRow, 480) : null,
    socials: c.page.socials ? listLinks().map((l) => describeLink(l, locale, d.emailLabel)).filter(isSocial) : [],
    head: c.head,
    text: c.text,
    until,
    left,
    progress,
    since: c.sample ? null : c.since,
    backAt: until
      ? new Intl.DateTimeFormat(intlTag(locale), { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(until))
      : null,
  };
}

// --- Ortak parçalar ---

const SYSTEM = `ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif`;
const MONO = `ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,monospace`;
// Site yazı tipi: unicode-range sayesinde tarayıcı yalnızca sayfadaki harflerin alt kümesini indirir.
const SITE_FONT = `@font-face{font-family:M;font-display:swap;font-weight:200 900;font-stretch:75% 125%;src:url(${fontLatin}) format('woff2');unicode-range:U+0000-00FF,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2212,U+FEFF}
@font-face{font-family:M;font-display:swap;font-weight:200 900;font-stretch:75% 125%;src:url(${fontTurkish}) format('woff2');unicode-range:U+011E-011F,U+0130-0131,U+015E-015F}
@font-face{font-family:M;font-display:swap;font-weight:200 900;font-stretch:75% 125%;src:url(${fontLatinExt}) format('woff2');unicode-range:U+0100-011D,U+0120-012F,U+0132-015D,U+0160-02BA,U+1E00-1E9F}`;

const BASE = `*,*::before,*::after{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;min-height:100dvh;font-family:var(--f);line-height:1.5;-webkit-font-smoothing:antialiased}
a{color:inherit}img{display:block}h1,p{margin:0}.tnum{font-variant-numeric:tabular-nums}
html:not(.done) [data-when=done],.done [data-when=wait],[data-cd-days][hidden]{display:none!important}
.bar{overflow:hidden}.bar>i{display:block;height:100%;transform-origin:0 50%;transform:scaleX(calc(var(--p,0)/100));transition:transform 1s linear}[dir=rtl] .bar>i{transform-origin:100% 50%}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}`;

/** Sayaç: her saniye [data-cd] öğelerini ve --p (ilerleme) değişkenini günceller; sekme görünmezken bir şey yapmaz.
 *  Süre dolunca sayfaya `done` eklenir; "kendiliğinden aç" seçiliyse birkaç saniye sonra sayfa yenilenir
 *  (önizlemede yenilenmez). */
const SCRIPT = `(()=>{const r=document.documentElement,u=Date.parse(r.dataset.until),s=Date.parse(r.dataset.since||"");if(!u)return;const p2=n=>String(n).padStart(2,"0"),q=k=>document.querySelectorAll(k);let fired=0;
const tick=()=>{if(document.hidden)return;const l=Math.max(0,u-Date.now()),v={d:Math.floor(l/864e5),h:Math.floor(l/36e5)%24,m:Math.floor(l/6e4)%60,s:Math.floor(l/1e3)%60,H:Math.floor(l/36e5)};
for(const k in v)for(const e of q('[data-cd="'+k+'"]'))e.textContent=k=="d"||k=="H"?v[k]:p2(v[k]);for(const e of q("[data-cd-days]"))e.hidden=!v.d;
if(s&&u>s){const p=Math.min(100,Math.max(0,(Date.now()-s)/(u-s)*100));r.style.setProperty("--p",p.toFixed(2));for(const e of q('[data-cd="p"]'))e.textContent=Math.floor(p)}
if(!l&&!fired){fired=1;r.classList.add("done");if(r.dataset.auto&&!r.dataset.preview)setTimeout(()=>location.reload(),4e3)}};
tick();setInterval(tick,1e3);document.addEventListener("visibilitychange",tick)})();`;
const SCRIPT_HASH = `'sha256-${createHash('sha256').update(SCRIPT).digest('base64')}'`;

const icon = (s: Social, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" aria-hidden="true"><path d="${esc(s.icon.path)}"/></svg>`;

/** Profil görseli ya da (kapalıysa / yoksa) adın baş harfi. */
const avatar = (v: View) =>
  v.avatar
    ? `<img class="av" src="${esc(v.avatar)}" alt="" width="64" height="64" decoding="async">`
    : `<span class="av" aria-hidden="true">${esc(v.name.slice(0, 1).toLocaleUpperCase(intlTag(v.locale)))}</span>`;

/** Sayaç hücreleri: gün hücresi yalnızca bir günden uzun bekleyişte görünür. */
function cells(v: View, cell: (key: 'd' | 'h' | 'm' | 's', value: string, unit: string) => string) {
  if (!v.left) return '';
  const u = v.d.maintenancePage;
  return `<div data-cd-days${v.left.d === 0 ? ' hidden' : ''}>${cell('d', String(v.left.d), u.days)}</div>${cell('h', pad(v.left.h), u.hours)}${cell('m', pad(v.left.m), u.minutes)}${cell('s', pad(v.left.s), u.seconds)}`;
}

const progressAttrs = (v: View) => `role="progressbar" aria-label="${esc(v.d.maintenancePage.progress)}" aria-valuenow="${Math.floor(v.progress ?? 0)}" aria-valuemin="0" aria-valuemax="100"`;

// --- Minimalist: ortalanmış tek sütunda yazı ve tek bir zaman çizgisi. Çizginin sol ucu bakımın başladığı an, sağ ucu tahmini dönüş; geçen
// kısım koyu, kalan kısım soluk. "Şimdi" vurgu renginde küçük bir işarettir ve kalan süre onunla birlikte kayar.
// Tek hareket: açılışta geçen kısmın dolması ve işaretin yerine kayması. ---

function minimal(v: View) {
  const { d } = v;
  const u = d.maintenancePage;
  const when = (iso: number, weekday = false) =>
    new Intl.DateTimeFormat(intlTag(v.locale), { timeZone: 'Europe/Istanbul', ...(weekday ? { weekday: 'long' } : {}), day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  const since = v.progress !== null && v.since ? Date.parse(v.since) : null;
  const css = `:root{--bg:light-dark(#fafafa,#0c0d10);--ink:light-dark(#121316,#ededf0);--mut:light-dark(#6b6f7a,#8d919c);--rule:light-dark(#d9dbe0,#2a2c32)}
body{display:grid;grid-template-rows:auto 1fr auto;gap:2rem;padding:clamp(1.25rem,5vw,3.5rem) clamp(1.25rem,5vw,3rem);background:var(--bg);color:var(--ink)}
/* Tek, ortalanmış sütun: üst bilgi, içerik ve alt bilgi aynı genişlikte; yazı ortalı, zaman çizgisinin uçları solda ve sağda. */
header,main,footer{width:min(100%,52rem);margin-inline:auto}
header{display:flex;justify-content:center;align-items:center;gap:.65rem;font-size:.9375rem;font-weight:500}
.av{width:1.75rem;height:1.75rem;border-radius:50%;object-fit:cover;display:grid;place-items:center;background:var(--rule);font-size:.75rem;font-weight:600}
main{align-self:center;text-align:center}
h1{max-width:16ch;margin-inline:auto;font-size:clamp(2.5rem,6vw,5rem);line-height:1.04;font-weight:500;font-stretch:var(--wide);letter-spacing:-.035em;text-wrap:balance}
.lede{max-width:40ch;margin:1.25rem auto 0;font-size:clamp(1.05rem,1.4vw,1.2rem);line-height:1.6;color:var(--mut);text-wrap:pretty}
.tl{margin-top:clamp(2.75rem,8vh,5rem);text-align:start;container-type:inline-size}
/* Kayan katman sıfır genişlikte; çizginin genişliğine göre (cqw) kayar, böylece sayfadan taşmaz. */
.mv{position:absolute;top:0;bottom:0;inset-inline-start:0;width:0;transform:translateX(calc(var(--p,0)*1cqw));transition:transform 1s linear;animation:slide 1.4s cubic-bezier(.16,1,.3,1) both}
@keyframes slide{from{transform:translateX(0)}}
[dir=rtl] .mv{transform:translateX(calc(var(--p,0)*-1cqw))}
.now{position:relative;height:1.75rem;margin-bottom:.85rem}
.lab{position:absolute;inset-inline-start:0;bottom:0;white-space:nowrap;font-size:clamp(1.05rem,1.5vw,1.25rem);font-weight:500;transform:translateX(calc(var(--p,0)*-1%));transition:transform 1s linear;animation:slide 1.4s cubic-bezier(.16,1,.3,1) both}
[dir=rtl] .lab{transform:translateX(calc(var(--p,0)*1%))}
.lab small{font-size:inherit;font-weight:400;color:var(--mut)}
.line{position:relative;height:1px;background:var(--rule)}
.el{position:absolute;inset:0;background:var(--ink);transform-origin:0 50%;transform:scaleX(calc(var(--p,0)/100));transition:transform 1s linear;animation:grow 1.4s cubic-bezier(.16,1,.3,1) both}
[dir=rtl] .el{transform-origin:100% 50%}
@keyframes grow{from{transform:scaleX(0)}}
@media (max-width:420px){.lab{font-size:1rem}.ends{font-size:.8125rem}}
.mk{position:absolute;inset-inline-start:0;top:50%;width:.7rem;height:.7rem;margin:-.35rem 0 0 -.35rem;border-radius:50%;background:var(--a);box-shadow:0 0 0 .3rem var(--bg)}
[dir=rtl] .mk{margin:-.35rem -.35rem 0 0}
.ends{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;margin-top:1.1rem;font-size:.875rem;line-height:1.35;color:var(--mut)}.ends>*{min-width:0}.ends b{display:block;margin-top:.15rem;color:var(--ink);font-weight:500}.ends>:last-child{margin-inline-start:auto;text-align:end}
footer{display:flex;flex-wrap:wrap;justify-content:center;gap:0 1.5rem;font-size:.9375rem}footer a{display:inline-flex;align-items:center;min-height:2.75rem;color:var(--mut);text-decoration:none;text-underline-offset:.25em}footer a:hover,footer a:focus-visible{color:var(--ink);text-decoration:underline;outline:0}`;
  const L = v.left;
  const tl = L
    ? `<section class="tl"><div class="now"><div class="mv"><span class="lab tnum" data-when="wait"><span data-cd-days${L.d === 0 ? ' hidden' : ''}><span data-cd="d">${L.d}</span> <small>${esc(u.days)}</small> </span><span data-cd="h">${pad(L.h)}</span>:<span data-cd="m">${pad(L.m)}</span>:<span data-cd="s">${pad(L.s)}</span></span><span class="lab" data-when="done">${esc(u.soon)}</span></div></div>
<div class="line" ${v.progress !== null ? progressAttrs(v) : ''}>${v.progress !== null ? '<i class="el"></i><div class="mv"><b class="mk"></b></div>' : ''}</div>
<div class="ends">${since ? `<span>${esc(u.started)}<b class="tnum">${esc(when(since))}</b></span>` : ''}<span>${esc(u.back)}<b class="tnum">${esc(when(v.until!, true))}</b></span></div></section>`
    : '';
  const body = `<header>${v.avatar ? avatar(v) : ''}<span>${esc(v.name)}</span></header>
<main><h1>${esc(v.head)}</h1><p class="lede">${esc(v.text)}</p>${tl}</main>
<footer>${v.socials.map((s) => `<a href="${esc(s.url)}" rel="me noopener">${esc(s.name)}</a>`).join('')}</footer>`;
  return { css, body };
}

// --- Maksimalist: tek renk ailesi, ölçekle çoğalan. Vurgu renginde geniş bir alan ve içinde, kenardan taşan dev,
// soluk bir rakam: dönüşe kalan saat (sayaç yoksa adın baş harfi). Sayfanın tek gösterişli öğesi o; yan karo
// dönüş zamanını ve kalan süreyi sakin bir düzende verir, altında marka renginde hesap kartları. Tek hareket: dev
// rakamın açılışta yerine kayması. ---

function maximal(v: View) {
  const { d } = v;
  const u = d.maintenancePage;
  const hours = v.left ? v.left.d * 24 + v.left.h : 0;
  const ghost = v.left ? String(hours) : v.name.slice(0, 1).toLocaleUpperCase(intlTag(v.locale));
  // Yüzde işaretinin yeri dile göre: Türkçede önde (%33), İngilizcede sonda (33%).
  const pct = new Intl.NumberFormat(intlTag(v.locale), { style: 'percent' }).format(0.33).split('33');
  const pctHtml = (n: number) => `${esc(pct[0] ?? '')}<span data-cd="p">${n}</span>${esc(pct[1] ?? '')}`;
  const day = v.until ? new Intl.DateTimeFormat(intlTag(v.locale), { timeZone: 'Europe/Istanbul', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(v.until)) : '';
  const time = v.until ? new Intl.DateTimeFormat(intlTag(v.locale), { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' }).format(new Date(v.until)) : '';

  const css = `:root{--bg:light-dark(color-mix(in srgb,var(--a) 5%,#f4f5f8),color-mix(in srgb,var(--a) 6%,#07080b));--paper:light-dark(#fff,color-mix(in srgb,var(--a) 5%,#121319));--ink:light-dark(#0d0f15,#f4f5f8);--mut:light-dark(#5b6172,#9aa0b1);--line:light-dark(rgb(13 15 21/.09),rgb(255 255 255/.09))}
body{padding:clamp(.75rem,2vw,1.5rem);background:var(--bg);color:var(--ink)}
.g{display:grid;grid-template-columns:minmax(0,1fr) minmax(17rem,21rem);gap:clamp(.6rem,1.1vw,.9rem);max-width:80rem;min-height:calc(100dvh - 2*clamp(.75rem,2vw,1.5rem));margin:0 auto;align-content:center}
.field{position:relative;isolation:isolate;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;gap:3rem;min-height:clamp(26rem,66dvh,44rem);padding:clamp(1.4rem,3.2vw,2.75rem);border-radius:2rem;background:var(--a);color:var(--on-a)}
.field.full{grid-column:1/-1}
.ghost{position:absolute;z-index:-1;right:-.04em;top:-.2em;font-size:clamp(13rem,30vw,27rem);line-height:1;font-weight:900;font-stretch:var(--wide);letter-spacing:-.07em;color:color-mix(in srgb,var(--on-a) 15%,transparent);pointer-events:none;user-select:none;animation:rise 1.1s cubic-bezier(.16,1,.3,1) both}
@keyframes rise{from{transform:translateY(-14%)}}
.who{display:flex;align-items:center;gap:.75rem;font-weight:650}
.av{width:2.5rem;height:2.5rem;border-radius:.8rem;object-fit:cover;display:grid;place-items:center;font-weight:800;background:color-mix(in srgb,var(--on-a) 16%,transparent);box-shadow:0 0 0 2px color-mix(in srgb,var(--on-a) 32%,transparent)}
h1{max-width:12ch;font-size:clamp(2.75rem,7vw,6.5rem);line-height:.92;font-weight:800;font-stretch:var(--wide);letter-spacing:-.045em;text-wrap:balance}
.lede{max-width:36ch;margin-top:1.25rem;font-size:clamp(1.05rem,1.45vw,1.25rem);line-height:1.5;opacity:.86;text-wrap:pretty}
.col{display:flex;flex-direction:column;gap:inherit}
.side{flex:1;display:flex;flex-direction:column;border-radius:1.5rem;background:var(--paper);box-shadow:inset 0 0 0 1px var(--line)}
.side>section{padding:clamp(1.25rem,2.2vw,1.75rem)}.side>section+section{border-top:1px solid var(--line)}
.ret{flex:1;display:flex;flex-direction:column;justify-content:space-between;gap:1.5rem}
.lbl{font-size:.875rem;font-weight:600;color:var(--mut)}
.day{display:block;font-size:clamp(1.15rem,1.6vw,1.35rem);font-weight:650;line-height:1.25}
.time{display:block;margin-top:.15rem;font-size:clamp(3rem,5.4vw,4.25rem);line-height:1;font-weight:800;font-stretch:var(--wide);letter-spacing:-.045em}
.cd{display:flex;gap:1.25rem;margin-top:.9rem}.cd>[data-cd-days]{display:contents}
.cell b{display:block;font-size:clamp(1.75rem,2.6vw,2.25rem);line-height:1;font-weight:750;letter-spacing:-.03em}.cell span{display:block;margin-top:.35rem;font-size:.8125rem;color:var(--mut)}
.soon{display:block;margin-top:.75rem;font-size:1.5rem;font-weight:750;letter-spacing:-.02em}
.bar{height:.5rem;margin-top:1.4rem;border-radius:99px;background:var(--line)}.bar>i{border-radius:inherit;background:var(--a)}
.pct{display:flex;justify-content:space-between;margin-top:.6rem;font-size:.875rem;color:var(--mut)}.pct b{color:var(--ink);font-weight:650}
.soc{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(12rem,1fr));gap:inherit}.col .soc{grid-template-columns:1fr}
.soc a{position:relative;overflow:hidden;display:flex;align-items:center;gap:.85rem;min-height:4.5rem;padding:1rem 1.25rem;border-radius:1.25rem;background:var(--brand,var(--ink));color:#fff;text-decoration:none;font-weight:700;outline-offset:3px}
.soc a:not([style]){color:var(--paper)}.soc a:hover{box-shadow:inset 0 0 0 2px color-mix(in srgb,currentColor 45%,transparent)}
.soc svg{width:1.5rem;height:1.5rem;fill:currentColor;flex:none}.soc .bg{position:absolute;right:-.75rem;bottom:-1.25rem;width:5.5rem;height:5.5rem;opacity:.16}
.soc small{display:block;margin-top:.1rem;font-size:.8125rem;font-weight:500;opacity:.8}
a:focus-visible{outline:2px solid var(--a)}
@media (max-width:880px){.g{grid-template-columns:1fr;align-content:start}.field{min-height:54dvh}.ghost{font-size:clamp(11rem,58vw,20rem)}.soc,.col .soc{grid-template-columns:repeat(2,minmax(0,1fr))}}`;

  const side = v.left
    ? `<aside class="side"><section class="ret"><span class="lbl">${esc(u.back)}</span><div><span class="day">${esc(day)}</span><span class="time tnum">${esc(time)}</span></div></section>
<section><span class="lbl">${esc(u.left)}</span><div class="cd tnum" data-when="wait">${cells(v, (k, value, unit) => `<div class="cell"><b data-cd="${k}">${value}</b><span>${esc(unit)}</span></div>`)}</div><span class="soon" data-when="done">${esc(u.soon)}</span>${
      v.progress !== null
        ? `<div class="bar" ${progressAttrs(v)}><i></i></div><div class="pct"><span>${esc(u.progress)}</span><b class="tnum">${pctHtml(Math.floor(v.progress))}</b></div>`
        : ''
    }</section></aside>`
    : '';
  const soc = v.socials.length
    ? `<nav class="soc">${v.socials.map((s) => `<a href="${esc(s.url)}" rel="me noopener"${s.color ? ` style="--brand:${esc(s.color)}"` : ''}>${icon(s, 'bg')}${icon(s)}<span>${esc(s.name)}${s.handle ? `<small>${esc(s.handle)}</small>` : ''}</span></a>`).join('')}</nav>`
    : '';
  const body = `<main class="g"><section class="field${v.left ? '' : ' full'}"><span class="ghost tnum" aria-hidden="true"${v.left ? ' data-cd="H" data-when="wait"' : ''}>${esc(ghost)}</span><div class="who">${avatar(v)}<span>${esc(v.name)}</span></div><div><h1>${esc(v.head)}</h1><p class="lede">${esc(v.text)}</p></div></section>${v.left ? `<div class="col">${side}${soc}</div>` : soc}</main>`;
  return { css, body };
}

// --- Matrix: siyah zeminde yukarıdan aşağı akan yeşil kod. Sütunlar yarım genişlikte katakana ve rakamlardan oluşur;
// her biri farklı hızda, boyutta ve parlaklıkta akar (derinlik), öndeki karakter parlak, kuyruk sönerek kaybolur.
// Akış tamamen CSS ile, yalnızca kaydırma (transform): canvas yok, her karede çizim yok. Üstte okunaklı bir panelde
// başlık, not, kalan süre ve ilerleme. Rengi ve zemini sabittir. ---

const MATRIX = '#00ff41';
const GLYPHS = Array.from('ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789:=+*<>');
const COLUMNS = 40;

/** Akan kod sütunları: her açılışta aynı (sabit tohumlu sözde rastgele), böylece sayfa ve önizleme tutarlıdır. */
const RAIN = (() => {
  let seed = 0x2f6b1d;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  return Array.from({ length: COLUMNS }, (_, i) => {
    const depth = rnd(); // 0 uzak, 1 yakın
    const size = Math.round(12 + depth * 10);
    const len = 14 + Math.floor(rnd() * 18);
    const chars = Array.from({ length: len }, () => GLYPHS[Math.floor(rnd() * GLYPHS.length)]!);
    const head = chars.pop()!;
    const left = ((i + 0.15 + rnd() * 0.7) / COLUMNS) * 100;
    const dur = 7 + (1 - depth) * 9 + rnd() * 3; // uzaktakiler daha yavaş
    const style = `left:${left.toFixed(2)}%;font-size:${size}px;opacity:${(0.35 + depth * 0.65).toFixed(2)};animation-duration:${dur.toFixed(1)}s;animation-delay:-${(rnd() * dur).toFixed(1)}s`;
    return `<i style="${style}">${chars.join('')}<b>${head}</b></i>`;
  }).join('');
})();

function matrix(v: View) {
  const { d } = v;
  const u = d.maintenancePage;
  const L = v.left;
  const back = v.until
    ? new Intl.DateTimeFormat(intlTag(v.locale), { timeZone: 'Europe/Istanbul', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(v.until))
    : '';
  const pct = new Intl.NumberFormat(intlTag(v.locale), { style: 'percent' }).format(0.33).split('33');
  const css = `:root{--g:${MATRIX};--ink:#dcffe4;--mut:#7fae8a;--line:rgb(0 255 65/.22)}
body{display:grid;grid-template-rows:auto 1fr auto;gap:1.75rem;padding:clamp(1.25rem,4vw,2.5rem);color:var(--ink);text-align:center;background:radial-gradient(80% 60% at 50% 45%,#031207,#000 75%)}
body>:not(.rain){position:relative;z-index:1}
.rain{position:fixed;inset:0;overflow:hidden;pointer-events:none;font-family:var(--m);line-height:1.05}
.rain i{position:absolute;top:0;writing-mode:vertical-rl;text-orientation:upright;letter-spacing:.06em;color:var(--g);font-style:normal;white-space:nowrap;transform:translateY(-100%);
-webkit-mask-image:linear-gradient(to bottom,transparent,#000 80%);mask-image:linear-gradient(to bottom,transparent,#000 80%);animation:fall linear infinite;will-change:transform}
.rain b{font-weight:400;color:#eafff0;text-shadow:0 0 .5em var(--g),0 0 1em var(--g)}
@keyframes fall{to{transform:translateY(100vh)}}
@media (max-width:600px){.rain i:nth-child(2n){display:none}}
@media (prefers-reduced-motion:reduce){.rain{opacity:.3}}
header{font:500 .875rem/1 var(--m);color:var(--mut)}
main{align-self:center;justify-self:center;width:min(100%,38rem);padding:clamp(1.5rem,4vw,2.5rem);border-radius:.5rem;background:rgb(0 6 2/.86);box-shadow:inset 0 0 0 1px var(--line),0 0 3rem rgb(0 255 65/.12),0 30px 80px -30px #000}
h1{font-size:clamp(2rem,5.6vw,3.75rem);line-height:1.05;font-weight:600;font-stretch:var(--wide);letter-spacing:-.025em;color:var(--ink);text-shadow:0 0 .4em rgb(0 255 65/.45);text-wrap:balance}
.cur{display:inline-block;width:.45em;height:.08em;margin-left:.12em;background:var(--g);box-shadow:0 0 .4em var(--g);vertical-align:baseline;animation:blink 1.1s steps(1) infinite}
@keyframes blink{50%{opacity:0}}
.lede{max-width:36ch;margin:1rem auto 0;font-size:clamp(1rem,1.4vw,1.125rem);line-height:1.6;color:var(--mut);text-wrap:pretty}
.cd{display:flex;justify-content:center;align-items:flex-start;gap:.25rem;margin-top:2rem;font-family:var(--m)}.cd>[data-cd-days]{display:contents}
.cell b{display:block;font-size:clamp(2rem,6vw,3.25rem);line-height:1;font-weight:500;color:var(--g);text-shadow:0 0 .35em rgb(0 255 65/.6)}.cell span{display:block;margin-top:.45rem;font-size:.75rem;color:var(--mut)}
.sep{font-size:clamp(2rem,6vw,3.25rem);line-height:1;color:rgb(0 255 65/.45)}
.soon{display:block;margin-top:2rem;font:500 1.25rem/1.3 var(--m);color:var(--g);text-shadow:0 0 .4em rgb(0 255 65/.6)}
/* Bloklu ilerleme: desen yerinde durur, kalan kısmı karartan örtü kayar (desen sıkışmaz). */
.bar{position:relative;height:.55rem;margin:1.75rem auto 0;width:min(100%,24rem);background:repeating-linear-gradient(90deg,var(--g) 0 8px,transparent 8px 11px)}
.bar>i{position:absolute;inset:0;background:rgb(0 6 2/.86);transform:translateX(calc(var(--p,0)*1%))}[dir=rtl] .bar>i{transform:translateX(calc(var(--p,0)*-1%))}
.meta{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.25rem 1rem;width:min(100%,24rem);margin:.6rem auto 0;font:400 .75rem/1.4 var(--m);color:var(--mut)}.meta b{font-weight:500;color:var(--ink)}
.soc{display:flex;flex-wrap:wrap;justify-content:center;gap:.5rem}
.soc a{display:inline-flex;align-items:center;gap:.5rem;min-height:2.75rem;padding:0 .9rem;border-radius:.4rem;color:var(--ink);background:rgb(0 6 2/.8);text-decoration:none;font:500 .8125rem/1 var(--m);box-shadow:inset 0 0 0 1px var(--line);transition:box-shadow .2s}
.soc a:hover,.soc a:focus-visible{outline:0;box-shadow:inset 0 0 0 1px var(--g),0 0 1rem rgb(0 255 65/.3)}.soc svg{width:1rem;height:1rem;fill:var(--g)}
@media (max-width:480px){.cell span{font-size:.6875rem}.meta{justify-content:center}}`;
  const sep = '<span class="sep" aria-hidden="true">:</span>';
  const cell = (k: 'd' | 'h' | 'm' | 's', value: string, unit: string) => `<div class="cell"><b data-cd="${k}">${value}</b><span>${esc(unit)}</span></div>`;
  const cd = L
    ? `<div class="cd tnum" data-when="wait"><div data-cd-days${L.d === 0 ? ' hidden' : ''}>${cell('d', pad(L.d), u.days)}${sep}</div>${cell('h', pad(L.h), u.hours)}${sep}${cell('m', pad(L.m), u.minutes)}${sep}${cell('s', pad(L.s), u.seconds)}</div><span class="soon" data-when="done">${esc(u.soon)}</span>${
        v.progress !== null ? `<div class="bar" ${progressAttrs(v)}><i></i></div>` : ''
      }<div class="meta">${v.progress !== null ? `<span>${esc(u.progress)} <b class="tnum">${esc(pct[0] ?? '')}<span data-cd="p">${Math.floor(v.progress)}</span>${esc(pct[1] ?? '')}</b></span>` : ''}<span>${esc(u.back)} <b class="tnum">${esc(back)}</b></span></div>`
    : '';
  const body = `<div class="rain" aria-hidden="true">${RAIN}</div>
<header>${esc(v.name)}</header>
<main><h1>${esc(v.head)}<span class="cur" aria-hidden="true"></span></h1><p class="lede">${esc(v.text)}</p>${cd}</main>
<footer>${v.socials.length ? `<nav class="soc">${v.socials.map((s) => `<a href="${esc(s.url)}" rel="me noopener">${icon(s)}${esc(s.name)}</a>`).join('')}</nav>` : ''}</footer>`;
  return { css, body };
}

const TEMPLATES: Record<MaintenanceTemplate, (v: View) => { css: string; body: string }> = { minimal, maximal, matrix };

/** Bakım sayfasının HTML'i. `preview`: panel önizlemesi (sayfa süre dolunca yenilenmez). */
export function maintenanceHtml(locale: Locale, content: MaintenanceContent, opts: { preview?: boolean } = {}) {
  const v = view(locale, content);
  const { page } = content;
  const { css, body } = TEMPLATES[page.template](v);
  // Matrix şablonunun rengi ve zemini sabit; diğerlerinde seçilen vurgu rengi ve renk düzeni (light-dark() buna göre çözülür).
  const fixed = page.template === 'matrix';
  const accent = fixed ? { light: MATRIX, dark: MATRIX } : MAINTENANCE_ACCENTS.find((a) => a.key === page.accent) ?? MAINTENANCE_ACCENTS[0]!;
  const scheme = fixed ? 'dark' : page.scheme === 'auto' ? 'light dark' : page.scheme;
  const site = page.font === 'site';
  const root = `:root{color-scheme:${scheme};--a:light-dark(${accent.light},${accent.dark});--on-a:light-dark(#fff,#0b0d12);--f:${site ? `M,${SYSTEM}` : SYSTEM};--m:${MONO};--wide:${site ? '118%' : 'normal'}}`;
  const attrs = [
    v.until ? `data-until="${new Date(v.until).toISOString()}"` : '',
    v.until && content.since ? `data-since="${esc(content.since)}"` : '',
    page.autoOpen ? 'data-auto="1"' : '',
    opts.preview ? 'data-preview="1"' : '',
    v.left?.done ? 'class="done"' : '',
    v.progress !== null ? `style="--p:${v.progress.toFixed(2)}"` : '',
  ].filter(Boolean).join(' ');
  return `<!doctype html><html lang="${v.locale}" dir="${dirOf(v.locale)}" ${attrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="color-scheme" content="${scheme}"><title>${esc(v.head)} · ${esc(v.name)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${root}${site ? SITE_FONT : ''}\n${BASE}\n${css}</style></head><body>${body}${v.until ? `<script>${SCRIPT}</script>` : ''}</body></html>`;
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
