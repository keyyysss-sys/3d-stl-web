import type { ReactNode } from "react";

/** A road sign on two posts, standing at the end of the road. For the pages nobody meant to visit. */
export function PostSign({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div className="overflow-hidden border-b-[10px] border-ink bg-road pt-14 md:pt-24">
        <div className="wrap">
          <div className="relative w-fit pb-14 md:pb-24">
            <span aria-hidden className="absolute top-8 bottom-0 left-[12%] w-3.5 bg-bed md:w-5" /><span aria-hidden className="absolute top-8 right-[12%] bottom-0 w-3.5 bg-bed md:w-5" />
            <h1 className="sign relative max-w-[14ch] px-8 pt-9 pb-7 text-4xl md:px-14 md:pt-14 md:pb-11">{title}</h1>
          </div>
        </div>
      </div>
      <div className="wrap py-10 md:py-14">{children}</div>
    </>
  );
}
