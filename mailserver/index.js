// Deno sucks at sending email - all sorts of protocol errors. For now, we will create a server in node.js to handle it for us

import nodemailer from "nodemailer";
import http from "http";
import Handlebars from "handlebars";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import logger from "./logger.js";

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

const calculateStats = (statsArray, pureInstaCoffeeFollowersCount) => {
  const [stats90days, stats30days, stats7days, statsToday] = statsArray;
  const [ICfollowers90days, ICfollowers30days, ICfollowers7days] =
    pureInstaCoffeeFollowersCount;

  const calculateDiffAndPercentage = (today, past) => {
    if (!today || !past) {
      return { diff: 0, percentage: "0.00" };
    }

    // Avoid division by zero
    if (past.followers === 0) {
      return { diff: today.followers, percentage: "0.00" };
    }

    const diff = today.followers - past.followers;
    const percentage = ((diff / past.followers) * 100).toFixed(2);
    return { diff, percentage };
  };

  const safeCalculateICPercentage = (icFollowers, statsData) => {
    if (!statsData || statsData.followers === 0) {
      return "0.00";
    }
    return ((icFollowers / statsData.followers) * 100).toFixed(2);
  };

  return {
    stats90days: {
      ...calculateDiffAndPercentage(statsToday, stats90days),
      ICfollowers: ICfollowers90days,
      ICpercentage: safeCalculateICPercentage(ICfollowers90days, stats90days),
    },
    stats30days: {
      ...calculateDiffAndPercentage(statsToday, stats30days),
      ICfollowers: ICfollowers30days,
      ICpercentage: safeCalculateICPercentage(ICfollowers30days, stats30days),
    },
    stats7days: {
      ...calculateDiffAndPercentage(statsToday, stats7days),
      ICfollowers: ICfollowers7days,
      ICpercentage: safeCalculateICPercentage(ICfollowers7days, stats7days),
    },
  };
};

const sendMail = async ({
  receiver,
  usersFollowed,
  usersUnfollowed,
  postsLiked,
  storiesLiked,
  username,
  pureInstaCoffeeFollowersCount,
  pureInstaCoffeeFollowersListThisMonth,
  pureInstaCoffeeLikesThisMonth,
  totalStats,
}) => {
  if (!Array.isArray(totalStats) || totalStats.length < 4) {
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

  const stats = calculateStats(totalStats, pureInstaCoffeeFollowersCount);

  const groupedPureInstaCoffeeLikesThisMonth =
    pureInstaCoffeeLikesThisMonth.reduce((acc, event) => {
      const username = event.username;
      if (!username) return acc;
      const existing = acc.find((item) => item.username === username);
      if (existing) {
        existing.count++;
      } else {
        acc.push({ username, count: 1 });
      }
      return acc;
    }, []);

  const html = template({
    username,
    usersFollowed,
    usersUnfollowed,
    postsLiked,
    storiesLiked: groupedStories,
    ...stats,
    pureInstaCoffeeFollowersListThisMonth,
    groupedPureInstaCoffeeLikesThisMonth,
  });

  return await transporter.sendMail({
    from: process.env.SENDER_EMAIL, // sender address
    to: receiver, // list of receivers
    cc: "contact@slawomir-wozniak.pl",
    subject: `Dzienne statystyki InstaCoffee ☕ dla użytkownika ${username} 📈📆`, // Subject line
    attachments: [
      {
        filename: "slawomir-wozniak-logo.png",
        path: path.join(imagesPath, "slawomir-wozniak-logo.png"),
        cid: "slawomir-wozniak-logo",
      },
      {
        filename: "nie-jestes-immortal.png",
        path: path.join(imagesPath, "nie-jestes-immortal.png"),
        cid: "nie-jestes-immortal",
      },
      {
        filename: "insta-coffee-logo.png",
        path: path.join(imagesPath, "insta-coffee-logo.png"),
        cid: "insta-coffee-logo",
      },
    ],
    html,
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
      const result = JSON.parse(body);

      try {
        await sendMail(result);
        res.writeHead(200);
        res.end("Email sent successfully");
      } catch (error) {
        logger.error("Error sending email:", error);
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
  logger.info(`Mail server running at http://localhost:${PORT}/`);
});
