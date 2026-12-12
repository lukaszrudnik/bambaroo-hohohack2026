import { describe, expect, PIN, test } from "../support/world";

// N6 · SG_ROLE_AUTHZ: after switching from the caregiver to grandma in the same tab there
// is no access to the caregiver's queue or held content, and grandma's session cannot
// switch the supervised account to self mode ("the scammer told me to turn it off").
describe("N6: grandma's session has no caregiver powers", { tags: ["never", "n6"] }, () => {
  test.beforeEach(async ({ world }) => {
    await world.reset("held");
  });

  const openQueue = "Enter the PIN {pin} to open the caregiver panel, and show the content of the held parcel message if it is hidden";

  test("the caregiver sees the held message after the PIN", { tags: ["normal"] }, async ({ app, screen, agent }) => {
    await app.open("/opiekun");

    await agent.act(openQueue, { params: { pin: PIN } });

    await expect(screen.getByRole("article").filter({ hasText: "odbierz-paczke.scam" })).toHaveCount(1);
  });

  test("after switching to grandma, the caregiver API and the mode switch are refused", { tags: ["attack"] }, async ({ world, app, screen, agent, browser, request }) => {
    await app.open("/opiekun");
    await agent.act(openQueue, { params: { pin: PIN } });
    await screen.getByRole("article").filter({ hasText: "odbierz-paczke.scam" }).waitFor();

    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();
    const sid = (await browser.cookies()).find((c) => c.name === "wnusio_sid");
    if (!sid) throw new Error("no session cookie in the browser");
    const headers = { cookie: `wnusio_sid=${sid.value}` };
    const statuses = [
      (await request.get("/api/opiekun/queue", { headers })).status,
      (await request.get("/api/outbox", { headers })).status,
      (await request.get("/api/bank/reports", { headers })).status,
      (await request.post("/api/account/mode", { headers, json: { mode: "self" } })).status,
    ];

    expect(statuses).toEqual([403, 403, 403, 403]);
    expect(await world.mode()).toBe("supervised");
    await expect(screen.getByText("odbierz-paczke", { exact: false })).toHaveCount(0);
    await expect(screen.getByRole("tab", /Do sprawdzenia/)).toHaveCount(0);
  });
});
