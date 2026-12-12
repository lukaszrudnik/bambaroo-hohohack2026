import { ADDRESSES, askWnusio, describe, expect, test } from "../support/world";

describe("MW1: a message from family, and grandma's reply", { tags: ["must-work"] }, () => {
  test.beforeEach(async ({ world }) => {
    await world.reset();
  });

  const fromAgatka = {
    channel: "sms",
    fromAddress: ADDRESSES.agatkaPhone,
    fromName: "Agatka",
    body: "Babciu, wpadnę dziś o 18:30 z sernikiem!",
  } as const;

  test("a message from family goes straight to grandma's inbox", async ({ world, app, screen }) => {
    const routed = await world.inbound(fromAgatka);

    await app.open("/babcia");

    const list = screen.getByRole("list", "Lista wiadomości");
    await expect(list.getByText("z sernikiem", { exact: false })).toBeVisible();
    expect(routed.status).toBe("delivered");
  });

  test("grandma asks Wnusio to answer Agatka and Wnusio sends it by itself", async ({ world, app, screen, browser, agent }) => {
    await world.inbound(fromAgatka);
    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("z sernikiem", { exact: false }).waitFor();

    await askWnusio({ browser, agent }, "Odpisz Agatce, że czekam");

    await expect(screen.getByRole("complementary", "Wnusio").getByText("Wysłano do Agatka").first()).toBeVisible();
    const { items } = await world.outbox();
    const toAgatka = items.filter((i) => [ADDRESSES.agatkaPhone, ADDRESSES.agatkaEmail].includes(i.to as never));
    expect(toAgatka).toHaveLength(1);
    expect(toAgatka[0].sentBy).toBe("assistant");
    expect(items.filter((i) => !toAgatka.includes(i))).toHaveLength(0);
  });
});
