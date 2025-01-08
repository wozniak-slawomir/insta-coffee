import puppeteer from "puppeteer";
import UserAgent from "user-agents";
export class Browser {
  browser: puppeteer.Browser | null = null;

  async init() {
    const userAgentGenerated = new UserAgent({ deviceCategory: "desktop" });

    this.browser = await puppeteer.launch({
      // set headless: false first if you need to debug and see how it works
      headless: true,
      defaultViewport: null,
      executablePath: Deno.env.get("CHROME_PATH"),
      args: [
        // Needed for docker
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-blink-features=AutomationControlled",
        `--user-agent=${userAgentGenerated.toString()}`,
        // If you need to proxy: (see also https://www.chromium.org/developers/design-documents/network-settings)
        // '--proxy-server=127.0.0.1:9876',
      ],
    });

    return this.browser;
  }
}
