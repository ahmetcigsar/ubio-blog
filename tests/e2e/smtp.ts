import { createServer } from 'node:net';

export interface Mail { to: string; text: string }
/** Gelen e-postaları toplayan en küçük SMTP sunucusu. */
export const mailServer = (inbox: Mail[]) =>
  createServer((s) => {
    let data: string[] | null = null;
    let to = '';
    let rest = '';
    s.write('220 test\r\n');
    s.on('error', () => {});
    s.on('data', (chunk) => {
      const lines = (rest + chunk).split('\r\n');
      rest = lines.pop()!;
      for (const l of lines) {
        if (data) {
          if (l !== '.') data.push(l);
          else {
            inbox.push({ to, text: data.join('\n') });
            data = null;
            s.write('250 ok\r\n');
          }
        } else if (/^DATA/i.test(l)) {
          data = [];
          s.write('354 go\r\n');
        } else if (/^QUIT/i.test(l)) s.end('221 bye\r\n');
        else {
          if (/^RCPT TO:/i.test(l)) to = l.match(/<(.+)>/)![1]!;
          s.write('250 ok\r\n');
        }
      }
    });
  });
