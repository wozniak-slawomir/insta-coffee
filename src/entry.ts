import "@std/dotenv/load";
import { TYPES } from "./symbols.ts";
import { myContainer } from "../inversify.config.ts";
import { validateEnv, logger } from "./utils.ts";
import schedule from "node-schedule";
import { Runtime } from "./Runtime.ts";

validateEnv(Deno.env);

try {
  logger.log("Setting up cron");
  const rule = new schedule.RecurrenceRule();
  rule.hour = 8;

  const runtime = myContainer.get<Runtime>(TYPES.Runtime);

  schedule.scheduleJob(rule, runtime.run);

  runtime.run();
} catch (err) {
  console.error(err);
}
