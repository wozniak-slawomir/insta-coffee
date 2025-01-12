// @ts-types="npm:@types/nodemailer"
import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: Deno.env.get("MAIL_HOST"),
  port: 587,
  auth: {
    user: Deno.env.get("MY_EMAIL"),
    pass: Deno.env.get("MAIL_PASSWORD"),
  },
});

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
  return await transporter.sendMail({
    from: Deno.env.get("SENDER_EMAIL"), // sender address
    to: receiver, // list of receivers
    subject: `Dzienne statystyki bota dla użytkownika ${username} 📈📆`, // Subject line
    html: `<p>Users followed (${usersFollowed.length}): ${
      usersFollowed.join(
        ", ",
      )
    }</p>
    <p>Users unfollowed (${usersUnfollowed.length}): ${
      usersUnfollowed.join(
        ", ",
      )
    }</p>
    <p>PostsLiked (${postsLiked.length}): ${postsLiked.join(", ")}</p>`, // html body
  });
};
