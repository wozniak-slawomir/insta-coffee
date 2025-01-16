import "@std/dotenv/load";
import { TYPES } from "./symbols.ts";
import { myContainer } from "./inversify.config.ts";
import { logger, validateEnv } from "./utils.ts";
// @ts-types="npm:@types/node-schedule"
import schedule from "node-schedule";
import { Runtime } from "./Runtime.ts";

validateEnv(Deno.env);

logger.log("Setting up cron");
const rule = new schedule.RecurrenceRule();
const dailyRun = 8;
rule.hour = dailyRun;
rule.minute = 0;

const runtime = myContainer.get<Runtime>(TYPES.Runtime);

schedule.scheduleJob(rule, async () => {
  await runtime.run();
});

// TODO: Fix docker's timezone change
logger.log(`Cron job scheduled. App will run every day at ${dailyRun - 1}:00`);

if (Deno.env.get("RUN_IMMEDIATELY") === "true") {
  runtime.run();
}
