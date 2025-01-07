import * as AppTypes from "../types.ts";

export class OptionsRepository {
  private options: AppTypes.InstagramBotOptions;

  constructor(options: AppTypes.InstagramBotOptions) {
    this.options = options;
  }

  getOptions(): AppTypes.InstagramBotOptions {
    return this.options;
  }

  setOptions(options: AppTypes.InstagramBotOptions): void {
    this.options = options;
  }
}
