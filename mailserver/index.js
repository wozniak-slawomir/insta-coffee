// Deno sucks at sending email - all sorts of protocol errors. For now, we will create a server in node.js to handle it for us

import nodemailer from "nodemailer";
import http from "http";
import Handlebars from "handlebars";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const transporter = nodemailer.createTransport({
  host: process.env.MAIL_HOST,
  port: 587,
  auth: {
    user: process.env.MY_EMAIL,
    pass: process.env.MAIL_PASSWORD,
  },
});

Handlebars.registerHelper("gt", function (a, b) {
  return a >= b;
});

// Load and compile the Handlebars template
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const templatePath = path.resolve(__dirname, "emailTemplate.hbs");
const templateSource = fs.readFileSync(templatePath, "utf8");
const template = Handlebars.compile(templateSource);

const imagesPath = path.join(__dirname, "assets");

const calculateStats = (
  statsToday,
  statsArray,
  pureInstaCoffeeFollowersCount,
) => {
  const [stats90days, stats30days, stats7days] = statsArray;
  const [ICfollowers90days, ICfollowers30days, ICfollowers7days] =
    pureInstaCoffeeFollowersCount;

  const calculateDiffAndPercentage = (today, past) => {
    const diff = today.followers - past.followers;
    const percentage = ((diff / past.followers) * 100).toFixed(2);
    return { diff, percentage };
  };

  return {
    stats90days: {
      ...calculateDiffAndPercentage(statsToday, stats90days),
      ICfollowers: ICfollowers90days,
      ICpercentage: ((ICfollowers90days / stats90days.followers) * 100).toFixed(
        2,
      ),
    },
    stats30days: {
      ...calculateDiffAndPercentage(statsToday, stats30days),
      ICfollowers: ICfollowers30days,
      ICpercentage: ((ICfollowers30days / stats30days.followers) * 100).toFixed(
        2,
      ),
    },
    stats7days: {
      ...calculateDiffAndPercentage(statsToday, stats7days),
      ICfollowers: ICfollowers7days,
      ICpercentage: ((ICfollowers7days / stats7days.followers) * 100).toFixed(
        2,
      ),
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
  pureInstaCoffeeFollowersListThisMonth,
  pureInstaCoffeeFollowersCount, // Note: it is difference, not absolute values!
  pureInstaCoffeeLikesThisMonth,
  totalStats,
}) => {
  if (!Array.isArray(totalStats) || totalStats.length < 4) {
    throw new Error("Invalid stats data");
  }

  if (!Array.isArray(pureInstaCoffeeLikesThisMonth)) {
    throw new Error("Invalid pureInstaCoffeeLikesThisMonth data");
  }

  const groupValues = (array) => {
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

  const groupedStories = groupValues(storiesLiked);
  const groupedPureInstaCoffeeLikesThisMonth = groupValues(
    pureInstaCoffeeLikesThisMonth.map((like) => like.username),
  );

  const stats = calculateStats(
    totalStats[3],
    totalStats.slice(0, 3),
    pureInstaCoffeeFollowersCount,
  );

  // Render the email template with the provided data
  const html = template({
    usersFollowed,
    usersUnfollowed,
    postsLiked,
    groupedStories,
    username,
    pureInstaCoffeeFollowersCount,
    pureInstaCoffeeFollowersListThisMonth,
    groupedPureInstaCoffeeLikesThisMonth,
    ...stats,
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
      const result = JSON.parse(body);

      try {
        await sendMail(result);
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
