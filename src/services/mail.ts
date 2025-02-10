import { FollowedUser, LikedPhoto, UnfollowedUser } from "../types.ts";

// Deno sucks at sending email - all sorts of protocol errors. For now, we will create a server in node.js to handle it for us

import { Stats } from "../types.ts";

export const sendMail = async (body: {
  receiver: string;
  username: string;
  usersFollowed: FollowedUser[];
  usersUnfollowed: UnfollowedUser[];
  postsLiked: LikedPhoto[];
  storiesLiked: string[];
  stats: Array<Stats>;
}) => {
  const url = `${Deno.env.get("MAILSERVER_HOST")}:${
    Deno.env.get("MAILSERVER_PORT")
  }`;
  return await fetch(url, {
    method: "POST",
    body: JSON.stringify(body),
  });
};
