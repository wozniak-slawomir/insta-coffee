import "@std/dotenv/load";
import { TYPES } from "./symbols.ts";
import { myContainer } from "./inversify.config.ts";
import { logger, validateEnv } from "./utils.ts";
// @ts-types="npm:@types/node-schedule"
import schedule from "node-schedule";
import { Runtime } from "./Runtime.ts";

validateEnv(Deno.env);

try {
  logger.log("Setting up cron");
  const rule = new schedule.RecurrenceRule();
  rule.hour = 8;
  rule.minute = 0;

  const runtime = myContainer.get<Runtime>(TYPES.Runtime);

  schedule.scheduleJob(rule, runtime.run);

  if (Deno.env.get("RUN_IMMEDIATELY") === "true") {
    runtime.run();
  }
} catch (err) {
  console.error(err);
}
