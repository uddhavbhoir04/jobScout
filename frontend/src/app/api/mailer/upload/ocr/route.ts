import { forward } from "@/lib/server/backend";

// Bulk mailer: run OCR on the last scanned PDF.

export async function POST(request: Request) {
  return forward(request, "/api/mailer/upload/ocr");
}
