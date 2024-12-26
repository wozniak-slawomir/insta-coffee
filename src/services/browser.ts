import puppeteer from "puppeteer";
export class Browser {
  browser: puppeteer.Browser | null = null;

  async init() {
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
        "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        // If you need to proxy: (see also https://www.chromium.org/developers/design-documents/network-settings)
        // '--proxy-server=127.0.0.1:9876',
      ],
    });

    return this.browser;
  }
}
