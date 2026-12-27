import { getViewer } from "@/server/auth/viewer";
import { Refused } from "@/server/errors";
import { endpoint } from "@/server/http";
import { limit } from "@/server/limits";
import { everythingAbout } from "@/server/my-data";

/** The button "Download my information" in the settings. Asked for with POST, so no other site can make a browser fetch it. */
export const POST = async (req: Request) => {
  const r = await endpoint(req, async () => {
    const { user } = await getViewer();
    if (!user) throw new Refused("Sign in first.", 401);
    await limit(`data:${user.id}`, 10, 86_400, "You have downloaded this ten times today. Try again tomorrow.");
    return everythingAbout(user.id);
  });
  if (r.ok) r.headers.set("content-disposition", `attachment; filename="my-information.json"`);
  return r;
};
