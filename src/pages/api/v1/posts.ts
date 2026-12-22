// Yazı ekleme: POST /api/v1/posts (bkz. lib/server/api-v1 ve docs/features.md).
import { addPost, endpoint } from '../../../lib/server/api-v1';

export const POST = endpoint('posts', addPost);
