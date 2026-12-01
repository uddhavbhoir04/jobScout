import { forward } from "@/lib/server/backend";

// Bulk mailer: copy scraped contacts with an email into the list.

export async function POST(request: Request) {
  return forward(request, "/api/mailer/recipients/import-contacts");
}
