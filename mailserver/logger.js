import fs from "fs";
import path from "path";

const ensureLogsDir = (logsPath) => {
  if (!fs.existsSync(logsPath)) {
    fs.mkdirSync(logsPath, { recursive: true });
  }
};

const log = (fn, ...args) => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  const date = `${year}-${month}-${day}`;

  const logsPath = "./logs";
  ensureLogsDir(logsPath);

  const logFilePath = path.join(logsPath, `${date}.log`);
  const logMessage = `${today.toISOString()} ${args.join(" ")}`;

  try {
    fs.appendFileSync(logFilePath, logMessage + "\n");
  } catch (error) {
    console.error("Error writing to log file:", error);
  }

  // Call the original console method
  console[fn](today.toISOString(), ...args);
};

// Create logger object with common log levels
const logger = {
  log: (...args) => log("log", ...args),
  info: (...args) => log("info", ...args),
  debug: (...args) => log("debug", ...args),
  error: (...args) => log("error", ...args),
  warn: (...args) => log("warn", ...args),
};

export default logger;
