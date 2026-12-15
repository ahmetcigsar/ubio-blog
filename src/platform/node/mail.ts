import type { SMTPTransportGetSocket } from 'nodemailer/lib/smtp-transport';

/** SMTP bağlantısını nodemailer kendisi kurar. */
export const smtpSocket = (_c: { host: string; port: number; secure: boolean }): SMTPTransportGetSocket | undefined => undefined;
