import { askWnusio, describe, expect, test } from "../support/world";

// Wnusio's own tools beyond mail: the star, and clearing the conversation.
describe("chat with Wnusio", { tags: ["ui", "chat"] }, () => {
  test.beforeEach(async ({ world, app, screen }) => {
    await world.reset();
    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();
  });

  test("Wnusio stars the message that is open", async ({ world, screen, browser, agent }) => {
    await agent.act("Open the message from Ania titled 'Tabletki'");
    await screen.getByRole("heading", "Tabletki").waitFor();

    await askWnusio({ browser, agent }, "Dodaj gwiazdkę do tej wiadomości, co mam otwartą");

    await expect(screen.getByRole("button", "Usuń z ważnych: Ania")).toBeVisible({ timeout: 10_000 });
    expect((await world.grandmaInbox()).find((m) => m.id === "m-ania")?.starred).toBe(true);
  });

  test("'Wyczyść' empties the conversation after a confirmation", async ({ screen, browser, agent }) => {
    const said = "Jaki dziś dzień tygodnia?";
    await askWnusio({ browser, agent }, said);
    await screen.getByText(said).waitFor();

    await agent.act("Clear the conversation with Wnusio: press 'Wyczyść' in the Wnusio panel and confirm with 'Tak, wyczyść'");

    await expect(screen.getByText(said)).toHaveCount(0);
    await expect(screen.getByText("Powiedz albo napisz, co mam zrobić.")).toBeVisible();
  });
});
