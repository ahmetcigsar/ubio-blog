-- Siteyle gelen yeni diller. Kapalı eklenirler; Panel → Diller'den açılır. Aynı kodla daha önce eklenmiş dil ve çevirileri korunur.
INSERT OR IGNORE INTO `languages` (`code`, `name`, `dir`, `enabled`, `position`)
SELECT v.code, v.name, v.dir, 0, (SELECT COALESCE(MAX(`position`), 0) FROM `languages`) + v.i
FROM (
	SELECT 'ar' AS code, 'العربية' AS name, 'rtl' AS dir, 1 AS i
	UNION ALL SELECT 'es', 'Español', 'ltr', 2
	UNION ALL SELECT 'ja', '日本語', 'ltr', 3
	UNION ALL SELECT 'ko', '한국어', 'ltr', 4
	UNION ALL SELECT 'th', 'ไทย', 'ltr', 5
	UNION ALL SELECT 'zh-Hans', '简体中文', 'ltr', 6
) AS v;--> statement-breakpoint
-- Adı ve adresi değiştirilmemiş başlangıç kategorilerinin yeni dillerdeki adları. Adres verilmez: İngilizce adrese düşer.
-- Panelden girilmiş çeviri varsa o kalır.
UPDATE `categories` SET `i18n` = json_patch('{"ar": {"title": "ما شاهدته", "intro": "أفلام ومسلسلات، الأحدث أولًا.", "creatorLabel": "المخرج"}, "es": {"title": "Visto", "intro": "Películas y series, de lo más reciente a lo más antiguo.", "creatorLabel": "Director"}, "ja": {"title": "観たもの", "intro": "映画とドラマ。新しい順。", "creatorLabel": "監督"}, "ko": {"title": "본 것", "intro": "영화와 드라마, 최신순.", "creatorLabel": "감독"}, "th": {"title": "ที่ดูแล้ว", "intro": "ภาพยนตร์และซีรีส์ เรียงจากใหม่ไปเก่า", "creatorLabel": "ผู้กำกับ"}, "zh-Hans": {"title": "看过的", "intro": "电影和剧集，最新的在前。", "creatorLabel": "导演"}}', `i18n`) WHERE `slug` = 'izlediklerim' AND `title` = 'İzlediklerim';--> statement-breakpoint
UPDATE `categories` SET `i18n` = json_patch('{"ar": {"title": "ما قرأته", "intro": "كتب قرأتها، مع ملاحظات قصيرة.", "creatorLabel": "المؤلف"}, "es": {"title": "Leído", "intro": "Libros que he leído, con notas breves.", "creatorLabel": "Autor"}, "ja": {"title": "読んだもの", "intro": "読んだ本と短いメモ。", "creatorLabel": "著者"}, "ko": {"title": "읽은 것", "intro": "읽은 책과 짧은 메모.", "creatorLabel": "저자"}, "th": {"title": "ที่อ่านแล้ว", "intro": "หนังสือที่อ่านแล้ว พร้อมบันทึกสั้น ๆ", "creatorLabel": "ผู้เขียน"}, "zh-Hans": {"title": "读过的", "intro": "读过的书，附简短笔记。", "creatorLabel": "作者"}}', `i18n`) WHERE `slug` = 'okuduklarim' AND `title` = 'Okuduklarım';--> statement-breakpoint
UPDATE `categories` SET `i18n` = json_patch('{"ar": {"title": "ما استمعت إليه", "intro": "ألبومات وأغانٍ وتسجيلات.", "creatorLabel": "الفنان"}, "es": {"title": "Escuchado", "intro": "Álbumes, canciones y grabaciones.", "creatorLabel": "Artista"}, "ja": {"title": "聴いたもの", "intro": "アルバム、曲、録音。", "creatorLabel": "アーティスト"}, "ko": {"title": "들은 것", "intro": "앨범과 노래, 녹음.", "creatorLabel": "아티스트"}, "th": {"title": "ที่ฟังแล้ว", "intro": "อัลบั้ม เพลง และบันทึกเสียง", "creatorLabel": "ศิลปิน"}, "zh-Hans": {"title": "听过的", "intro": "专辑、歌曲和录音。", "creatorLabel": "艺术家"}}', `i18n`) WHERE `slug` = 'dinlediklerim' AND `title` = 'Dinlediklerim';
