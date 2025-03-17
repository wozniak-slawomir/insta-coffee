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
  const response = await fetch(url, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (response.status !== 200) {
    const errorMessage = await response.text();
    throw new Error(errorMessage);
  }
  return response;
};
