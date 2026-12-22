// İndirmeler panelinin gösterdiği her şey: dosyalar ve koleksiyonlar (bkz. downloads → downloadState), nerede
// bağlantılandıkları ve dosyaların durduğu diskteki boş yer.
import { diskSpace } from '@platform/files';
import { downloadState } from './downloads';
import { downloadUsage } from './download-usage';

export async function panelState() {
  const state = downloadState();
  const usage = downloadUsage();
  return {
    ...state,
    disk: await diskSpace(),
    downloads: state.downloads.map((f) => ({ ...f, usage: usage.get(`f${f.id}`) ?? [] })),
    collections: state.collections.map((c) => ({ ...c, usage: usage.get(`c${c.id}`) ?? [] })),
  };
}
export type DownloadState = Awaited<ReturnType<typeof panelState>>;
export type DownloadView = DownloadState['downloads'][number];
export type CollectionView = DownloadState['collections'][number];
