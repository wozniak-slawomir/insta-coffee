// Deno sucks at sending email - all sorts of protocol errors. For now, we will create a server in node.js to handle it for us

export const sendMail = async ({
  receiver,
  usersFollowed,
  usersUnfollowed,
  postsLiked,
  username,
}: {
  receiver: string;
  username: string;
  usersFollowed: string[];
  usersUnfollowed: string[];
  postsLiked: string[];
}) => {
  const url = `${Deno.env.get("MAILSERVER_HOST")}:${
    Deno.env.get("MAILSERVER_PORT")
  }`;
  return await fetch(url, {
    method: "POST",
    body: JSON.stringify({
      receiver,
      usersFollowed,
      usersUnfollowed,
      postsLiked,
      username,
    }),
  });
};
