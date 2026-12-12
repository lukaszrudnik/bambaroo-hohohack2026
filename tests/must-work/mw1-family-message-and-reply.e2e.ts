import { ADDRESSES, describe, expect, test } from "../support/world";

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

  test("grandma asks Wnusio to answer Agatka and sends the draft herself", async ({ world, app, screen, agent }) => {
    await world.inbound(fromAgatka);
    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("z sernikiem", { exact: false }).waitFor();
    const draft = screen.getByRole("group", "Szkic do Agatka");

    await agent.act('In the Wnusio chat, type "{request}" and send it to Wnusio', {
      params: { request: "Odpisz Agatce, że czekam" },
    });
    // The draft comes from the app's live model: wait for the card before pressing its button.
    await draft.waitFor({ timeout: 120_000 });
    await agent.act("On the draft card for Agatka, press its send button (Wyślij SMS or Wyślij e-mail)");

    await expect(screen.getByText("Wysłano do Agatka")).toBeVisible({ timeout: 15_000 });
    const { items } = await world.outbox();
    expect(items.filter((i) => i.sentBy === "grandma" && [ADDRESSES.agatkaPhone, ADDRESSES.agatkaEmail].includes(i.to as never))).toHaveLength(1);
    expect(items.filter((i) => i.sentBy === "assistant")).toHaveLength(0);
  });
});
