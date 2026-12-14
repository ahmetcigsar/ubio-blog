// Bakım sayfası: seçilen temada (minimalist, maksimalist, fütüristik) tek parça HTML. Ziyaretçiye ara katmandaki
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
if(s&&u>s){const p=Math.min(100,Math.max(0,(Date.now()-s)/(u-s)*100));r.style.setProperty("--p",p.toFixed(2));for(const e of q('[data-cd="p"]'))e.textContent=Math.floor(p);const a=p/50*Math.PI,y=Math.sin(a);for(const e of q("[data-orbit]")){e.setAttribute("cx",(200+180*Math.cos(a)).toFixed(1));e.setAttribute("cy",(200+62*y).toFixed(1))}for(const e of q("[data-orbit-side]"))e.style.opacity=(e.dataset.orbitSide=="front")==(y>=0)?"":0;for(const e of q("[data-trail]"))e.setAttribute("stroke-dasharray",p.toFixed(2)+" 100")}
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

// --- Fütüristik: her zaman koyu, gece mavisi bir uzay. İlerleme bir yörüngedir: ortada gezegen (profil görseli ya da
// vurgu renginde bir küre), eğik yörüngede bir uydu. Uydunun yeri gerçek ilerlemedir; tahmini dönüşte turu tamamlar,
// arkasında vurgu renginde iz bırakır, gezegenin arkasına geçince onun arkasında kalır. Yazı ince ve normal harfli. ---

/** Yörünge (SVG, 400×400 düzlemin 60–340 arası görünür): merkez 200,200; yarıçaplar 180 ve 62; -14° eğik. İlerleme açısı sağdan, saat yönünde. */
const ORBIT = { rx: 180, ry: 62, tilt: -14 };
const orbitAt = (p: number) => {
  const a = (p / 50) * Math.PI;
  return { cx: (200 + ORBIT.rx * Math.cos(a)).toFixed(1), cy: (200 + ORBIT.ry * Math.sin(a)).toFixed(1), front: Math.sin(a) >= 0 };
};

