import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db } from "../src/server/db";

await migrate(db, { migrationsFolder: "db/migrations" });
console.log("Migrations applied.");
await closeDb();
