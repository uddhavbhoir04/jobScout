import { forward } from "@/lib/server/backend";

// Bulk mailer do-not-contact list.

export async function GET(request: Request) {
  return forward(request, "/api/mailer/suppressions");
}

export async function POST(request: Request) {
  return forward(request, "/api/mailer/suppressions");
}
