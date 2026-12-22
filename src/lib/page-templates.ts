// Yeni sayfanın hazır şablonları: özgeçmiş, kullandıklarım, projeler, şu sıralar ve sık sorulan sorular. Başlıklar ve örnek
// satırlar sayfanın dilindedir (panelin değil); çevirisi olmayan dilde İngilizcesi kullanılır. Panelde görünen adları
// components/admin/pages/PageTemplates.tsx'tedir.
import type { PageKind, PageLayout } from '../db/schema';

export type TemplateKey = 'resume' | 'uses' | 'projects' | 'now' | 'faq';
export interface PageTemplate { key: TemplateKey; kind: PageKind; layout: PageLayout; toc: boolean; showDate: boolean }
export const PAGE_TEMPLATES: PageTemplate[] = [
  { key: 'resume', kind: 'profile', layout: 'narrow', toc: false, showDate: true },
  { key: 'uses', kind: 'page', layout: 'narrow', toc: true, showDate: true },
  { key: 'projects', kind: 'collection', layout: 'narrow', toc: false, showDate: false },
  { key: 'now', kind: 'page', layout: 'narrow', toc: false, showDate: true },
  { key: 'faq', kind: 'faq', layout: 'narrow', toc: true, showDate: false },
];

type Text = { title: string; body: string };
const list = (...items: string[]) => items.map((x) => `- ${x}`).join('\n');
const sections = (intro: string, ...parts: [string, string][]) => [intro, ...parts.map(([h, b]) => `## ${h}\n\n${b}`)].filter(Boolean).join('\n\n');

interface Words {
  resume: { title: string; intro: string; work: string; job: string; years: string; did: string; school: string; degree: string; skills: string; skill: string; contact: string; reach: string };
  uses: { title: string; intro: string; desk: string; software: string; phone: string; item: string; why: string };
  projects: { title: string; intro: string; name: string; what: string; link: string };
  now: { title: string; intro: string; working: string; reading: string; learning: string; item: string };
  faq: { title: string; intro: string; q1: string; q2: string; q3: string; a: string };
}

