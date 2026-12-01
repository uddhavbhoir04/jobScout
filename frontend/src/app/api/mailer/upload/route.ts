import { forward } from "@/lib/server/backend";

// Bulk mailer: import a recruiter list (PDF / Excel / CSV, base64 in JSON).

export async function POST(request: Request) {
  return forward(request, "/api/mailer/upload");
}
