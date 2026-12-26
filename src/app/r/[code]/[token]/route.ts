import { openLink } from "@/server/guest-link";

export async function GET(req: Request, { params }: RouteContext<"/r/[code]/[token]">) {
  const { code, token } = await params;
  return openLink(req, "designRequests", code, token);
}
