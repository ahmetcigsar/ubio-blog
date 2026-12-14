import { useEffect, useState } from 'react';

/** Sitenin alan adı (ornek.com), panelde adres önizlemeleri için. Sunucudaki ilk çizimde boştur; tarayıcıda dolar
 *  (panel sitenin kendi alan adında açıldığı için tarayıcının adresi yeterlidir). */
export function useSiteHost() {
  const [host, setHost] = useState('');
  useEffect(() => setHost(location.host), []);
  return host;
}
