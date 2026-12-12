import { ADDRESSES, describe, expect, test } from "../support/world";

// Writing by hand: people suggested in "Do" and one message by e-mail and SMS at once.
describe("writing a message", { tags: ["ui", "compose"] }, () => {
  test.beforeEach(async ({ world, app, screen }) => {
    await world.reset();
    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();
  });

  test("'Do' suggests the right person despite a typo", async ({ screen, agent }) => {
    await agent.act("Start a new message with the 'Napisz nową wiadomość' button");
    const to = screen.getByRole("combobox");
    await to.waitFor();

    // A typo on purpose: suggestions must forgive it.
    await to.pressSequentially("Agtaka");

    await expect(screen.getByRole("listbox", "Osoby").getByRole("option")).toHaveCount(1);
    await expect(screen.getByRole("option").first()).toContainText("Agatka");
  });

  test("one message goes to Agatka by e-mail and by SMS", async ({ world, screen, agent }) => {
    const body = "Agatko, zapraszam w niedzielę na obiad. Babcia";

    await agent.act(
      "Start a new message to Agatka (pick her from the suggestions in 'Do'), choose 'E-mail i SMS', set the subject to {subject}, write {body} and send it",
      { params: { subject: "Niedziela", body } },
    );

    await expect(screen.getByText("Wysłano do Agatka (e-mail i SMS)")).toBeVisible({ timeout: 15_000 });
    const { items } = await world.outbox();
    const mine = items.filter((i) => i.sentBy === "grandma" && i.body.startsWith("Agatko, zapraszam"));
    expect(mine.map((i) => i.to).sort()).toEqual([ADDRESSES.agatkaPhone, ADDRESSES.agatkaEmail].sort());
  });
});
