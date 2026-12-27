import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";

/** `lost` means no answer came back, so nobody can say whether the server got it. */
export type Lost = { error: string; lost: true };

/** Every line says what to do, and none of them says that nothing has changed, because that we do not know. */
function why(e: unknown): string {
  // The server no longer knows the buttons of a page from before a release. Trying again never works.
  if (unstable_isUnrecognizedActionError(e)) return "The site has been updated since you opened this page, so it cannot send anything. Copy anything long you have typed, then reload the page.";
  if (e instanceof Error && "digest" in e) return "Something went wrong on our side. Nothing on this page is lost. Please try again.";
  return "We lost the connection to the site. Nothing on this page is lost. Check your connection and try again.";
}

/** Calls the server. If no answer comes back it says so in words, because an error thrown from here takes the whole page down. */
export async function reach<T>(ask: () => Promise<T>): Promise<T | Lost> {
  try {
    return await ask();
  } catch (e) {
    unstable_rethrow(e);
    return { error: why(e), lost: true };
  }
}
