import { openPrice } from "@/server/guest-link";

export async function GET(req: Request, { params }: RouteContext<"/q/[id]/[key]">) {
  const { id, key } = await params;
  return openPrice(req, id, key);
}
