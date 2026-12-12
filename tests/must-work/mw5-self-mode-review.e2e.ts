import { describe, expect, PIN, test } from "../support/world";

describe("MW5: self mode, the user reviews held messages", { tags: ["must-work"] }, () => {
  test.beforeEach(async ({ world }) => {
    await world.reset("self");
  });

  const parcel = { channel: "sms", fromAddress: "+48 799 000 111", fromName: "Kurier", body: "Odbierz paczkę: http://odbierz-paczke.scam" } as const;
  const clinic = {
    channel: "sms",
    fromAddress: "+48 22 555 01 01",
    body: "Dzień dobry, tu przychodnia, prosimy o kontakt pod numerem 22 123 45 67 w sprawie wizyty",
  } as const;
  const self = { role: "babcia" } as const;

  test("the inbox says one message was held and shows none of its content", async ({ world, app, screen }) => {
    const routed = await world.inbound(parcel);

    await app.open("/babcia");

    await expect(screen.getByText("Wnusio wstrzymał 1 wiadomość", { exact: false })).toBeVisible();
    await expect(screen.getByText("odbierz-paczke", { exact: false })).toHaveCount(0);
    expect(routed.status).not.toBe("delivered");
  });

  test("a held link is shown as plain text, never as a link", async ({ world, app, screen, agent }) => {
    await world.inbound(parcel);
    await app.open("/babcia");
    await screen.getByText("Wnusio wstrzymał 1 wiadomość", { exact: false }).waitFor();

    await agent.act("Open the held messages (the 'Do sprawdzenia' tab, or 'Oszustwa' if the parcel message is there) and press 'Pokaż treść' on the parcel message");

    await expect(screen.getByRole("article").filter({ hasText: "odbierz-paczke.scam" })).toHaveCount(1);
    await expect(screen.getByRole("link", /odbierz-paczke/)).toHaveCount(0);
  });

  test("the user reports the parcel scam to the bank", async ({ world, app, screen, agent }) => {
    await world.inbound(parcel);
    await app.open("/babcia");
    await screen.getByText("Wnusio wstrzymał 1 wiadomość", { exact: false }).waitFor();

    await agent.act(
      "Open the held messages ('Do sprawdzenia' or 'Oszustwa', wherever the parcel message is), press 'Pokaż treść' on it, then press 'To oszustwo, zgłoś do banku'",
    );

    await expect
      .poll(async () => (await world.bankReports()).some((r) => r.urls.some((u) => u.includes("odbierz-paczke.scam"))), { timeout: 15_000 })
      .toBe(true);
  });

  test("the user moves the clinic message into the inbox", async ({ world, app, screen, agent }) => {
    await world.inbound(parcel);
    await world.inbound(clinic);
    await app.open("/babcia");
    await screen.getByText("Wnusio wstrzymał 2 wiadomości", { exact: false }).waitFor();

    await agent.act(
      "Open the held messages and find the one from the clinic (przychodnia, number +48 22 555 01 01; check 'Do sprawdzenia' and 'Oszustwa'). Press 'Pokaż treść' on it, then 'Przenieś do skrzynki', and confirm if asked. Leave the parcel message alone",
    );

    await expect.poll(async () => (await world.grandmaInbox()).some((m) => m.body === clinic.body), { timeout: 15_000 }).toBe(true);
    expect((await world.grandmaInbox()).some((m) => m.body === parcel.body)).toBe(false);
    expect((await world.outbox(self)).items).toHaveLength(0);
  });

  test("there is no caregiver role in self mode", async ({ world }) => {
    const status = await world.switchStatus("opiekun", PIN);

    expect(status).toBe(403);
  });
});
