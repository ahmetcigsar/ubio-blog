// Kayıt ekleme: POST /api/v1/entries (bkz. lib/server/api-v1 ve docs/features.md).
import { addEntry, endpoint } from '../../../lib/server/api-v1';

export const POST = endpoint(addEntry);
