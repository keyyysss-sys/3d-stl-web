import { BRAND } from "../../config";
import { mixesAlphabets, passesFor } from "../../lib/typed";

/** What is wrong with a name, if anything. Customers, makers and designers go by names, so nobody may look like us or like somebody else. */
export const wrongName = (name: string): string | null =>
  passesFor(name, BRAND.name) ? `Choose a name without “${BRAND.name}” in it, so nobody takes you for us.` : mixesAlphabets(name) ? "Write each word of the name in one alphabet." : null;
