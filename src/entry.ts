import "@std/dotenv/load";
import { TYPES } from "./symbols.ts";
import { myContainer } from "./inversify.config.ts";
import { validateEnv } from "./utils.ts";
// @ts-types="npm:@types/node-schedule"
import { Runtime } from "./Runtime.ts";

validateEnv(Deno.env);

const runtime = myContainer.get<Runtime>(TYPES.Runtime);

await runtime.run();
