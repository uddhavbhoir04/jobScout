import { forward, notFound } from "@/lib/server/backend";

type Ctx = { params: Promise<{ email: string }> };

export async function DELETE(request: Request, { params }: Ctx) {
  const email = decodeURIComponent((await params).email);
  if (!email || email.length > 320 || /[\s/?#]/.test(email)) return notFound();
  return forward(request, `/api/mailer/suppressions/${encodeURIComponent(email)}`);
}
