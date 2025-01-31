# InstaCoffee

![InstaCoffee Logo](./insta-coffee-logo.png)

An Instagram automation/bot library (API) written in Typescript/Deno using
Google's Puppeteer. Goal is to be very easy to set up, use, and extend, and obey
instagram's limits. Forked from https://github.com/mifi/instauto. Big thanks for
contributions and making this project open source.

## Setup

### Deno

1. Install Deno by following the instructions on
   [deno.land](https://deno.land/#installation).
2. Clone the repository:

```bash
git clone https://github.com/wozniak-slawomir/insta-coffee.git
cd insta-coffee
```

3. Install the required dependencies:

```bash
deno install --allow-scripts
```

4. Make sure to fill .env file with proper values.
5. Run the app:

```bash
deno run -A ./src/entry.ts
```

### Docker Compose

1. Ensure you have Docker and Docker Compose installed. Follow the instructions
   on [docker.com](https://docs.docker.com/get-docker/) if needed.
2. Clone the repository:

```bash
git clone https://github.com/wozniak-slawomir/insta-coffee.git
cd insta-coffee
```

3. Start the service:

```bash
docker compose up
```

## Supported functionality

- Follow the followers of some particular users. (e.g. celebrities.) Parameters
  like max/min ratio for followers/following can be set.

- Unfollow users that don't follow us back. Will not unfollow any users that we
  recently followed.

- Unfollow auto followed users (also those following us back) after a certain
  number of days.

- The code automatically prevents breaching 100 follow/unfollows per hour or 700
  per 24hr, to prevent bans. This can be configured.

See
[example.js](https://github.com/wozniak-slawomir/insta-coffee/blob/master/src/example.ts)
for example of features

## Tips

- Run this on a machine with a non-cloud IP to avoid being banned

## Troubleshooting

- If it doesn't work, make sure your instagram language is set to english
