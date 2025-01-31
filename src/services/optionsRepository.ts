import { join } from "@std/path/join";
import * as AppTypes from "../types.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
export class OptionsRepository {
  private options: AppTypes.InstaCoffeeOptions;

  constructor(options: AppTypes.InstaCoffeeOptions) {
    this.options = options;
  }

  getUsers(): AppTypes.InstaCoffeeOptions[] {
    const path = join(
      Deno.env.get("APP_BASE_PATH") || "./",
      "config/users.json",
    );
    return fs.readJSONSync(path);
  }

  getOptions(): AppTypes.InstaCoffeeOptions {
    return this.options;
  }

  setOptions(options: AppTypes.InstaCoffeeOptions): void {
    this.options = options;
  }

  getMessage(): string {
    return this.options.message;
  }
}
