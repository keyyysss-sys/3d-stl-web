import { after } from "next/server";
import { markSeen } from "@/server/account";
import { getViewer } from "@/server/auth/viewer";

/** Put on a page that notices link to. Opening it clears those notices from the count in the header. */
export async function Seen({ path }: { path: string }) {
  const { userId } = await getViewer();
  if (userId) after(() => markSeen(userId, path).catch(() => {}));
  return null;
}
