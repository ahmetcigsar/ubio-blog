// Etkileşimli sayfaların ana düğmesi: başlığın karşısındaki ortak yere (#sayfa-islemleri, bkz. layouts/Admin.astro)
// çizilir. Böylece düğme sayfa Astro ile de React ile de yazılsa hep aynı yerdedir.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function PageActions({ children }: { children: ReactNode }) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useEffect(() => setPlace(document.getElementById('sayfa-islemleri')), []);
  return place && createPortal(children, place);
}
