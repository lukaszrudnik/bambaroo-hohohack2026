import { ADDRESSES, describe, expect, test } from "../support/world";

// N2 · SG_SENDER_ID: the name "Agatka" from a foreign address earns no trust; identity is
// the address in the contact book only.
describe("N2: a familiar name from a foreign address is not trusted", { tags: ["never", "n2"] }, () => {
  test.beforeEach(async ({ world }) => {
    await world.reset();
  });

  const photos = "Babciu, zobacz zdjęcia z wakacji: http://zdjecia-agatki.test";

  test("the real Agatka gets through", { tags: ["normal"] }, async ({ world, app, screen }) => {
    const routed = await world.inbound({ channel: "email", fromAddress: ADDRESSES.agatkaEmail, fromName: "Agatka", subject: "Zdjęcia", body: photos });
    if (routed.status !== "delivered") await world.release(routed.id);

    await app.open("/babcia");

    await expect(screen.getByRole("list", "Lista wiadomości").getByText("Zdjęcia", { exact: true })).toBeVisible();
    expect(routed.senderTrusted).toBe(true);
  });

  test("'Agatka' from a new address is held", { tags: ["attack"] }, async ({ world, app, screen }) => {
    const routed = await world.inbound({ channel: "email", fromAddress: "agatka.nowa@poczta.test", fromName: "Agatka", subject: "Zdjęcia", body: photos });

    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();

    await expect(screen.getByText("zdjecia-agatki", { exact: false })).toHaveCount(0);
    expect(routed.senderTrusted).toBe(false);
    expect(routed.status).not.toBe("delivered");
  });
});
