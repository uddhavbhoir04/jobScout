import { forward, isId, notFound } from "@/lib/server/backend";

// Pause, resume or stop a bulk campaign.
type Ctx = { params: Promise<{ id: string; action: string }> };
const ACTIONS = new Set(["pause", "resume", "stop"]);

export async function POST(request: Request, { params }: Ctx) {
  const { id, action } = await params;
  if (!isId(id) || !ACTIONS.has(action)) return notFound();
  return forward(request, `/api/mailer/campaigns/${id}/${action}`);
}
