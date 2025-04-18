import {
  FollowedUser,
  LikedPhoto,
  UnfollowedUser,
  UserEvent,
} from "../types.ts";

// Deno sucks at sending email - all sorts of protocol errors. For now, we will create a server in node.js to handle it for us

import { Stats } from "../types.ts";

export const sendMail = async (body: {
  receiver: string;
  username: string;
  usersFollowed: FollowedUser[];
  usersUnfollowed: UnfollowedUser[];
  postsLiked: LikedPhoto[];
  storiesLiked: string[];
  pureInstaCoffeeFollowersListThisMonth: UserEvent[];
  pureInstaCoffeeFollowersCount: number[];
  pureInstaCoffeeLikesThisMonth: UserEvent[];
  totalStats: Array<Stats>;
}) => {
  const url = `${Deno.env.get("MAILSERVER_HOST")}:${
    Deno.env.get("MAILSERVER_PORT")
  }`;

  const maxRetries = 2;
  const timeout = 10000; // 10 seconds timeout

  let retries = 0;
  let lastError: any = null;

  while (retries <= maxRetries) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort("Timeout 10s"),
        timeout,
      );

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.status !== 200) {
        const errorMessage = await response.text();
        throw new Error(errorMessage);
      }

      return response;
    } catch (error: any) {
      lastError = error;

      if (error?.name === "AbortError") {
        console.error(`Request timed out after ${timeout}ms`);
      } else {
        console.error(
          `Email sending failed (attempt ${retries + 1}/${maxRetries + 1}):`,
          error?.message,
        );
      }

      if (retries === maxRetries) break;

      // Exponential backoff: 500ms, 1000ms, 2000ms, etc.
      const delay = Math.pow(2, retries) * 500;
      await new Promise((resolve) => setTimeout(resolve, delay));
      retries++;
    }
  }

  throw lastError ||
    new Error(`Failed to send email after ${maxRetries + 1} attempts`);
};
