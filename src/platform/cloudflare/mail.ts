import { connect } from 'node:tls';
import type { SMTPTransportGetSocket } from 'nodemailer/lib/smtp-transport';

/** Baştan şifreli SMTP bağlantısı (465). nodemailer adı önce IP'ye çevirip ona bağlanır; Workers ise sertifikayı bağlanılan
 *  adla denetler ve IP'ye şifreli bağlanmaz. Bağlantı bu yüzden adla kurulup ona verilir. STARTTLS (587) etkilenmez. */
export const smtpSocket = (c: { host: string; port: number; secure: boolean }): SMTPTransportGetSocket | undefined =>
  c.secure
    ? (_options, done) => {
        const socket = connect({ host: c.host, port: c.port, servername: c.host }, () => {
          socket.off('error', done);
          done(null, { connection: socket, secured: true });
        });
        socket.once('error', done);
      }
    : undefined;
