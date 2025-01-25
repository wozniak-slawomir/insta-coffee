import { join } from "@std/path/join";
import * as AppTypes from "../types.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
export class OptionsRepository {
  private options: AppTypes.InstagramBotOptions;

  constructor(options: AppTypes.InstagramBotOptions) {
    this.options = options;
  }

  getUsers(): AppTypes.InstagramBotOptions[] {
    const path = join(
      Deno.env.get("APP_BASE_PATH") || "./",
      "config/users.json",
    );
    return fs.readJSONSync(path);
  }

  getOptions(): AppTypes.InstagramBotOptions {
    return this.options;
  }

  setOptions(options: AppTypes.InstagramBotOptions): void {
    this.options = options;
  }

  getMessage(): string {
    return this.options.message;
  }
}
