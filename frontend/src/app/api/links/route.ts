import { forward } from "@/lib/server/backend";

// Job links: list the saved jobs with their apply links (GET), or start a search (POST).

export async function GET(request: Request) {
  return forward(request, "/api/links");
}

export async function POST(request: Request) {
  return forward(request, "/api/links");
}
