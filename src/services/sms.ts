import { APP_NAME, SMS_API_URL } from "../const/const.ts";
import { logger } from "../utils.ts";

export const sendSMS = async (message: string) => {
  if (!Deno.env.get("SMS_RECEIVER") || !Deno.env.get("SMS_API_TOKEN")) {
    return;
  }

  const receiver = Deno.env.get("SMS_RECEIVER") as string;
  const body = {
    from: APP_NAME,
    to: receiver,
    msg: message,
  };

  logger.log("Sending error SMS to", receiver);

  const response = await fetch(SMS_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Authorization": `Bearer ${Deno.env.get("SMS_API_TOKEN")}`,
    },
    body: new URLSearchParams(body).toString(),
  });

  const parsedResponse = await response.json();

  if (parsedResponse.messageId) {
    logger.log("SMS sent");
    return;
  }

  logger.log(parsedResponse);
  throw new Error("SMS sending failed");
};
