import { inject, injectable } from "inversify";
import OpenAI from "@openai/openai";
import { TYPES } from "../symbols.ts";
import { OptionsRepository } from "./optionsRepository.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { logger } from "../utils.ts";
import { OPENAI_ASSISTANT_ID } from "../const/const.ts";

@injectable()
export class AIService {
  @inject(TYPES.OptionsRepository)
  optionsRepository: OptionsRepository;

  private openai = new OpenAI({
    apiKey: Deno.env.get("OPENAI_KEY"),
  });
  private assistant: OpenAI.Beta.Assistant;
  private thread: OpenAI.Beta.Thread;

  async init() {
    this.assistant = await this.openai.beta.assistants.retrieve(
      OPENAI_ASSISTANT_ID,
    );
    this.thread = await this.openai.beta.threads.create();
  }

  async createFile(imgUrl: string) {
    if (!fs.existsSync(imgUrl)) {
      throw new Error("File does not exist");
    }
    const fileContent = await fs.readFile(imgUrl);
    return await this.openai.files.create({
      purpose: "vision",
      file: new File([fileContent], "screen.jpg"),
    });
  }

  /**
   * Determines whether a user should be followed based on the given image.
   * Helps to make detection more reliable
   */
  async shouldFollowUser(imgUrl: string) {
    const { desiredClientDescription } = this.optionsRepository.getOptions();
    logger.log("Checking if I should follow user using AI");

    if (!desiredClientDescription) {
      throw new Error("No desired client description found");
    }

    const file = await this.createFile(imgUrl);

    logger.log("File exists. Uploading to OpenAI");

    await this.openai.beta.threads.messages.create(
      this.thread.id,
      {
        role: "user",
        content: [{
          image_file: {
            file_id: file.id,
          },
          type: "image_file",
        }],
      },
    );
    await this.openai.beta.threads.messages.create(
      this.thread.id,
      {
        role: "user",
        content: desiredClientDescription,
      },
    );
    const run = await this.openai.beta.threads.runs.createAndPoll(
      this.thread.id,
      {
        assistant_id: this.assistant.id,
      },
    );

    if (run.status === "completed") {
      logger.log("Run completed", "Reading messages");
      const messages = await this.openai.beta.threads.messages.list(
        run.thread_id,
      );
      for (const message of messages.data) {
        if (message.content[0].type === "text") {
          const { value } = message.content[0].text;

          const responseJson = JSON.parse(value);

          logger.log("AI response:", responseJson);
          return responseJson.should_follow as boolean;
        }
      }
      throw new Error("No message with text found");
    } else {
      logger.log("Run status:", run.status);
      return false;
    }
  }
}
