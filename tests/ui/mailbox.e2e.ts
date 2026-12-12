import { askWnusio, describe, expect, test } from "../support/world";

// The grandma's mailbox: the star on a row, forgiving search, and the Sent folder.
describe("mailbox", { tags: ["ui", "mailbox"] }, () => {
  test.beforeEach(async ({ world, app, screen }) => {
    await world.reset();
    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();
  });

  test("the star on a row marks the message important", async ({ world, screen, agent }) => {
    const tomek = screen.getByRole("button", "Oznacz jako ważne: Tomek");

    await agent.act("Mark the message from Tomek as important with the star on its row in the list");

    await expect(screen.getByRole("button", "Usuń z ważnych: Tomek")).toHaveAttribute("aria-pressed", "true");
    await expect(tomek).toHaveCount(0);
    expect((await world.grandmaInbox()).find((m) => m.id === "m-tomek")?.starred).toBe(true);
  });

  test("search finds a person typed in another Polish case", async ({ screen }) => {
    const list = screen.getByRole("list", "Lista wiadomości");

    // Typing is the point of the test: "Tomkowi" is how a Polish speaker may write it.
    await screen.getByLabel("Szukaj osoby albo słowa").fill("Tomkowi");

    await expect(list.getByText("Tomek", { exact: true })).toHaveCount(1);
    await expect(list.getByText("Agatka", { exact: false })).toHaveCount(0);
  });

  test("what Wnusio sent to family is in Wysłane, marked as his", async ({ screen, browser, agent }) => {
    await askWnusio({ browser, agent }, "Odpisz Agatce, że czekam na nią o 17");
    await screen.getByRole("complementary", "Wnusio").getByText("Wysłano do Agatka").first().waitFor();

    await agent.act("Open the 'Wysłane' folder of the message list");

    const sent = screen.getByRole("list", "Wysłane");
    await expect(sent.getByText("Do: Agatka")).toHaveCount(1);
    await expect(sent.getByText("wysłał Wnusio")).toHaveCount(1);
  });
});

