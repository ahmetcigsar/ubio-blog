-- SEO modülü 4: kategori sayfalarına özel arama başlığı, açıklama ve noindex.
ALTER TABLE `categories` ADD `seo` text DEFAULT '{}' NOT NULL;