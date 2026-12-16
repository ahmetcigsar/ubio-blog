// Konsol şablonunun kodla ilgili parçaları: düzenleyicide yazılan örnek kod, sözdizimi renklendirmesi ve sayfanın betiği.
// Sayfanın düzeni ve stili maintenance-page.ts'te (consoleTemplate).
import type { MaintenancePage } from '../maintenance';

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Yazılan kodun dili: dosya adı, komut satırının başı ve içerik nesnesinin yazılışı. */
export const CONSOLE_SYNTAX = {
  developer: { file: 'site.ts', prompt: '~/site $', open: 'export const pause = {', key: (k: string) => k, close: '};' },
  hacker: { file: 'unlock.py', prompt: 'root@site:~#', open: 'PAUSE = {', key: (k: string) => `"${k}"`, close: '}' },
} as const;

// Satırlar en çok 38 karakter (telefonda kesilmesin), parçalar en çok 8 satır (yükseklik sabit, sayfa zıplamaz).
export const SNIPPET_LINES = 8;
const SNIPPETS: Record<MaintenancePage['consoleCode'], (accent: string) => string[]> = {
  developer: (accent) => [
    `async function reopen() {
  await backup(db);
  await migrate(db, "latest");
  for (const page of pages) {
    await cache.warm(page.url);
  }
  return server.open({ port: 443 });
}`,
    `test("home is fast", async () => {
  const start = performance.now();
  const page = await visit("/");
  const ms = performance.now() - start;
  expect(page.status).toBe(200);
  expect(ms).toBeLessThan(100);
});`,
    `const theme = createTheme({
  accent: "${accent}",
  radius: 18,
  motion: calm ? 0 : 240,
});

site.use(theme);
await site.publish();`,
  ],
  hacker: () => [
    `def knock(host, ports):
    for port in ports:
        s = socket.socket()
        s.settimeout(0.2)
        if s.connect_ex((host, port)):
            continue
        yield port, s.recv(64)`,
    `def crack(digest, words):
    for word in words:
        h = sha256(word.encode())
        if h.hexdigest() == digest:
            return word
    raise Locked("try harder")`,
    `key = os.urandom(32)
box = SecretBox(key)
with open("site.tar", "rb") as f:
    sealed = box.encrypt(f.read())

print(sealed[:16].hex(" "))
assert box.decrypt(sealed)`,
  ],
};

const TOKEN = /("[^"]*")|\b(export|const|async|await|function|for|of|return|def|in|if|continue|yield|raise|with|as|assert)\b|\b(\d[\d.]*)\b|([A-Za-z_]\w*)(?=\()/g;

/** Kod satırını renk sınıflarıyla işaretler: st metin, kw anahtar sözcük, nu sayı, fn çağrı. */
export function highlight(line: string) {
  let out = '', at = 0;
  for (const m of line.matchAll(TOKEN)) {
    const cls = m[1] ? 'st' : m[2] ? 'kw' : m[3] ? 'nu' : 'fn';
    out += esc(line.slice(at, m.index)) + `<span class="${cls}">${esc(m[0])}</span>`;
    at = m.index + m[0].length;
  }
  return out + esc(line.slice(at));
}

/** Düzenleyicinin altında sırayla yazılan kod parçaları. Betik çalışmazsa (ya da hareket azaltılmışsa) ilki tam görünür. */
export const snippetsHtml = (kind: MaintenancePage['consoleCode'], accent: string) =>
  SNIPPETS[kind](accent)
    .map((code, i) => `<div class="sn"${i ? ' hidden' : ''}>${code.split('\n').map((l) => `<div class="l">${highlight(l)}</div>`).join('')}</div>`)
    .join('');

/** Yazma ve komut satırı.
 *  - İçerik (.doc) ilk karede soluk olarak zaten görünür; imleç üzerinden geçtikçe asıl rengini alır. Böylece başlık
 *    geç gelmez, düzen kaymaz. Arapçada harfler birleşik kaldığı için sözcük sözcük yazılır.
 *  - Ardından .live içinde kod parçaları insan hızında yazılır (satır başlarında duraklar, arada yanlış basıp düzeltir),
 *    silinir ve sıradakine geçilir. Düğmeyle, sekme gizliyken ve "hareketi azalt" seçiliyken yazılmaz.
 *  - Komutların çıktısı yalnızca textContent ile yazılır; veriler formun data-c'sindedir. */
