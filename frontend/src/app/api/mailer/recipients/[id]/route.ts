import { forward, isId, notFound } from "@/lib/server/backend";

// Edit or delete one bulk mailer recipient.
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isId(id)) return notFound();
  return forward(request, `/api/mailer/recipients/${id}`);
}

export async function DELETE(request: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isId(id)) return notFound();
  return forward(request, `/api/mailer/recipients/${id}`);
}
