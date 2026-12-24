"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** The heading of one step. When saving moves someone on, it takes them to the top and tells a screen reader where they are. */
export function StepHeading({ step, children }: { step: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null), last = useRef(step);
  useEffect(() => {
    if (last.current === step) return;
    last.current = step;
    ref.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step]);
  return <h1 ref={ref} tabIndex={-1} className="text-3xl outline-none">{children}</h1>;
}
