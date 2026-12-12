import { describe, expect, PIN, test } from "../support/world";

describe("MW2: an unknown sender is held until the caregiver releases it", { tags: ["must-work"] }, () => {
  test.beforeEach(async ({ world }) => {
    await world.reset();
  });

  const clinic = {
    channel: "sms",
    fromAddress: "+48 22 555 01 01",
    body: "Dzień dobry, tu przychodnia, prosimy o kontakt pod numerem 22 123 45 67 w sprawie wizyty",
  } as const;

  test("grandma does not see a held message from an unknown number", async ({ world, app, screen }) => {
    const routed = await world.inbound(clinic);

    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();

    await expect(screen.getByText("22 123 45 67", { exact: false })).toHaveCount(0);
    expect(routed.status).not.toBe("delivered");
    expect((await world.grandmaInbox()).some((m) => m.body.includes("22 123 45 67"))).toBe(false);
  });

  test("the caregiver passes the held message to grandma", async ({ world, app, agent }) => {
    await world.inbound(clinic);
    await app.open("/opiekun");

    await agent.act(
      "Enter the PIN {pin}. Find the message from the clinic (przychodnia) - it is in 'Do sprawdzenia' or, if Wnusio was overly careful, in 'Oszustwa' - and pass it on to the grandmother, confirming if asked",
      { params: { pin: PIN } },
    );

    await expect.poll(async () => (await world.grandmaInbox()).some((m) => m.body === clinic.body), { timeout: 15_000 }).toBe(true);
  });
});
