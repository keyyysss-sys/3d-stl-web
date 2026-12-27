"use client";

import NextLink from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * A link that gets its page ready when somebody goes for it: a mouse over it, a finger on it, or the keyboard.
 * Next does that for every link that comes into view. Here one visit to a page then asked the server for about 40 more that nobody opened.
 */
export default function Link({ onPointerEnter, onFocus, ...rest }: ComponentProps<typeof NextLink>) {
  const [meant, setMeant] = useState(false);
  return <NextLink {...rest} prefetch={meant ? null : false} onPointerEnter={(e) => { setMeant(true); onPointerEnter?.(e); }} onFocus={(e) => { setMeant(true); onFocus?.(e); }} />;
}
