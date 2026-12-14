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

// --- Minimalist: tek sütun yazı. Vurgu rengi yalnızca nabız noktasında ve ince ilerleme çizgisinde. ---

function minimal(v: View) {
  const { d } = v;
  const css = `:root{--bg:light-dark(#fafafa,#0b0c0f);--ink:light-dark(#111318,#f1f2f5);--mut:light-dark(#5d6372,#9ba1b0);--line:light-dark(#e4e5ea,#24272e)}
body{display:grid;grid-template-rows:auto 1fr auto;gap:2rem;padding:clamp(1.25rem,5vw,3.5rem);background:var(--bg);color:var(--ink)}
header{display:flex;align-items:center;gap:.7rem;font-weight:600;font-size:.9375rem}
.av{width:2.25rem;height:2.25rem;border-radius:50%;object-fit:cover;display:grid;place-items:center;background:var(--line);font-weight:700;font-size:.875rem}
main{align-self:center;width:min(100%,40rem)}
h1{font-size:clamp(2.25rem,6.5vw,4.25rem);line-height:1.04;font-weight:700;font-stretch:var(--wide);letter-spacing:-.035em;text-wrap:balance}
p{margin-top:1.1rem;max-width:36ch;font-size:clamp(1.05rem,1.4vw,1.2rem);color:var(--mut);text-wrap:pretty}
.st{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem 1.1rem;margin-top:2.25rem;font-size:.9375rem;color:var(--mut)}.st b{color:var(--ink);font-weight:600}
.dot{width:.5rem;height:.5rem;border-radius:50%;background:var(--a);animation:pulse 2s ease-in-out infinite}@keyframes pulse{50%{opacity:.25}}
.bar{height:2px;margin-top:1rem;border-radius:2px;background:var(--line)}.bar>i{background:var(--a)}
footer{display:flex;flex-wrap:wrap;gap:0 1.25rem;font-size:.875rem}footer a{display:inline-flex;align-items:center;gap:.45rem;min-height:2.75rem;color:var(--mut);text-decoration:none}footer a:hover{color:var(--a)}footer svg{width:1rem;height:1rem;fill:currentColor}`;
  const st = v.left
    ? `<div class="st tnum"><span class="dot" aria-hidden="true"></span><span data-when="wait">${esc(d.maintenancePage.back)} <b>${esc(v.backAt!)}</b></span><b data-when="wait"><span data-cd-days${v.left.d === 0 ? ' hidden' : ''}><span data-cd="d">${v.left.d}</span> ${esc(d.maintenancePage.days)} </span><span data-cd="h">${pad(v.left.h)}</span>:<span data-cd="m">${pad(v.left.m)}</span>:<span data-cd="s">${pad(v.left.s)}</span></b><b data-when="done">${esc(d.maintenancePage.soon)}</b></div>${v.progress !== null ? `<div class="bar" ${progressAttrs(v)}><i></i></div>` : ''}`
    : '';
  const body = `<header>${avatar(v)}<span>${esc(v.name)}</span></header>
<main><h1>${esc(v.head)}</h1><p>${esc(v.text)}</p>${st}</main>
<footer>${v.socials.map((s) => `<a href="${esc(s.url)}" rel="me noopener">${icon(s)}${esc(s.name)}</a>`).join('')}</footer>`;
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

// --- Fütüristik: her zaman koyu. Durağan nokta ızgarası, ilerleme halkası (SVG), mono sayaç. ---

function futuristic(v: View) {
  const { d } = v;
  const C = 276.46; // 2πr, r = 44
  const css = `:root{--bg:#05060a;--ink:#e9f1ff;--mut:#8792a8;--line:rgb(255 255 255/.1);--edge:color-mix(in srgb,var(--a) 38%,transparent)}
body{display:grid;grid-template-rows:auto 1fr auto;gap:1.5rem;padding:clamp(1rem,3vw,2rem);color:var(--ink);background:radial-gradient(70% 55% at 50% 40%,color-mix(in srgb,var(--a) 14%,transparent),transparent 70%),radial-gradient(circle,rgb(255 255 255/.08) 1px,transparent 1.3px) 0 0/22px 22px,var(--bg)}
.top{display:flex;justify-content:space-between;align-items:center;gap:1rem;font:500 .75rem/1 var(--m);letter-spacing:.14em;text-transform:uppercase;color:var(--mut)}
.who{display:flex;align-items:center;gap:.65rem;color:var(--ink)}.av{width:1.9rem;height:1.9rem;border-radius:.55rem;object-fit:cover;display:grid;place-items:center;font-weight:700;box-shadow:0 0 0 1px var(--edge)}
.cur{display:inline-block;width:.5em;height:1em;margin-inline-start:.15em;background:var(--a);vertical-align:-.15em;animation:blink 1.1s steps(1) infinite}@keyframes blink{50%{opacity:0}}
main{align-self:center;justify-self:center;display:grid;justify-items:center;gap:clamp(1rem,2.5vh,1.6rem);width:min(100%,58rem);text-align:center}
.hud{position:relative;display:grid;place-items:center;width:clamp(8.5rem,20vmin,11.5rem);aspect-ratio:1}
.hud::before{content:'';position:absolute;inset:20%;border-radius:50%;box-shadow:0 0 70px 8px color-mix(in srgb,var(--a) 32%,transparent)}
.hud svg{position:absolute;inset:0;width:100%;height:100%;fill:none}
.trk{stroke:var(--line);stroke-width:2}.arc{stroke:var(--a);stroke-width:2.6;stroke-linecap:round;stroke-dasharray:${C};stroke-dashoffset:calc(${C}px * (1 - var(--p,0) / 100));transition:stroke-dashoffset 1s linear}
.spin{stroke:var(--a);stroke-width:1;stroke-dasharray:1.5 5;opacity:.55;transform-origin:50px 50px;animation:spin 16s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
.pct{position:relative;font:600 clamp(1.5rem,4.2vmin,2.2rem)/1 var(--m);letter-spacing:-.02em}.pct small{font-size:.5em;color:var(--mut)}
.core{position:relative;width:24%;aspect-ratio:1;border-radius:50%;background:var(--a);animation:pulse 2.2s ease-in-out infinite}@keyframes pulse{50%{opacity:.35;transform:scale(.8)}}
h1{font-size:clamp(2rem,6vw,4.5rem);line-height:.98;font-weight:750;font-stretch:var(--wide);letter-spacing:.01em;text-transform:uppercase;text-wrap:balance;background:linear-gradient(180deg,#fff 30%,color-mix(in srgb,var(--a) 75%,#fff));-webkit-background-clip:text;background-clip:text;color:transparent}
p{max-width:44ch;font-size:clamp(1rem,1.4vw,1.125rem);line-height:1.6;color:var(--mut);text-wrap:pretty}
.cd{display:flex;gap:clamp(.35rem,1.2vw,.6rem)}.cd>[data-cd-days]{display:contents}
.cell{min-width:clamp(3.8rem,10vw,5.25rem);padding:.75rem .5rem .6rem;border-radius:.75rem;background:rgb(255 255 255/.03);box-shadow:inset 0 0 0 1px var(--edge)}
.cell b{display:block;font:600 clamp(1.6rem,4.4vw,2.6rem)/1 var(--m);color:#fff}.cell span{display:block;margin-top:.45rem;font:500 .625rem/1 var(--m);letter-spacing:.16em;text-transform:uppercase;color:var(--mut)}
.soon{font:600 .9375rem/1 var(--m);letter-spacing:.2em;text-transform:uppercase;color:var(--a)}
nav{display:flex;flex-wrap:wrap;justify-content:center;gap:.5rem}nav a{display:grid;place-items:center;width:2.75rem;height:2.75rem;border-radius:.8rem;box-shadow:inset 0 0 0 1px var(--line);color:var(--mut);transition:color .2s,box-shadow .2s}nav a:hover{color:#fff;box-shadow:inset 0 0 0 1px var(--a)}nav svg{width:1.1rem;height:1.1rem;fill:currentColor}
@media (max-width:600px){.top .back{display:none}}`;
  const ring = `<svg viewBox="0 0 100 100" aria-hidden="true"><circle class="spin" cx="50" cy="50" r="36"/><circle class="trk" cx="50" cy="50" r="44"/>${v.progress !== null ? `<circle class="arc" cx="50" cy="50" r="44" transform="rotate(-90 50 50)"/>` : ''}</svg>`;
  const center = v.progress !== null ? `<div class="pct tnum" ${progressAttrs(v)}><span data-cd="p">${Math.floor(v.progress)}</span><small>%</small></div>` : '<div class="core" aria-hidden="true"></div>';
  const cd = v.left
    ? `<div class="cd tnum" data-when="wait">${cells(v, (k, value, unit) => `<div class="cell"><b data-cd="${k}">${value}</b><span>${esc(unit)}</span></div>`)}</div><div class="soon" data-when="done">${esc(d.maintenancePage.soon)}</div>`
    : '';
  const body = `<header class="top"><span class="who">${avatar(v)}${esc(v.name)}<span class="cur" aria-hidden="true"></span></span>${v.backAt ? `<span class="back tnum">${esc(d.maintenancePage.back)} · ${esc(v.backAt)}</span>` : ''}</header>
<main><div class="hud">${ring}${center}</div><h1>${esc(v.head)}</h1><p>${esc(v.text)}</p>${cd}</main>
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
