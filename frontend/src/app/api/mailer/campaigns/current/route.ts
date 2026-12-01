import { forward } from "@/lib/server/backend";

export async function GET(request: Request) {
  return forward(request, "/api/mailer/campaigns/current");
}
