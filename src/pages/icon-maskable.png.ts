import { iconPng, pngResponse } from '../lib/server/icons';
export const GET = () => pngResponse(iconPng(512, true));
