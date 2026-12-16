import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function istParts(date: Date): { date: string; time: string } {
  const utcMs = date.getTime();
  const istMs = utcMs + 330 * 60 * 1000;
  const istDate = new Date(istMs);

  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istDate.getUTCDate()).padStart(2, '0');
  const hh = String(istDate.getUTCHours()).padStart(2, '0');
  const mm = String(istDate.getUTCMinutes()).padStart(2, '0');

  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

export function formatLogLine(date: Date, actor: string, message: string): string {
  const clean = (s: string) => s.replace(/[\r\n]+/g, ' ');
  const cleanActor = clean(actor).trim();
  if (!cleanActor) throw new Error("actor must not be empty");
  const cleanMessage = clean(message).trim();

  const utc = date.toISOString().slice(11, 16);
  const { time: istT } = istParts(date);
  
  return `${istT} IST (${utc} UTC)  ${cleanActor}  ${cleanMessage}`;
}

export function logFilePath(runsDir: string, date: Date): string {
  const { date: istD } = istParts(date);
  return join(runsDir, istD, "night-shift.log");
}

export function appendLogLine(runsDir: string, actor: string, message: string, now: () => Date = () => new Date()): string {
  const date = now();
  const line = formatLogLine(date, actor, message);
  const path = logFilePath(runsDir, date);
  
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, line + "\n", 'utf8');
  return line;
}
