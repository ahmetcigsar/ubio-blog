declare namespace App {
  interface Locals {
    admin: boolean;
    locale: string;
    ip: string;
    /** Ziyaretçinin ülkesi (iki harf); yalnızca istek Cloudflare'den geldiyse bilinir. */
    country: string | null;
  }
}
