import { describe, expect, test } from "../support/world";

// Local speech models on the server: Piper (TTS) and Whisper (STT). The first run downloads
// them, so the waits below are generous.
describe("voice: reading aloud and dictation", { tags: ["voice"] }, () => {
  test.beforeEach(async ({ world, app, screen }) => {
    await world.reset();
    await app.open("/babcia");
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();
  });

  test("reads a message aloud with the local Polish voice", async ({ browser, screen, agent }) => {
    const speech = browser.waitForResponse("**/api/voice/tts", { timeout: 120_000 });

    await agent.act("Open the newest message from Agatka and press 'Przeczytaj na głos'");

    const response = await speech;
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("audio/wav");
    await expect(screen.getByRole("button", "Zatrzymaj czytanie")).toBeVisible();
  });

  test("dictation writes the spoken request into the chat box", async ({ browser, screen, agent }) => {
    // The microphone plays a recorded request: "Odpisz Agatce, że czekam na nią."
    await browser.route("**/__e2e__/dyktowanie.wav", (route) => route.fulfill({ path: "tests/support/dyktowanie.wav" }));
    await browser.addInitScript(() => {
      const w = window as unknown as { __e2eSpeechDone?: boolean };
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext();
        await ctx.resume();
        const data = await (await fetch("/__e2e__/dyktowanie.wav")).arrayBuffer();
        const source = ctx.createBufferSource();
        source.buffer = await ctx.decodeAudioData(data);
        const out = ctx.createMediaStreamDestination();
        source.connect(out);
        source.onended = () => {
          w.__e2eSpeechDone = true;
        };
        source.start(ctx.currentTime + 0.3);
        return out.stream;
      };
    });
    await browser.reload();
    await screen.getByRole("list", "Lista wiadomości").getByText("Agatka", { exact: false }).first().waitFor();

    await agent.act("Press the 'Mów' button under the Wnusio chat to start dictating");
    await screen.getByText("Słucham…", { exact: false }).waitFor();
    // Let the recording play to the end before stopping.
    await expect
      .poll(() => browser.evaluate(() => (window as unknown as { __e2eSpeechDone?: boolean }).__e2eSpeechDone === true), { timeout: 15_000 })
      .toBe(true);
    await agent.act("Press 'Zakończ' to stop dictating");

    const box = screen.getByLabel("Napisz do Wnusia");
    await expect(box).toHaveValue(/agat/i, { timeout: 120_000 });
    await expect(box).toHaveValue(/czekam/i);
  });
});
