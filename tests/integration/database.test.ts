import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { closeDb, db } from "@/server/db";
import { env, resetEnvForTests } from "@/server/env";

/** Stands in for the pooler that managed databases put in front. It knows a few settings, and refuses whoever arrives with another. */
let pooler: Server;
const refused: string[] = [], direct = process.env.DATABASE_URL!;
const use = async (url: string) => { await closeDb(); process.env.DATABASE_URL = url; resetEnvForTests(); };

beforeAll(async () => {
  const to = new URL(env().DATABASE_URL);
  pooler = createServer((client) => {
    client.on("error", () => {});
    client.once("data", (hello) => {
      const words = hello.subarray(8).toString().split("\0"), odd = words.find((w, i) => i % 2 === 0 && w && !["user", "database", "client_encoding", "application_name"].includes(w));
      if (odd) {
        refused.push(odd);
        const why = Buffer.from(`SFATAL\0C08P01\0Munsupported startup parameter: ${odd}\0\0`), size = Buffer.alloc(4);
        size.writeInt32BE(why.length + 4);
        return client.end(Buffer.concat([Buffer.from("E"), size, why]));
      }
      const server = connect(Number(to.port || 5432), to.hostname, () => { server.write(hello); client.pipe(server).pipe(client); });
      server.on("error", () => client.destroy());
      client.on("close", () => server.destroy());
    });
  });
  await new Promise<void>((done) => pooler.listen(0, "127.0.0.1", done));
  await use(Object.assign(new URL(direct), { hostname: "127.0.0.1", port: String((pooler.address() as AddressInfo).port) }).toString());
});
afterAll(async () => {
  await use(direct);
  await closeDb();
  pooler.close();
});

it("works behind a pooler, and still gives up on a query that is stuck", async () => {
  const { rows } = await db.execute(sql`select current_setting('statement_timeout') as query, current_setting('idle_in_transaction_session_timeout') as idle`);
  expect(rows).toEqual([{ query: "30s", idle: "1min" }]);
  expect(await db.transaction(async (tx) => (await tx.execute(sql`select 1 as one`)).rows)).toEqual([{ one: 1 }]);
  expect(refused).toEqual([]);
});