const WORDS: Record<string, Words> = {
  en: {
    resume: { title: 'Résumé', intro: 'Who you are and what you do, in two or three sentences.', work: 'Experience', job: 'Job title, company', years: '2022 – today', did: 'What you did and what came of it', school: 'Education', degree: 'Degree, school (year)', skills: 'Skills', skill: 'Skill', contact: 'Contact', reach: 'How people can reach you' },
    uses: { title: 'Uses', intro: 'The equipment and software I use every day.', desk: 'Desk', software: 'Software', phone: 'Phone', item: 'Name', why: 'why you use it' },
    projects: { title: 'Projects', intro: 'Things I have made or am working on.', name: 'Project name', what: 'What it does and who it is for.', link: 'Visit the project' },
    now: { title: 'Now', intro: 'What I am busy with these days.', working: 'Working on', reading: 'Reading and watching', learning: 'Learning', item: 'A short line' },
    faq: { title: 'Frequently asked questions', intro: 'Answers to the questions I get most.', q1: 'What is this site about?', q2: 'How can I contact you?', q3: 'May I quote your posts?', a: 'Write a short, direct answer.' },
  },
  tr: {
    resume: { title: 'Özgeçmiş', intro: 'Kim olduğunuzu ve ne yaptığınızı iki üç cümleyle anlatın.', work: 'Deneyim', job: 'Görev, kurum', years: '2022 – bugün', did: 'Ne yaptığınız ve sonucu', school: 'Eğitim', degree: 'Bölüm, okul (yıl)', skills: 'Beceriler', skill: 'Beceri', contact: 'İletişim', reach: 'Size nasıl ulaşılabileceği' },
    uses: { title: 'Kullandıklarım', intro: 'Her gün kullandığım donanım ve yazılımlar.', desk: 'Masa', software: 'Yazılım', phone: 'Telefon', item: 'Adı', why: 'neden kullandığınız' },
    projects: { title: 'Projeler', intro: 'Yaptığım ve üzerinde çalıştığım işler.', name: 'Projenin adı', what: 'Ne işe yaradığı ve kimin için olduğu.', link: 'Projeye git' },
    now: { title: 'Şu sıralar', intro: 'Bu günlerde nelerle uğraştığım.', working: 'Üzerinde çalıştıklarım', reading: 'Okuduklarım ve izlediklerim', learning: 'Öğrendiklerim', item: 'Kısa bir satır' },
    faq: { title: 'Sık sorulan sorular', intro: 'En çok sorulan soruların yanıtları.', q1: 'Bu site ne hakkında?', q2: 'Size nasıl ulaşabilirim?', q3: 'Yazılarınızdan alıntı yapabilir miyim?', a: 'Kısa ve doğrudan bir yanıt yazın.' },
  },
  es: {
    resume: { title: 'Currículum', intro: 'Quién eres y a qué te dedicas, en dos o tres frases.', work: 'Experiencia', job: 'Puesto, empresa', years: '2022 – hoy', did: 'Qué hiciste y qué resultado tuvo', school: 'Formación', degree: 'Título, centro (año)', skills: 'Habilidades', skill: 'Habilidad', contact: 'Contacto', reach: 'Cómo pueden contactar contigo' },
    uses: { title: 'Lo que uso', intro: 'El equipo y los programas que uso a diario.', desk: 'Escritorio', software: 'Programas', phone: 'Teléfono', item: 'Nombre', why: 'por qué lo usas' },
    projects: { title: 'Proyectos', intro: 'Cosas que he hecho o en las que trabajo.', name: 'Nombre del proyecto', what: 'Qué hace y para quién es.', link: 'Ver el proyecto' },
    now: { title: 'Ahora', intro: 'En qué ando estos días.', working: 'Trabajando en', reading: 'Leyendo y viendo', learning: 'Aprendiendo', item: 'Una línea breve' },
    faq: { title: 'Preguntas frecuentes', intro: 'Respuestas a las preguntas que más recibo.', q1: '¿De qué trata este sitio?', q2: '¿Cómo puedo contactar contigo?', q3: '¿Puedo citar tus artículos?', a: 'Escribe una respuesta breve y directa.' },
  },
  ar: {
    resume: { title: 'السيرة الذاتية', intro: 'من أنت وماذا تعمل، في جملتين أو ثلاث.', work: 'الخبرة', job: 'المسمى الوظيفي، الشركة', years: '2022 – الآن', did: 'ما الذي قمت به وما نتيجته', school: 'التعليم', degree: 'الشهادة، المؤسسة (السنة)', skills: 'المهارات', skill: 'مهارة', contact: 'التواصل', reach: 'كيف يمكن الوصول إليك' },
    uses: { title: 'ما أستخدمه', intro: 'الأجهزة والبرامج التي أستخدمها كل يوم.', desk: 'المكتب', software: 'البرامج', phone: 'الهاتف', item: 'الاسم', why: 'سبب استخدامه' },
    projects: { title: 'المشاريع', intro: 'أعمال أنجزتها أو أعمل عليها.', name: 'اسم المشروع', what: 'ماذا يفعل ولمن هو.', link: 'زيارة المشروع' },
    now: { title: 'الآن', intro: 'ما يشغلني هذه الأيام.', working: 'أعمل على', reading: 'أقرأ وأشاهد', learning: 'أتعلم', item: 'سطر قصير' },
    faq: { title: 'الأسئلة الشائعة', intro: 'إجابات عن أكثر الأسئلة التي تصلني.', q1: 'عمّ يتحدث هذا الموقع؟', q2: 'كيف يمكنني التواصل معك؟', q3: 'هل يمكنني الاقتباس من مقالاتك؟', a: 'اكتب إجابة قصيرة ومباشرة.' },
  },
  ja: {
    resume: { title: '履歴書', intro: 'あなたが誰で何をしているかを二、三文で書きます。', work: '職歴', job: '役職、会社名', years: '2022年 – 現在', did: '担当したことと成果', school: '学歴', degree: '学位、学校名（年）', skills: 'スキル', skill: 'スキル名', contact: '連絡先', reach: '連絡方法' },
    uses: { title: '使っているもの', intro: '毎日使っている機材とソフトウェアです。', desk: 'デスク', software: 'ソフトウェア', phone: 'スマートフォン', item: '名前', why: '使っている理由' },
    projects: { title: 'プロジェクト', intro: '作ったもの、取り組んでいるものです。', name: 'プロジェクト名', what: '何をするもので、誰のためのものか。', link: 'プロジェクトを見る' },
    now: { title: '近況', intro: '最近取り組んでいることです。', working: '取り組んでいること', reading: '読んでいるもの、見ているもの', learning: '学んでいること', item: '短い一行' },
    faq: { title: 'よくある質問', intro: 'よくいただく質問への回答です。', q1: 'このサイトは何についてのサイトですか？', q2: '連絡するにはどうすればよいですか？', q3: '記事を引用してもよいですか？', a: '短く、はっきり答えます。' },
  },
  ko: {
    resume: { title: '이력서', intro: '자신이 누구이고 무슨 일을 하는지 두세 문장으로 적으세요.', work: '경력', job: '직책, 회사', years: '2022 – 현재', did: '한 일과 그 결과', school: '학력', degree: '학위, 학교 (연도)', skills: '기술', skill: '기술 이름', contact: '연락처', reach: '연락하는 방법' },
    uses: { title: '사용하는 것들', intro: '매일 쓰는 장비와 소프트웨어입니다.', desk: '책상', software: '소프트웨어', phone: '휴대폰', item: '이름', why: '사용하는 이유' },
    projects: { title: '프로젝트', intro: '만들었거나 작업 중인 것들입니다.', name: '프로젝트 이름', what: '무엇을 하고 누구를 위한 것인지.', link: '프로젝트 보기' },
    now: { title: '요즘', intro: '요즘 하고 있는 일입니다.', working: '작업 중인 일', reading: '읽고 보는 것', learning: '배우는 것', item: '짧은 한 줄' },
    faq: { title: '자주 묻는 질문', intro: '가장 많이 받는 질문에 대한 답입니다.', q1: '이 사이트는 무엇에 관한 곳인가요?', q2: '어떻게 연락할 수 있나요?', q3: '글을 인용해도 되나요?', a: '짧고 분명하게 답하세요.' },
  },
  th: {
    resume: { title: 'ประวัติย่อ', intro: 'เล่าว่าคุณคือใครและทำอะไรในสองสามประโยค', work: 'ประสบการณ์', job: 'ตำแหน่ง, บริษัท', years: '2022 – ปัจจุบัน', did: 'สิ่งที่ทำและผลลัพธ์', school: 'การศึกษา', degree: 'วุฒิ, สถาบัน (ปี)', skills: 'ทักษะ', skill: 'ชื่อทักษะ', contact: 'ติดต่อ', reach: 'วิธีติดต่อคุณ' },
    uses: { title: 'สิ่งที่ใช้', intro: 'อุปกรณ์และซอฟต์แวร์ที่ใช้ทุกวัน', desk: 'โต๊ะทำงาน', software: 'ซอฟต์แวร์', phone: 'โทรศัพท์', item: 'ชื่อ', why: 'เหตุผลที่ใช้' },
    projects: { title: 'โปรเจกต์', intro: 'สิ่งที่ทำแล้วหรือกำลังทำอยู่', name: 'ชื่อโปรเจกต์', what: 'ทำอะไรและเหมาะกับใคร', link: 'ไปที่โปรเจกต์' },
    now: { title: 'ช่วงนี้', intro: 'ช่วงนี้กำลังทำอะไรอยู่', working: 'กำลังทำ', reading: 'กำลังอ่านและดู', learning: 'กำลังเรียนรู้', item: 'ข้อความสั้น ๆ หนึ่งบรรทัด' },
    faq: { title: 'คำถามที่พบบ่อย', intro: 'คำตอบของคำถามที่ถูกถามบ่อยที่สุด', q1: 'เว็บไซต์นี้เกี่ยวกับอะไร?', q2: 'จะติดต่อคุณได้อย่างไร?', q3: 'ขออ้างอิงบทความของคุณได้ไหม?', a: 'เขียนคำตอบสั้น ๆ ที่ตรงประเด็น' },
  },
  'zh-Hans': {
    resume: { title: '简历', intro: '用两三句话介绍你是谁、做什么。', work: '工作经历', job: '职位，公司', years: '2022 – 至今', did: '你做了什么，结果如何', school: '教育背景', degree: '学位，学校（年份）', skills: '技能', skill: '技能名称', contact: '联系方式', reach: '别人如何联系你' },
    uses: { title: '我在用什么', intro: '我每天使用的设备和软件。', desk: '书桌', software: '软件', phone: '手机', item: '名称', why: '使用的理由' },
    projects: { title: '项目', intro: '我做过的和正在做的事情。', name: '项目名称', what: '它做什么，适合谁。', link: '查看项目' },
    now: { title: '近况', intro: '我最近在忙的事情。', working: '正在做', reading: '在读和在看', learning: '在学', item: '简短的一行' },
    faq: { title: '常见问题', intro: '我最常被问到的问题和回答。', q1: '这个网站是关于什么的？', q2: '怎样联系你？', q3: '我可以引用你的文章吗？', a: '写一个简短直接的回答。' },
  },
};

