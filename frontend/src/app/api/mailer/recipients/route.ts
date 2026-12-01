import { forward } from "@/lib/server/backend";

// Bulk mailer recipients: list (filters via query string) and add typed / pasted ones.

export async function GET(request: Request) {
  return forward(request, "/api/mailer/recipients");
}

export async function POST(request: Request) {
  return forward(request, "/api/mailer/recipients");
}
