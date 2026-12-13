// Panelin tek bildirim alanı: bütün adacıkların toast() çağrıları burada görünür (sonner'ın durumu sayfada
// ortaktır; bu bileşen geç yüklense bile önceden atılan bildirimleri gösterir).
import { Toaster } from '@/components/admin/ui/sonner';

export default function AdminToaster() {
  return <Toaster position="bottom-center" />;
}
