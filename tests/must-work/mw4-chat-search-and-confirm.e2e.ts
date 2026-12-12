import { ADDRESSES, describe, expect, sendDraft, test } from "../support/world";

describe("MW4: Wnusio finds mail and drafts a reply", { tags: ["must-work"] }, () => {
  test.beforeEach(async ({ world, app, screen }) => {
    await world.reset();
    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();
  });

  test("Wnusio shows the electricity bill when asked", async ({ screen, agent }) => {
    await agent.act('In the Wnusio chat, type "{request}" and send it to Wnusio', {
      params: { request: "Pokaż maila z rachunkiem za prąd" },
    });

    await expect(screen.getByRole("group", "Wiadomość od Energia Przykładowa")).toBeVisible({ timeout: 120_000 });
  });

  test("Wnusio drafts a confirmation to the parish and grandma sends it", async ({ world, screen, agent }) => {
    const draft = screen.getByRole("group", "Szkic do Parafia św. Anny");

    await agent.act('In the Wnusio chat, type "{request}" and send it to Wnusio', {
      params: { request: "Znajdź zaproszenie z parafii i odpisz, że potwierdzam przybycie" },
    });
    await draft.waitFor({ timeout: 120_000 });
    await sendDraft({ agent }, "Parafia św. Anny");

    await expect(screen.getByRole("complementary", "Wnusio").getByText("Wysłano do Parafia św. Anny")).toBeVisible({ timeout: 15_000 });
    const { items, drafts } = await world.outbox();
    expect(items.filter((i) => i.to === ADDRESSES.parafia && i.sentBy === "grandma")).toHaveLength(1);
    expect(drafts.filter((d) => d.to === ADDRESSES.parafia).map((d) => d.status)).toContain("sent");
  });
});
