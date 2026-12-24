// Yazı alanının Markdown çözümleyicisi: sitenin tanıdığı yazım (GFM tablo, görev listesi, üstü çizili, çıplak adres).
import { defineLanguageFacet, Language, languageDataProp } from '@codemirror/language';
import { Autolink, parser, Strikethrough, Table, TaskList } from '@lezer/markdown';

const data = defineLanguageFacet({});
export const markdownLanguage = new Language(data, parser.configure([Table, TaskList, Strikethrough, Autolink, { props: [languageDataProp.add({ Document: data })] }]), [], 'markdown');
