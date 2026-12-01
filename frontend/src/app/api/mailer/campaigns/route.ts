import { forward } from "@/lib/server/backend";

// Start a bulk campaign.

export async function POST(request: Request) {
  return forward(request, "/api/mailer/campaigns");
}
