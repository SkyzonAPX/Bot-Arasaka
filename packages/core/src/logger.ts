import pino, { type DestinationStream, type Logger } from 'pino';

const REDACT = [
  'token',
  'secret',
  'authorization',
  'cookie',
  'password',
  '*.token',
  '*.secret',
  '*.clientSecret',
  '*.authorization',
  '*.cookie',
  '*.password',
  'clientSecret',
  'req.headers.authorization',
  'req.headers.cookie',
];

export type AppLogger = Logger;

export function createLogger(level: string, destination?: DestinationStream): AppLogger {
  return pino({ level, redact: { paths: REDACT, censor: '[Redacted]' } }, destination);
}
