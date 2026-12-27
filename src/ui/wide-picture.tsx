import { getImageProps, type ImageProps } from "next/image";

const NOTHING = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
/** A picture on the first screen of windows at least `from` wide, which narrower ones hide. It loads at once where it shows. The others would download it all the same, so they are given one empty dot. */
export function WidePicture({ from, ...picture }: Omit<ImageProps, "loading" | "fetchPriority" | "priority" | "preload"> & { from: string }) {
  const { props } = getImageProps({ ...picture, loading: "eager", fetchPriority: "high" });
  return <picture><source media={`(width < ${from})`} srcSet={NOTHING} /><img {...props} alt={picture.alt} /></picture>;
}
