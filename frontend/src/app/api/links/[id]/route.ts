import { forward, isId, notFound } from "@/lib/server/backend";

// Remove one saved job link.
type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isId(id)) return notFound();
  return forward(request, `/api/links/${id}`);
}
