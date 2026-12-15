-- Varsayılan dil artık ayardır (siteLocale). İçeriği ya da ayarı olan site var olan bir kurulumdur: Türkçe kalır.
-- Boş veritabanına bir şey yazılmaz; yeni kurulum İngilizce açılır (bkz. src/db/site-locale.ts → ensureSiteLocale).
INSERT INTO `settings` (`key`, `value`)
SELECT 'siteLocale', 'tr'
WHERE NOT EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'siteLocale')
	AND (
		EXISTS (SELECT 1 FROM `settings`)
		OR EXISTS (SELECT 1 FROM `posts`)
		OR EXISTS (SELECT 1 FROM `media_items`)
		OR EXISTS (SELECT 1 FROM `pages`)
		OR EXISTS (SELECT 1 FROM `links`)
		OR EXISTS (SELECT 1 FROM `passkeys`)
		OR EXISTS (SELECT 1 FROM `sessions`)
		OR EXISTS (SELECT 1 FROM `audit_log`)
	);
