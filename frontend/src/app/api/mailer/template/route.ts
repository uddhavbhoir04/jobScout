import { forward } from "@/lib/server/backend";

// Bulk mailer email template.

export async function GET(request: Request) {
  return forward(request, "/api/mailer/template");
}

export async function PUT(request: Request) {
  return forward(request, "/api/mailer/template");
}
