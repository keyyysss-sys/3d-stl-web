declare module "occt-import-js" {
  type Result = {
    success: boolean;
    meshes: { name: string; attributes: { position: { array: number[] } }; index: { array: number[] } }[];
  };
  export default function init(options?: { locateFile?: (path: string) => string }): Promise<{
    ReadStepFile(data: Uint8Array, params: Record<string, unknown> | null): Result;
  }>;
}
