import { storage } from "./storage";
import type { Message, MessageRecipient } from "@shared/schema";

interface SendGridConfig {
  apiKey: string;
  fromEmail: string;
  fromName: string;
}

async function getSendGridCredentials(): Promise<SendGridConfig | null> {
  try {
    const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
    const xReplitToken = process.env.REPL_IDENTITY
      ? 'repl ' + process.env.REPL_IDENTITY
      : process.env.WEB_REPL_RENEWAL
      ? 'depl ' + process.env.WEB_REPL_RENEWAL
      : null;

    if (hostname && xReplitToken) {
      const res = await fetch(
        'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=sendgrid',
        {
          headers: {
            'Accept': 'application/json',
            'X_REPLIT_TOKEN': xReplitToken
          }
        }
      );
      const data = await res.json();
      const connectionSettings = data.items?.[0];
      if (connectionSettings?.settings?.api_key && connectionSettings?.settings?.from_email) {
        return {
          apiKey: connectionSettings.settings.api_key,
          fromEmail: connectionSettings.settings.from_email,
          fromName: process.env.SENDGRID_FROM_NAME || "Kappa Sigma Portal",
        };
      }
    }
  } catch (err) {
    console.log('[Messaging] Replit connector not available, falling back to env vars');
  }

  if (process.env.SENDGRID_API_KEY) {
    return {
      apiKey: process.env.SENDGRID_API_KEY,
      fromEmail: process.env.SENDGRID_FROM_EMAIL || "noreply@kappasigmalouisiana.com",
      fromName: process.env.SENDGRID_FROM_NAME || "Kappa Sigma Portal",
    };
  }
  return null;
}

export class MessagingService {
  private sendgrid: SendGridConfig | null = null;

  async refreshSendGrid(): Promise<void> {
    const sg = await getSendGridCredentials();
    if (sg) {
      this.sendgrid = sg;
    }
  }

  isConfigured(): { email: boolean } {
    return { email: true };
  }

  getConfigStatus() {
    return {
      email: {
        configured: true,
        provider: "SendGrid",
      },
    };
  }

  async sendEmail(to: string, subject: string, body: string): Promise<{ success: boolean; error?: string }> {
    await this.refreshSendGrid();
    if (!this.sendgrid) {
      return { success: false, error: "Email not configured. Please add SendGrid credentials." };
    }

    try {
      const { apiKey, fromEmail, fromName } = this.sendgrid;

      const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: to }] }],
          from: { email: fromEmail, name: fromName },
          subject,
          content: [{ type: "text/plain", value: body }],
        }),
      });

      if (response.ok || response.status === 202) {
        return { success: true };
      } else {
        const errorText = await response.text();
        return { success: false, error: errorText || "Failed to send email" };
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  }

  async processMessage(messageId: number): Promise<{ sent: number; failed: number; errors: string[] }> {
    const message = await storage.getMessage(messageId);
    if (!message) {
      throw new Error("Message not found");
    }

    const recipients = await storage.getMessageRecipients(messageId);
    const results = { sent: 0, failed: 0, errors: [] as string[] };

    await storage.updateMessage(messageId, { status: "sending" } as any);

    for (const recipient of recipients) {
      let emailResult: { success: boolean; error?: string } = { success: false };
      let emailStatus = "skipped";

      if ((message.channel === "email" || message.channel === "both") && recipient.recipientEmail) {
        const subject = message.subject || "Message from District Portal";
        emailResult = await this.sendEmail(recipient.recipientEmail, subject, message.body);
        emailStatus = emailResult.success ? "sent" : "failed";
      }

      await storage.updateMessageRecipient(recipient.id, {
        smsStatus: "skipped",
        emailStatus,
        errorMessage: emailResult.error || undefined,
      } as any);

      if (emailStatus === "sent") {
        results.sent++;
      } else if (emailStatus === "failed") {
        results.failed++;
        if (emailResult.error) {
          results.errors.push(`${recipient.recipientName}: ${emailResult.error}`);
        }
      }
    }

    const finalStatus = results.failed === 0 ? "sent" : results.sent === 0 ? "failed" : "sent";
    await storage.updateMessage(messageId, {
      status: finalStatus,
      sentAt: new Date(),
    } as any);

    return results;
  }
}

export const messagingService = new MessagingService();
