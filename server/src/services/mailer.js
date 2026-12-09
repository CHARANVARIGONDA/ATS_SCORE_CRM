import nodemailer from "nodemailer";

function createTransporter() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host) {
    throw new Error("Email service not configured (SMTP_HOST is missing).");
  }

  const transportConfig = {
    host,
    port,
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    tls:
      process.env.SMTP_ALLOW_INSECURE_TLS === "true"
        ? { rejectUnauthorized: false }
        : undefined,
  };

  if (user && pass) {
    transportConfig.auth = { user, pass };
  }

  return nodemailer.createTransport(transportConfig);
}

export async function sendMail({ to, subject, text, html, attachments }) {
  const transporter = createTransporter();
  const from =
    process.env.EMAIL_FROM ||
    process.env.SMTP_FROM ||
    process.env.SMTP_USER ||
    "Yulabs ATS CRM <noreply@yulabs-crm.local>";

  const info = await transporter.sendMail({
    from,
    to,
    subject,
    text,
    html,
    attachments,
  });

  return {
    messageId: info.messageId,
    host: process.env.SMTP_HOST,
  };
}
