import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db } from "../src/server/db";
import { closeTheWebAddress } from "../src/server/db/closed";

await migrate(db, { migrationsFolder: "db/migrations" });
console.log("Migrations applied.");
if (await closeTheWebAddress()) console.log("Nobody can reach the tables through Supabase's web address.");
await closeDb();