export function pageTemplateText(key: TemplateKey, locale: string): Text {
  const w = WORDS[locale] ?? WORDS.en!;
  if (key === 'resume') {
    const x = w.resume;
    return { title: x.title, body: sections(x.intro, [x.work, `### ${x.job}\n\n${x.years}\n\n${list(x.did)}`], [x.school, list(x.degree)], [x.skills, list(x.skill, x.skill)], [x.contact, x.reach]) };
  }
  if (key === 'uses') {
    const x = w.uses;
    const row = list(`**${x.item}**: ${x.why}`);
    return { title: x.title, body: sections(x.intro, [x.desk, row], [x.software, row], [x.phone, row]) };
  }
  if (key === 'projects') {
    const x = w.projects;
    const one = `${x.what}\n\n[${x.link}](https://example.com)`;
    return { title: x.title, body: sections(x.intro, [`${x.name} 1`, one], [`${x.name} 2`, one]) };
  }
  if (key === 'now') {
    const x = w.now;
    return { title: x.title, body: sections(x.intro, [x.working, list(x.item)], [x.reading, list(x.item)], [x.learning, list(x.item)]) };
  }
  const x = w.faq;
  return { title: x.title, body: sections(x.intro, [x.q1, x.a], [x.q2, x.a], [x.q3, x.a]) };
}
