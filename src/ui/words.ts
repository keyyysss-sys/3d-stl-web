/** Phrases used on more than one page, so the same thing is always called the same name. */
export const AVAILABLE = { now: "Free now", two_weeks: "Free within two weeks", booked: "Booked out for now" } as const;
export const URGENCY = { flexible: "No rush", month: "Within a month", week: "Within a week", urgent: "As soon as possible" } as const;
export const KIND = { design: "Design something new", modify: "Change an existing design", repair: "Remake a broken part", reverse_engineer: "Copy a part I still have" } as const;
export const STRENGTH = { display: "For show", everyday: "Everyday", strong: "Strong" } as const;
export const DETAIL = { fast: "Quick", standard: "Standard", fine: "Fine" } as const;
export const WEEK = [[1, "Monday"], [2, "Tuesday"], [3, "Wednesday"], [4, "Thursday"], [5, "Friday"], [6, "Saturday"], [0, "Sunday"]] as const;
/** Material names inside a comma-separated list, where a comma in the name would read as two materials. */
export const plain = (material: string) => material.replace(", flexible", "");
/** A title used in the middle of a sentence. Only the first letter changes, so M8 stays M8. */
export const inline = (title: string) => title.charAt(0).toLowerCase() + title.slice(1);
/** Staff send a profile back under this title, and the set-up page looks for it. */
export const SENT_BACK = "Your profile needs a change";
export const SETUP_PAGE = { maker: "/sell/start", designer: "/offer-design/start" } as const;
/** The same for a suspension, whose reason shows on their own first page. */
export const SUSPENDED = { maker: "Your workshop is suspended", designer: "Your profile is suspended" } as const;
export const WORK_PAGE = { maker: "/maker", designer: "/designer" } as const;
export const notApproved = (printer: string) => `${printer} was not approved`;
