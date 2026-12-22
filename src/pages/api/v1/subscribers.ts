// Aboneler (bkz. docs/api.md): POST ekler, GET birinin durumunu ya da toplamları verir, DELETE çıkarır.
// Yalnızca "aboneleri yönetebilir" izni olan anahtarlarla.
import { addSubscriber, readSubscriber, removeSubscriber, subscriberEndpoint } from '../../../lib/server/api-subscribers';

export const POST = subscriberEndpoint(addSubscriber);
export const GET = subscriberEndpoint(readSubscriber);
export const DELETE = subscriberEndpoint(removeSubscriber);
