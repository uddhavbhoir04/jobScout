import { forward } from "@/lib/server/backend";

export async function POST(request: Request) {
  return forward(request, "/api/mailer/template/preview");
}
