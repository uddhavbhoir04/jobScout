import { forward, isId, notFound } from "@/lib/server/backend";

// Send the template to one recipient now.
type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isId(id)) return notFound();
  return forward(request, `/api/mailer/send-one/${id}`);
}
