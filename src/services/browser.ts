import puppeteer from "puppeteer";
export class Browser {
  browser: puppeteer.Browser | null = null;

  async init(userAgent: string) {
    this.browser = await puppeteer.launch({
      // set headless: false first if you need to debug and see how it works
      headless: false,
      defaultViewport: { width: 1680, height: 1050 },
      executablePath: Deno.env.get("CHROME_PATH"),
      args: [
        // Needed for docker
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-blink-features=AutomationControlled",
        `--user-agent=${userAgent}`,
        // If you need to proxy: (see also https://www.chromium.org/developers/design-documents/network-settings)
        // '--proxy-server=127.0.0.1:9876',
      ],
    });

    return this.browser;
  }
}
