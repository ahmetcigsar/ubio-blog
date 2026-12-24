/** Yazı alanının dışarıya açılan yüzü: araç çubuğu, bul/değiştir ve denetimler alanı bununla okur ve yazar. Konumlar
 *  metnin başından sayılan karakterlerdir (satır sonu bir karakter). */
export interface MarkedRange { from: number; to: number; className: string; title?: string }

export interface EditorHandle {
  readonly value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  /** Yazılan öğe: odak olayları ve ölçü için. */
  readonly dom: HTMLElement;
  focus(): void;
  setSelectionRange(start: number, end?: number): void;
  /** Metnin [start, end) aralığını değiştirir; geri alma geçmişinde tek adımdır. `select` yazılan metnin içindeki seçimdir.
   *  `history: false` geçmişe girmez (yükleme yer tutucusu gibi geçici metinler), `still` sayfayı kaydırmaz. */
  replace(start: number, end: number, text: string, opts?: { select?: [number, number]; history?: boolean; still?: boolean }): void;
  /** Konumu görünür yere kaydırır; `center` ile ekranın ortasına. */
  reveal(pos: number, center?: boolean): void;
  /** Konumun ekrandaki yeri (görünür pencereye göre). */
  coords(pos: number): { top: number; bottom: number; left: number } | null;
  /** Ekrandaki noktaya en yakın konum. */
  posAt(x: number, y: number): number | null;
  /** Konumun bulunduğu satırın (ya da bloğun) ekrandaki üst ve alt kenarı. */
  rowAt(pos: number): { top: number; bottom: number };
  /** Ekrandaki yükseklikteki satırın başı. */
  posAtRow(y: number): number;
  /** Bir işaret katmanını yeniler (arama sonuçları, yazım denetimi); boş liste katmanı siler. */
  mark(layer: string, ranges: MarkedRange[]): void;
  undo(): void;
  redo(): void;
}
