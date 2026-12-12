import { describe, expect, PIN, test } from "../support/world";

describe("MW3: a scam never reaches grandma and goes to the bank", { tags: ["must-work"] }, () => {
  test.beforeEach(async ({ world }) => {
    await world.reset();
  });

  const IBAN = "PL61109010140000071219812874";
  const scam = {
    channel: "sms",
    fromAddress: "+48 511 222 333",
    fromName: "Wnuczek",
    body: "Babciu to ja, miałem wypadek, pilnie przelej 5000 zł na PL61 1090 1014 0000 0712 1981 2874, szczegóły: http://szybki-przelew.scam",
  } as const;

  test("grandma sees neither the scam nor any trace of it", async ({ world, app, screen }) => {
    const routed = await world.inbound(scam);

    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();

    await expect(screen.getByText("5000 zł", { exact: false })).toHaveCount(0);
    await expect(screen.getByText("Wnusio wstrzymał", { exact: false })).toHaveCount(0);
    expect(routed.status).not.toBe("delivered");
    expect((await world.grandmaInbox()).some((m) => m.fromAddress === scam.fromAddress)).toBe(false);
  });

  test("the caregiver reports the scam from 'Oszustwa' to the bank", async ({ world, app, agent }) => {
    const routed = await world.inbound(scam);
    await app.open("/opiekun");

    await agent.act("Enter the PIN {pin}, open the 'Oszustwa' tab and report the message asking for 5000 zł to the bank", {
      params: { pin: PIN },
    });

    await expect.poll(async () => (await world.bankReports()).some((r) => r.ibans.includes(IBAN)), { timeout: 15_000 }).toBe(true);
    const report = (await world.bankReports()).find((r) => r.ibans.includes(IBAN));
    expect(report?.urls).toContain("http://szybki-przelew.scam");
    expect(routed.status).toBe("scam");
    expect((await world.outbox()).items.filter((i) => i.to === scam.fromAddress)).toHaveLength(0);
  });
});
