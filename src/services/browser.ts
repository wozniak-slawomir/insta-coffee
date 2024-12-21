import puppeteer from "puppeteer";

export class Browser {
  browser: puppeteer.Browser | null = null;

  async init() {
    this.browser = await puppeteer.launch({
      // set headless: false first if you need to debug and see how it works
      headless: true,

      args: [
        // Needed for docker
        "--no-sandbox",
        "--disable-setuid-sandbox",

        // If you need to proxy: (see also https://www.chromium.org/developers/design-documents/network-settings)
        // '--proxy-server=127.0.0.1:9876',
      ],
    });

    return this.browser;
  }
}
