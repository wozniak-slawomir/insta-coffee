import { assertEquals, assertRejects } from "jsr:@std/assert";
import { afterEach, beforeEach, describe, it } from "jsr:@std/testing/bdd";
import { assertSpyCalls, spy, stub } from "@std/testing/mock";
import { sendMail } from "./mail.ts";

// Mock data for testing
const mockEmailData = {
  receiver: "test@example.com",
  username: "testuser",
  usersFollowed: [{ username: "user1", time: 123, failed: 0 }],
  usersUnfollowed: [{ username: "user2", time: 456, no_action_taken: 0 }],
  postsLiked: [{ username: "user3", href: "123", time: 789 }],
  storiesLiked: ["story1"],
  pureInstaCoffeeFollowersListThisMonth: [{
    event_type: 101, // NotificationType.followed
    id: "id",
    time: 123,
    username: "follower1",
  }],
  pureInstaCoffeeFollowersCount: [10],
  pureInstaCoffeeLikesThisMonth: [{
    event_type: 768, // NotificationType.post_like
    id: "like1",
    time: 131415,
    username: "liker1",
  }],
  totalStats: [{ followers: 100, date: 1234567890 }],
};

describe("Mail Service - Unit Tests", () => {
  // Backup original fetch and env
  const originalFetch = globalThis.fetch;
  const originalEnvGet = Deno.env.get;
  const originalAppBasePath = Deno.env.get("APP_BASE_PATH");

  // Setup environment variables
  beforeEach(() => {
    Deno.env.get = (key: string): string | undefined => {
      if (key === "MAILSERVER_HOST") return "http://localhost";
      if (key === "MAILSERVER_PORT") return "3000";
      if (key === "APP_BASE_PATH") return "/tmp/test-app-base-path";
      return undefined;
    };
  });

  // Restore original functions
  afterEach(() => {
    globalThis.fetch = originalFetch;
    Deno.env.get = originalEnvGet;
    if (originalAppBasePath !== undefined) {
      Deno.env.set("APP_BASE_PATH", originalAppBasePath);
    } else {
      Deno.env.delete("APP_BASE_PATH");
    }
  });

  it("should successfully send an email", async () => {
    // Mock successful fetch response
    const fetchStub = stub(
      globalThis,
      "fetch",
      () => Promise.resolve(new Response("OK", { status: 200 })),
    );

    // Spy on console.error
    const consoleErrorSpy = spy(console, "error");

    try {
      const response = await sendMail(mockEmailData);
      assertEquals(response.status, 200);
      assertEquals(await response.text(), "OK");
      assertSpyCalls(consoleErrorSpy, 0);
    } finally {
      fetchStub.restore();
      consoleErrorSpy.restore();
    }
  });

  it("should throw an error on non-200 response", async () => {
    // Mock error response
    const fetchStub = stub(
      globalThis,
      "fetch",
      () => Promise.resolve(new Response("Bad Request", { status: 400 })),
    );

    const consoleErrorSpy = spy(console, "error");

    try {
      await assertRejects(
        () => sendMail(mockEmailData),
        Error,
        "Bad Request",
      );

      assertSpyCalls(consoleErrorSpy, 4); // 3 retries with error logging + summary
    } finally {
      fetchStub.restore();
      consoleErrorSpy.restore();
    }
  });

  it("should retry on errors with exponential backoff", async () => {
    // Mock fetch to fail twice then succeed
    let callCount = 0;
    const fetchStub = stub(globalThis, "fetch", () => {
      callCount++;
      if (callCount < 3) {
        return Promise.reject(new Error("Network error"));
      }
      return Promise.resolve(new Response("OK", { status: 200 }));
    });

    // Spy on setTimeout
    const originalSetTimeout = globalThis.setTimeout;
    const setTimeoutSpy = spy(globalThis, "setTimeout");

    try {
      const response = await sendMail(mockEmailData);
      assertEquals(response.status, 200);
      assertEquals(await response.text(), "OK");

      // Verify exponential backoff was used
      assertSpyCalls(setTimeoutSpy, 5); // AbortController timeout plus 2 retries
      assertEquals(setTimeoutSpy.calls[1].args[1], 500); // First retry delay
      assertEquals(setTimeoutSpy.calls[3].args[1], 1000); // Second retry delay
    } finally {
      fetchStub.restore();
      setTimeoutSpy.restore();
      globalThis.setTimeout = originalSetTimeout;
    }
  });

  it("should handle timeout errors", async () => {
    // Mock AbortError
    const fetchStub = stub(
      globalThis,
      "fetch",
      () => Promise.reject(new Error("Aborted")),
    );

    const consoleErrorSpy = spy(console, "error");

    try {
      await assertRejects(
        () => sendMail(mockEmailData),
        Error,
        "Aborted",
      );

      // Verify timeout error messages
      assertSpyCalls(consoleErrorSpy, 4);
    } finally {
      fetchStub.restore();
      consoleErrorSpy.restore();
    }
  });

  it("should throw error after max retries", async () => {
    // Mock fetch to always fail
    const fetchStub = stub(
      globalThis,
      "fetch",
      () => Promise.reject(new Error("Persistent network error")),
    );

    try {
      await assertRejects(
        () => sendMail(mockEmailData),
        Error,
        "Persistent network error",
      );
    } finally {
      fetchStub.restore();
    }
  });
});

describe("Mail Service - Integration Tests", () => {
  const TEST_PORT = 9123;
  const TEST_HOST = "http://localhost";
  let server: ReturnType<typeof Deno.serve>;
  let requestBody: Record<string, unknown> | null = null;
  let responseStatus = 200;
  let responseDelay = 0;

  beforeEach(() => {
    // Setup test environment
    Deno.env.get = (key: string): string | undefined => {
      if (key === "MAILSERVER_HOST") return TEST_HOST;
      if (key === "MAILSERVER_PORT") return TEST_PORT.toString();
      return undefined;
    };

    // Reset test state
    requestBody = null;
    responseStatus = 200;
    responseDelay = 0;

    // Start test server
    server = Deno.serve({ port: TEST_PORT }, async (request: Request) => {
      // Read and store the request body
      if (request.body) {
        requestBody = await request.json();
      }

      // Simulate response delay if specified
      if (responseDelay > 0) {
        await new Promise((resolve) => setTimeout(resolve, responseDelay));
      }

      // Return configured response
      return new Response(
        responseStatus === 200 ? "OK" : "Error",
        { status: responseStatus },
      );
    });
  });

  afterEach(async () => {
    // Shutdown test server
    await server.shutdown();
  });

  it("should send email data to server correctly", async () => {
    const response = await sendMail(mockEmailData);

    // Verify response
    assertEquals(response.status, 200);
    assertEquals(await response.text(), "OK");

    // Verify request
    assertEquals(requestBody?.receiver, mockEmailData.receiver);
    assertEquals(requestBody?.username, mockEmailData.username);
    assertEquals(requestBody?.usersFollowed, mockEmailData.usersFollowed);
    assertEquals(requestBody?.totalStats, mockEmailData.totalStats);
  });
});
