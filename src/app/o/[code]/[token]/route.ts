import { openLink } from "@/server/guest-link";

export async function GET(req: Request, { params }: RouteContext<"/o/[code]/[token]">) {
  const { code, token } = await params;
  return openLink(req, "orders", code, token);
}