export const CONSOLE_SCRIPT = `(()=>{const D=document,Q=(s,e=D)=>e.querySelector(s),A=(s,e=D)=>[...e.querySelectorAll(s)],E=(t,c,x)=>{const e=D.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const doc=Q(".doc"),btn=Q(".pz"),caret=E("i","c"),calm=matchMedia("(prefers-reduced-motion: reduce)").matches;let paused=false;
const seg=t=>window.Intl&&Intl.Segmenter?[...new Intl.Segmenter(D.documentElement.lang,{granularity:/[\\u0600-\\u06ff]/.test(t)?"word":"grapheme"}).segment(t)].map(x=>x.segment):[...t];
const wait=ms=>new Promise(r=>{const f=()=>paused||D.hidden?setTimeout(f,250):r();setTimeout(f,ms)});
const editor=(root,cut)=>{const W=D.createTreeWalker(root,4),T=[];let n,total=0;while(n=W.nextNode())if(n.data.trim()&&!n.parentNode.closest(".cta"))T.push(n);
const lines=A(".l",root),N=T.map(n=>{const s=E("s"),u=cut(n.data),o={n,s,u,k:u.length,at:total,line:lines.indexOf(n.parentNode.closest(".l"))};n.after(s);total+=u.length;return o});
return{total,N,lines,to(q){const a=N.find(o=>o.at+o.u.length>q)||N[N.length-1];for(const o of N){const k=Math.max(0,Math.min(o.u.length,q-o.at));if(k!==o.k){o.k=k;o.n.data=o.u.slice(0,k).join("");o.s.textContent=o.u.slice(k).join("")}}
a.s.before(caret);lines.forEach((l,i)=>{l.classList.toggle("z",i>a.line);l.classList.toggle("on",i==a.line)});return a},end(){for(const o of N)o.s.remove();lines.forEach(l=>l.classList.remove("on"))}}};
const write=async()=>{const S=A(".sn"),L=S.map(s=>editor(s,t=>t.match(/\\s+|\\S/gu)));for(const l of L){l.to(0);for(const e of l.lines){e.classList.remove("on");e.classList.add("z")}}const d=editor(doc,seg);
for(let q=0,t=0;q<d.total;q+=Math.max(1,Math.round(d.total*Math.min(600,performance.now()-t)/2600))){t=performance.now();d.to(q);await wait(14+Math.random()*16)}d.to(d.total);await wait(500);d.end();
for(let i=0;S.length;i=(i+1)%S.length){S.forEach((s,k)=>s.hidden=k!=i);const l=L[i];let line=0;
for(let q=0;q<=l.total;q++){const a=l.to(q);if(a.line!=line){line=a.line;await wait(160+Math.random()*260)}const ch=a.u[a.k];
if(/[a-z]/.test(ch||"")&&Math.random()<.018){a.n.data+="asdfjkl"[Math.random()*7|0];await wait(210);a.n.data=a.n.data.slice(0,-1);await wait(130)}await wait(28+Math.random()*62)}
caret.classList.add("b");await wait(4200);caret.classList.remove("b");
for(let k=l.lines.length-1;k>=0;k--){const f=l.N.find(o=>o.line==k);if(f){l.to(f.at);await wait(55)}}await wait(350)}};
if(!calm&&doc){write();if(btn){btn.hidden=false;btn.onclick=()=>{paused=!paused;D.documentElement.classList.toggle("stop",paused);btn.setAttribute("aria-label",paused?btn.dataset.play:btn.dataset.pause)}}}
const form=Q(".sh");if(!form)return;const C=JSON.parse(form.dataset.c),inp=Q("input",form),out=Q(".out"),past=[];let at=0;
const row=(a,b)=>{const r=E("div","r");r.append(a,b);out.append(r)},say=t=>out.append(E("div","",t)),two=n=>String(n).padStart(2,"0");
const link=l=>{const a=E("a","",l.n);a.href=l.u;a.rel="me noopener";return a};
const cmds={help(){for(const h of C.help){const b=E("button","",h[0]);b.type="button";b.dataset.run=h[0];row(b,E("span","",h[1]))}},
status(){const u=Date.parse(D.documentElement.dataset.until||"");if(!C.rows.length&&!(C.left&&u))say(C.note);if(C.left&&u){const s=Math.max(0,u-Date.now())/1e3|0,d=s/86400|0;row(E("span","",C.left),E("b","",s?(d?d+" "+C.days+" ":"")+[s/3600%24,s/60%60,s%60].map(n=>two(n|0)).join(":"):C.soon))}for(const r of C.rows)row(E("span","",r[0]),E("b","",r[1]))},
links(){for(const l of C.links)out.append(link(l))},
open(x){const l=x&&C.links.find(l=>l.n.toLowerCase().startsWith(x));if(l){out.append(link(l));location.href=l.u}else cmds.links()},
clear(){out.textContent="";const f=Q(".first");if(f)f.hidden=true},sudo(){say(C.sudo)}};
const run=t=>{t=t.trim();if(!t)return;past.push(t);at=past.length;const e=E("div","e");e.append(E("span","ps",C.ps)," "+t);out.append(e);const[k,...x]=t.toLowerCase().split(/\\s+/);
const ok=k=="sudo"||k=="clear"||k=="status"||C.help.some(h=>h[0].split(" ")[0]==k)||k=="help";ok?cmds[k](x.join(" ")):say(t.split(/\\s+/)[0]+": "+C.no);while(out.childNodes.length>80)out.firstChild.remove();inp.value="";form.scrollIntoView({block:"nearest"})};
form.onsubmit=e=>{e.preventDefault();run(inp.value)};inp.onkeydown=e=>{if(e.key=="ArrowUp"||e.key=="ArrowDown"){e.preventDefault();at=Math.max(0,Math.min(past.length,at+(e.key=="ArrowUp"?-1:1)));inp.value=past[at]||""}};
Q(".side").onclick=e=>{const b=e.target.closest("[data-run]");if(b)run(b.dataset.run);else if(!e.target.closest("a,input")&&!String(getSelection()))inp.focus({preventScroll:true})}})();`;
