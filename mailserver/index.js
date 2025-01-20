import nodemailer from "nodemailer";
import http from "http";

// Deno sucks at sending email - all sorts of protocol errors. For now, we will create a server in node.js to handle it for us
const transporter = nodemailer.createTransport({
  host: process.env.MAIL_HOST,
  port: 587,
  auth: {
    user: process.env.MY_EMAIL,
    pass: process.env.MAIL_PASSWORD,
  },
});

const sendMail = async ({
  receiver,
  usersFollowed,
  usersUnfollowed,
  postsLiked,
  username,
  stats,
}) => {
  const [stats90days, stats30days, stats7days, statsToday] = stats;
  const diff90days = statsToday.followers - stats90days.followers;
  const diff30days = statsToday.followers - stats30days.followers;
  const diff7days = statsToday.followers - stats7days.followers;
  const percentage90days = (diff90days / stats90days.followers).toFixed(2) *
    100;
  const percentage30days = (diff30days / stats30days.followers).toFixed(2) *
    100;
  const percentage7days = (diff7days / stats7days.followers).toFixed(2) * 100;

  return await transporter.sendMail({
    from: process.env.SENDER_EMAIL, // sender address
    to: receiver, // list of receivers
    cc: "contact@slawomir-wozniak.pl",
    subject: `Dzienne statystyki bota dla użytkownika ${username} 📈📆`, // Subject line
    html: `<p>Użytkownicy zaobserwowani (${usersFollowed.length}): ${
      usersFollowed.join(
        ", ",
      )
    }</p>
    <p>Użytkownicy odobserwowani (${usersUnfollowed.length}): ${
      usersUnfollowed.join(
        ", ",
      )
    }</p>
    <p>Posty polajkowane (${postsLiked.length}): ${postsLiked.join(", ")}</p>
    <p>Przyrost obserwujących 90 dni: ${percentage90days}% (${diff90days})</p>
    <p>Przyrost obserwujących 30 dni: ${percentage30days}% (${diff30days})</p>
    <p>Przyrost obserwujących 7 dni: ${percentage7days}% (${diff7days})</p>`, // html body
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
        username,
        stats,
      } = JSON.parse(body);

      try {
        await sendMail({
          receiver,
          usersFollowed,
          usersUnfollowed,
          postsLiked,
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

server.listen(process.env.PORT, "localhost", () => {
  console.log(`Mail server running at http://localhost:${process.env.PORT}/`);
});
