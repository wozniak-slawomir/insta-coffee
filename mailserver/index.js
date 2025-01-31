// Deno sucks at sending email - all sorts of protocol errors. For now, we will create a server in node.js to handle it for us

import nodemailer from "nodemailer";
import http from "http";
import Handlebars from "handlebars";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// Register a custom Handlebars helper to compare two values
Handlebars.registerHelper("gt", function (a, b) {
  return a >= b;
});

const transporter = nodemailer.createTransport({
  host: process.env.MAIL_HOST,
  port: 587,
  auth: {
    user: process.env.MY_EMAIL,
    pass: process.env.MAIL_PASSWORD,
  },
});

// Load and compile the Handlebars template
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const templatePath = path.resolve(__dirname, "emailTemplate.hbs");
const templateSource = fs.readFileSync(templatePath, "utf8");
const template = Handlebars.compile(templateSource);

const imagesPath = path.join(__dirname, "assets");

const sendMail = async ({
  receiver,
  usersFollowed,
  usersUnfollowed,
  postsLiked,
  storiesLiked,
  username,
  stats,
}) => {
  if (!Array.isArray(stats) || stats.length < 4) {
    throw new Error("Invalid stats data");
  }

  const groupUsernames = (array) => {
    const grouped = array.reduce((acc, username) => {
      const existingUser = acc.find((user) => user.username === username);
      if (existingUser) {
        existingUser.count += 1;
      } else {
        acc.push({ username: username, count: 1 });
      }
      return acc;
    }, []);

    return grouped;
  };

  const groupedStories = groupUsernames(storiesLiked);

  const [stats90days, stats30days, stats7days, statsToday] = stats;
  const diff90days = statsToday.followers - stats90days.followers;
  const diff30days = statsToday.followers - stats30days.followers;
  const diff7days = statsToday.followers - stats7days.followers;
  const percentage90days = ((diff90days / stats90days.followers) * 100).toFixed(
    2,
  );
  const percentage30days = ((diff30days / stats30days.followers) * 100).toFixed(
    2,
  );
  const percentage7days = ((diff7days / stats7days.followers) * 100).toFixed(2);

  // Render the email template with the provided data
  const html = template({
    usersFollowed,
    usersUnfollowed,
    postsLiked,
    groupedStories,
    username,
    diff90days,
    diff30days,
    diff7days,
    percentage90days,
    percentage30days,
    percentage7days,
  });

  return await transporter.sendMail({
    from: process.env.SENDER_EMAIL, // sender address
    to: receiver, // list of receivers
    cc: "contact@slawomir-wozniak.pl",
    subject:
      `Dzienne statystyki InstaCoffee ☕ dla użytkownika ${username} 📈📆`, // Subject line
    attachments: [{
      filename: "slawomir-wozniak-logo.png",
      path: path.join(imagesPath, "slawomir-wozniak-logo.png"),
      cid: "slawomir-wozniak-logo",
    }, {
      filename: "nie-jestes-immortal.png",
      path: path.join(imagesPath, "nie-jestes-immortal.png"),
      cid: "nie-jestes-immortal",
    }, {
      filename: "insta-coffee-logo.png",
      path: path.join(imagesPath, "insta-coffee-logo.png"),
      cid: "insta-coffee-logo",
    }],
    html, // html body
  });
};

const server = http.createServer((req, res) => {
  if (req.method === "GET") {
    res.writeHead(200);
    res.end("Mail server is running");
    return;
  }
  if (req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
    });
    req.on("end", async () => {
      const {
        receiver,
        usersFollowed,
        usersUnfollowed,
        postsLiked,
        storiesLiked,
        username,
        stats,
      } = JSON.parse(body);

      try {
        await sendMail({
          receiver,
          usersFollowed,
          usersUnfollowed,
          postsLiked,
          storiesLiked,
          username,
          stats,
        });
        res.writeHead(200);
        res.end("Email sent successfully");
      } catch (error) {
        console.error(error);
        res.writeHead(500);
        res.end("Error sending email");
      }
    });
  } else {
    res.writeHead(405);
    res.end("Method not allowed");
  }
});

const PORT = process.env.MAILSERVER_PORT || 4000;
server.listen(PORT, "localhost", () => {
  console.log(`Mail server running at http://localhost:${PORT}/`);
});
