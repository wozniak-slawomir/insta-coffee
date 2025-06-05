import { inject, injectable } from "inversify";
import OpenAI from "@openai/openai";
import { TYPES } from "../symbols.ts";
import { OptionsRepository } from "./optionsRepository.ts";
// @ts-types="npm:@types/fs-extra"
import fs from "fs-extra";
import { logger } from "../utils.ts";
import {
  OPENAI_KEYWORDS_ASSISTANT_ID,
  OPENAI_MATCH_ASSISTANT_ID,
} from "../const/const.ts";
import { Database } from "./db.ts";

@injectable()
export class AIService {
  @inject(TYPES.OptionsRepository)
  optionsRepository: OptionsRepository;
  @inject(TYPES.Database)
  db: Database;

  private openai: OpenAI;
  private keywordsAssistant: OpenAI.Beta.Assistant;
  private matchAssistant: OpenAI.Beta.Assistant;
  private keywordsThread: OpenAI.Beta.Thread;
  private matchThread: OpenAI.Beta.Thread;

  /**
   * Initializes the AI service by retrieving the OpenAI assistants
   */
  async init() {
    this.openai = new OpenAI({
      apiKey: Deno.env.get("OPENAI_KEY"),
    });
    this.keywordsAssistant = await this.openai.beta.assistants.retrieve(
      OPENAI_KEYWORDS_ASSISTANT_ID,
    );
    this.matchAssistant = await this.openai.beta.assistants.retrieve(
      OPENAI_MATCH_ASSISTANT_ID,
    );
    this.keywordsThread = await this.openai.beta.threads.create();
    this.matchThread = await this.openai.beta.threads.create();
  }

  /**
   * Creates an OpenAI file object from a local image file
   *
   * @throws Will throw an error if the file does not exist
   */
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
   * Provides AI-generated keywords for an image file. Uploads the file to a remote
   * service, processes the image content, and extracts relevant keywords.
   *
   * @throws Will throw an error if the file does not exist or no valid keywords are found.
   */
  async generateKeywords(imgUrl: string) {
    const file = await this.createFile(imgUrl);

    logger.log("File exists. Uploading to OpenAI");

    await this.openai.beta.threads.messages.create(
      this.keywordsThread.id,
      {
        role: "user",
        content: [{
          image_file: {
            file_id: file.id,
            detail: "low",
          },
          type: "image_file",
        }],
      },
    );

    logger.log("Generating keywords...");

    const run = await this.openai.beta.threads.runs.createAndPoll(
      this.keywordsThread.id,
      {
        assistant_id: this.keywordsAssistant.id,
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

          const responseJson: { keywords: string[] } = JSON.parse(value);

          logger.log("AI response:", responseJson);
          return responseJson.keywords;
        }
      }
      throw new Error("No message with text found");
    } else {
      logger.log("Run status:", run.status);
      throw new Error("Run not completed");
    }
  }

  /**
   * Determines whether a user should be followed based on cached keywords.
   * Helps to make detection more reliable
   */
  async shouldFollowUser(username: string, imgUrl: string) {
    const { desiredClientDescription } = this.optionsRepository.getOptions();
    logger.log("Checking if I should follow user using AI");

    if (!desiredClientDescription) {
      throw new Error("No desired client description found");
    }

    let keywords = await this.db.getKeywords(username);

    if (!keywords.length) {
      logger.log("No keywords found in cache. Generating new keywords");
      keywords = await this.generateKeywords(imgUrl);
      await this.db.saveKeywords(username, keywords);
    } else {
      logger.log("Keywords found in cache");
    }

    const content = `${desiredClientDescription} Keywords: ${
      keywords.join(", ")
    }`;

    await this.openai.beta.threads.messages.create(
      this.matchThread.id,
      {
        role: "user",
        content,
      },
    );
    const run = await this.openai.beta.threads.runs.createAndPoll(
      this.matchThread.id,
      {
        assistant_id: this.matchAssistant.id,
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

  async analyzeText(
    prompt: string,
    maxTokens: number,
  ) {
    const response = await this.openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
      max_tokens: maxTokens,
    });
    if (response.choices.length > 0) {
      return response.choices[0].message.content;
    } else {
      throw new Error("No response from OpenAI");
    }
  }

  /**
   * Analyzes post content including caption and hashtags
   * @param username - Username of the post author
   * @param caption - Full caption text of the post
   * @param hashtags - Array of hashtags found in the post
   * @param userBio - Optional user biography
   * @param userHashtags - Optional hashtags from user bio
   */
  async analyzePostContent({
    username,
    caption,
    hashtags,
  }: {
    username: string;
    caption: string;
    hashtags: string[];
  }) {
    logger.log(`Analyzing post content for ${username}`);

    const prompt = `Analyze this Instagram post content and provide insights:
    
      Username: ${username}
      Caption: ${caption}
      Hashtags: ${hashtags.join(", ")}

      Provide a brief analysis of:
      1. The main topic/theme of the post
      2. Target audience based on hashtags
      3. Content style and tone
      4. Potential marketing opportunities or engagement strategies
      5. Any notable patterns in hashtag usage`;

    try {
      const analysis = await this.analyzeText(prompt, 300);

      if (!analysis || analysis.trim() === "") {
        throw new Error("AI analysis returned empty result");
      }

      // Store the analysis in database for future reference
      await this.db.saveContentAnalysis({
        username,
        analysis,
        hashtags: hashtags.join(","),
        timestamp: new Date().getTime(),
      });

      return {
        analysis,
        hashtags,
      };
    } catch (err) {
      logger.error("Failed to analyze post content", err);
      throw err;
    }
  }
}
