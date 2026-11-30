import { forward } from "@/lib/server/backend";

// Download job links as an Excel sheet (one run with ?run_id=, or everything matching the filters).

export async function GET(request: Request) {
  return forward(request, "/api/links.xlsx");
}
