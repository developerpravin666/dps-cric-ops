export type NotificationChannel = "whatsapp" | "fcm";

export interface NotificationLog {
  id: string;
  tenant_id: string;
  channel: NotificationChannel;
  template_name?: string | null;
  recipient_masked: string;
  provider_message_id?: string | null;
  status: "queued" | "sent" | "delivered" | "read" | "failed" | "dry_run";
  created_at: string;
}
