import { env } from "./env";

/**
 * The same command, unable to take more memory than we allow. A file from a stranger can be made to need any amount, and a machine
 * that runs out stops whatever it likes, the database included. The shell sets the limit and then becomes the program.
 */
export const capped = (bin: string, args: string[]): [string, string[]] => ["/bin/sh", ["-c", 'ulimit -d "$0"; exec "$@"', String(env().FILE_MEMORY_MB * 1024), bin, ...args]];
