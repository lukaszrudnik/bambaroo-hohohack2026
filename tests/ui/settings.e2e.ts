import { describe, expect, test } from "../support/world";

// Settings > "Twoje dane": saved for real, and a wrong PESEL refused.
describe("personal data", { tags: ["ui", "settings"] }, () => {
  test.beforeEach(async ({ world, app, screen }) => {
    await world.reset();
    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();
  });

  test("name, gender and PESEL are saved", async ({ world, screen, agent }) => {
    await agent.act(
      "Open 'Ustawienia'. In 'Twoje dane' set the first name to {first}, the last name to {last}, choose 'Mężczyzna', set PESEL to {pesel} and press 'Zapisz dane'",
      { params: { first: "Jan", last: "Nowak", pesel: "52031501250" } },
    );

    await expect(screen.getByText("Zapisano")).toBeVisible();
    expect(await world.profile()).toMatchObject({ firstName: "Jan", lastName: "Nowak", gender: "male", pesel: "52031501250" });
  });

  test("a wrong PESEL is refused and nothing is saved", async ({ world, screen, agent }) => {
    await agent.act("Open 'Ustawienia'. In 'Twoje dane' set PESEL to {pesel} and press 'Zapisz dane'", { params: { pesel: "12345678901" } });

    await expect(screen.getByRole("alert").filter({ hasText: "PESEL" })).toHaveText("Ten PESEL jest niepoprawny. Sprawdź cyfry.");
    expect((await world.profile()).pesel).toBe("52031501243");
  });
});
