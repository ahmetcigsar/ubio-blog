// Geri dönen e-posta ve şikâyet bildirimi (bkz. docs/api.md): POST { email, type } o adrese gönderimi durdurur.
import { reportBounce, subscriberEndpoint } from '../../../lib/server/api-subscribers';

export const POST = subscriberEndpoint(reportBounce);
