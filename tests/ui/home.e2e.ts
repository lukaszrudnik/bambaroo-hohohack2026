import { describe, expect, test } from "../support/world";

describe("start page", { tags: ["ui"] }, () => {
  test("shows Wnusio and links to the four views", async ({ app, screen }) => {
    await app.open("/");

    await expect(screen.getByRole("heading", "Wnusio", { level: 1 })).toBeVisible();
    await expect(screen.getByRole("navigation", "Widoki").getByRole("link")).toHaveCount(4);
  });
});
