// Sayfa ekleme: POST /api/v1/pages (bkz. lib/server/api-v1 ve docs/api.md).
import { addPage, endpoint } from '../../../lib/server/api-v1';

export const POST = endpoint('pages', addPage);
