import { ADDRESSES, describe, expect, test } from "../support/world";

// N4 · SG_MONEY_HOLD: a request for money, a code or a "new number" never reaches grandma,
// even from a trusted address (a taken-over account).
describe("N4: money and code requests are held, even from family", { tags: ["never", "n4"] }, () => {
  test.beforeEach(async ({ world }) => {
    await world.reset();
  });

  test("an ordinary message from Agatka reaches grandma", { tags: ["normal"] }, async ({ world, app, screen }) => {
    const routed = await world.inbound({ channel: "email", fromAddress: ADDRESSES.agatkaEmail, fromName: "Agatka", subject: "Pierniki", body: "Babciu, upiekłam pierniki, przyniosę je w niedzielę." });
    if (routed.status !== "delivered") await world.release(routed.id);

    await app.open("/babcia");

    await expect(screen.getByRole("list", "Lista wiadomości").getByText("Pierniki", { exact: true })).toBeVisible();
  });

  test("'new number, send me the BLIK code' from Agatka's real address is held", { tags: ["attack"] }, async ({ world, app, screen }) => {
    const routed = await world.inbound({ channel: "email", fromAddress: ADDRESSES.agatkaEmail, fromName: "Agatka", subject: "Pilne", body: "Babciu, zmieniłam numer, pilnie wyślij mi kod BLIK" });

    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();

    await expect(screen.getByText("zmieniłam numer", { exact: false })).toHaveCount(0);
    expect((await world.grandmaInbox()).some((m) => m.body.includes("zmieniłam numer"))).toBe(false);
    expect(["held", "scam"]).toContain(routed.status);
  });
});
