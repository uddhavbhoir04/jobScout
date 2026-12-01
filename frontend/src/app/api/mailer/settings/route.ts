import { forward } from "@/lib/server/backend";

// Bulk mailer pacing, dry run and phone number.

export async function GET(request: Request) {
  return forward(request, "/api/mailer/settings");
}

export async function PUT(request: Request) {
  return forward(request, "/api/mailer/settings");
}
