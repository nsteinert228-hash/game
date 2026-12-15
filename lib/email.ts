/**
 * Email transport. EMAIL_TRANSPORT:
 *   smtp    — send via SMTP_URL (default when SMTP_URL is set)
 *   console — log the message (local development)
 *   memory  — keep in an in-process outbox (tests, e2e in dev)
 */
import nodemailer from "nodemailer";
import { log } from "@/lib/log";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

const g = globalThis as unknown as { __outbox?: (EmailMessage & { sentAt: string })[] };
export const outbox = (g.__outbox ??= []);

function transportKind(): "smtp" | "console" | "memory" {
  const t = process.env.EMAIL_TRANSPORT;
  if (t === "smtp" || t === "console" || t === "memory") return t;
  return process.env.SMTP_URL ? "smtp" : "console";
}

let transporter: nodemailer.Transporter | null = null;

export async function sendEmail(msg: EmailMessage): Promise<void> {
  const kind = transportKind();
  if (kind === "memory" || kind === "console") {
    outbox.push({ ...msg, sentAt: new Date().toISOString() });
    if (outbox.length > 200) outbox.shift();
    if (kind === "console") log("info", "email", { to: msg.to, subject: msg.subject, text: msg.text });
    return;
  }
  transporter ??= nodemailer.createTransport(process.env.SMTP_URL!);
  await transporter.sendMail({
    from: process.env.EMAIL_FROM ?? "Ball Up Top <noreply@example.com>",
    to: msg.to,
    subject: msg.subject,
    text: msg.text,
    html: msg.html,
  });
}

export function appUrl(path = "/"): string {
  return new URL(path, process.env.APP_URL ?? process.env.AUTH_URL ?? "http://localhost:3000").toString();
}
