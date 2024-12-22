import { Database } from "./db.ts";
import { assert } from "@std/assert";

Deno.test(
  "Database init should create an instance of db and return it",
  async () => {
    const database = new Database("username");
    const dbInstance = await database.init();
    assert(dbInstance !== null);
  }
);