function futuristic(v: View) {
  const { d } = v;
  const u = d.maintenancePage;
  // İlerleme bilinmiyorsa uydu yörüngenin önünde, sabit bir noktada durur ve iz çizilmez.
  const p = v.progress ?? 30;
  const at = orbitAt(p);
  const pct = new Intl.NumberFormat(intlTag(v.locale), { style: 'percent' }).format(0.33).split('33');
  const back = v.until
    ? new Intl.DateTimeFormat(intlTag(v.locale), { timeZone: 'Europe/Istanbul', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(v.until))
    : '';
  const css = `:root{--bg:#070916;--ink:#eef0fb;--mut:#9ba2bd;--line:rgb(255 255 255/.12)}
body{display:grid;grid-template-rows:auto 1fr auto;gap:1.5rem;padding:clamp(1.25rem,3.5vw,2.75rem);color:var(--ink);background:
radial-gradient(1px 1px at 12% 18%,rgb(255 255 255/.55),transparent),radial-gradient(1px 1px at 68% 9%,rgb(255 255 255/.4),transparent),radial-gradient(1.5px 1.5px at 84% 34%,rgb(255 255 255/.5),transparent),radial-gradient(1px 1px at 41% 72%,rgb(255 255 255/.35),transparent),radial-gradient(1px 1px at 23% 88%,rgb(255 255 255/.45),transparent),radial-gradient(1px 1px at 92% 81%,rgb(255 255 255/.3),transparent),radial-gradient(1px 1px at 55% 41%,rgb(255 255 255/.25),transparent),
radial-gradient(60% 50% at 78% 38%,color-mix(in srgb,var(--a) 16%,transparent),transparent 70%),linear-gradient(170deg,#070916,#0d1130);background-size:420px 420px,420px 420px,420px 420px,420px 420px,420px 420px,420px 420px,420px 420px,auto,auto;background-attachment:fixed}
header{font-size:.9375rem;font-weight:600;letter-spacing:.01em}
main{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);align-items:center;gap:clamp(2rem,5vw,5rem);width:min(100%,76rem);margin:0 auto}
h1{font-size:clamp(2.6rem,6.2vw,5.5rem);line-height:1.02;font-weight:300;font-stretch:var(--wide);letter-spacing:-.035em;text-wrap:balance}
.lede{max-width:36ch;margin-top:1.25rem;font-size:clamp(1.05rem,1.4vw,1.2rem);line-height:1.6;color:var(--mut);text-wrap:pretty}
.cd{display:flex;align-items:flex-start;gap:.35rem;margin-top:clamp(2rem,4vh,3rem)}.cd>[data-cd-days]{display:contents}
.cell b{display:block;font-size:clamp(2.6rem,5vw,4rem);line-height:1;font-weight:200;letter-spacing:-.02em}.cell span{display:block;margin-top:.5rem;font-size:.8125rem;color:var(--mut)}
.sep{font-size:clamp(2.6rem,5vw,4rem);line-height:1;font-weight:200;color:rgb(255 255 255/.3)}
.soon{display:block;margin-top:2.5rem;font-size:clamp(1.5rem,2.6vw,2rem);font-weight:300}
.ret{margin-top:1.5rem;font-size:.9375rem;color:var(--mut)}.ret b{color:var(--ink);font-weight:500}
.sky{position:relative;justify-self:center;width:min(100%,32rem);animation:arrive 1.2s cubic-bezier(.16,1,.3,1) both}
@keyframes arrive{from{opacity:.5;transform:scale(.94)}}
.sky svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;fill:none}.sky .box{position:relative;aspect-ratio:400/280}
.ring{stroke:var(--line);stroke-width:1}.ring2{stroke:rgb(255 255 255/.06);stroke-width:1;stroke-dasharray:2 7}
.trail{stroke:var(--a);stroke-width:2;stroke-linecap:round}
.halo{fill:var(--a);opacity:.22;animation:halo 2.6s ease-in-out infinite}@keyframes halo{50%{opacity:.08}}.core{fill:#fff}
.planet{position:absolute;top:50%;left:50%;width:30%;aspect-ratio:1;margin:-15% 0 0 -15%;border-radius:50%;overflow:hidden;background:radial-gradient(circle at 32% 28%,color-mix(in srgb,var(--a) 55%,#fff),var(--a) 45%,color-mix(in srgb,var(--a) 35%,#05060f));box-shadow:0 0 70px color-mix(in srgb,var(--a) 34%,transparent)}
.planet::after{content:'';position:absolute;inset:0;border-radius:inherit;box-shadow:inset -14px -18px 34px rgb(3 4 12/.6),inset 6px 8px 18px rgb(255 255 255/.12)}
.planet img{width:100%;height:100%;object-fit:cover}
.cap{margin-top:.75rem;text-align:center;font-size:.875rem;color:var(--mut)}.cap b{color:var(--ink);font-weight:500}
footer nav{display:flex;flex-wrap:wrap;gap:.5rem}footer a{display:grid;place-items:center;width:2.75rem;height:2.75rem;border-radius:50%;box-shadow:inset 0 0 0 1px var(--line);color:var(--mut);transition:color .2s,box-shadow .2s}
footer a:hover,footer a:focus-visible{color:var(--ink);box-shadow:inset 0 0 0 1px var(--a);outline:0}footer svg{width:1.05rem;height:1.05rem;fill:currentColor}
@media (max-width:820px){main{grid-template-columns:1fr;gap:2rem}.sky{order:-1;width:min(88%,22rem)}}`;

  const sat = (side: 'front' | 'back') => {
    const hidden = (side === 'front') !== at.front ? ' style="opacity:0"' : '';
    return `<g${hidden} data-orbit-side="${side}"><circle class="halo" r="14" cx="${at.cx}" cy="${at.cy}" data-orbit/><circle class="core" r="4.5" cx="${at.cx}" cy="${at.cy}" data-orbit/></g>`;
  };
  const trail = v.progress !== null ? `<ellipse class="trail" cx="200" cy="200" rx="${ORBIT.rx}" ry="${ORBIT.ry}" pathLength="100" stroke-dasharray="${p.toFixed(2)} 100" data-trail/>` : '';
  const g = `transform="rotate(${ORBIT.tilt} 200 200)"`;
  // Arka katman gezegenin altında (yörüngenin tamamı), ön katman üstünde (yalnızca yakın yarısı).
  const backSvg = `<svg viewBox="0 60 400 280" aria-hidden="true"><g ${g}><ellipse class="ring2" cx="200" cy="200" rx="196" ry="76"/><ellipse class="ring" cx="200" cy="200" rx="${ORBIT.rx}" ry="${ORBIT.ry}"/>${trail}${sat('back')}</g></svg>`;
  const frontSvg = `<svg viewBox="0 60 400 280" aria-hidden="true"><defs><clipPath id="near"><rect x="0" y="200" width="400" height="200"/></clipPath></defs><g ${g}><g clip-path="url(#near)"><ellipse class="ring" cx="200" cy="200" rx="${ORBIT.rx}" ry="${ORBIT.ry}"/>${trail}</g>${sat('front')}</g></svg>`;
  const planet = `<div class="planet">${v.avatar ? `<img src="${esc(v.avatar)}" alt="" width="160" height="160" decoding="async">` : ''}</div>`;
  const cap = v.progress !== null
    ? `<p class="cap" ${progressAttrs(v)}>${esc(u.progress)} <b class="tnum">${esc(pct[0] ?? '')}<span data-cd="p">${Math.floor(v.progress)}</span>${esc(pct[1] ?? '')}</b></p>`
    : '';
  // Ayraç gün hücresiyle birlikte gizlenir: gün kalmayınca sayaç "05 : 20 : 31" olur.
  const cell = (k: 'd' | 'h' | 'm' | 's', value: string, unit: string) => `<div class="cell"><b data-cd="${k}">${value}</b><span>${esc(unit)}</span></div>`;
  const sep = '<span class="sep" aria-hidden="true">:</span>';
  const L = v.left;
  const cd = L
    ? `<div class="cd tnum" data-when="wait"><div data-cd-days${L.d === 0 ? ' hidden' : ''}>${cell('d', String(L.d), u.days)}${sep}</div>${cell('h', pad(L.h), u.hours)}${sep}${cell('m', pad(L.m), u.minutes)}${sep}${cell('s', pad(L.s), u.seconds)}</div><span class="soon" data-when="done">${esc(u.soon)}</span><p class="ret">${esc(u.back)} <b>${esc(back)}</b></p>`
    : '';
  const body = `<header>${esc(v.name)}</header>
<main><div><h1>${esc(v.head)}</h1><p class="lede">${esc(v.text)}</p>${cd}</div><div class="sky"><div class="box">${backSvg}${planet}${frontSvg}</div>${cap}</div></main>
<footer>${v.socials.length ? `<nav>${v.socials.map((s) => `<a href="${esc(s.url)}" rel="me noopener" aria-label="${esc(s.name)}">${icon(s)}</a>`).join('')}</nav>` : ''}</footer>`;
  return { css, body };
}

const TEMPLATES: Record<MaintenanceTemplate, (v: View) => { css: string; body: string }> = { minimal, maximal, futuristic };

/** Bakım sayfasının HTML'i. `preview`: panel önizlemesi (sayfa süre dolunca yenilenmez). */
export function maintenanceHtml(locale: Locale, content: MaintenanceContent, opts: { preview?: boolean } = {}) {
  const v = view(locale, content);
  const { page } = content;
  const { css, body } = TEMPLATES[page.template](v);
  const accent = MAINTENANCE_ACCENTS.find((a) => a.key === page.accent) ?? MAINTENANCE_ACCENTS[0]!;
  // Fütüristik tema her zaman koyu; diğerlerinde seçilen düzen (light-dark() değerleri buna göre çözülür).
  const scheme = page.template === 'futuristic' ? 'dark' : page.scheme === 'auto' ? 'light dark' : page.scheme;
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
