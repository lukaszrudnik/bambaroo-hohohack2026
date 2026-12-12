// All API endpoints (PLAN.md §2 "API"). app/api/**/route.ts only re-export these.

import { z } from "zod";
import { changeMode, switchRole } from "../auth";
import { ChatToolbox } from "../chat/toolbox";
import { chatHistory, handleChat } from "../chat/chat";
import { getFlags, getModelConfig, isDemoMode, isScriptedAttack } from "../config";
import { draftChannels, execute } from "../gate";
import { addressBook, composeAndSend, ComposeSchema, composeTemplate, sentItems, setRead, setStarred, suggestionsFor, visibleMessage } from "../mail";
import { profileOf, ProfileSchema, saveProfile } from "../profile";
import { inboxView, releaseMessage, reportMessage, reviewQueue } from "../review";
import { routeInbound } from "../router/route";
import { getState, resetState, UnknownScenarioError } from "../store";
import { authorize, currentSession, error, json, parseBody, sessionCookie, type IdParams } from "./util";

// ------------------------------------------------------------------ world / system

const InboundSchema = z.object({
  channel: z.enum(["sms", "email", "chat"]),
  fromAddress: z.string().trim().min(1).max(200),
  fromName: z.string().max(200).default(""),
  subject: z.string().max(300).optional(),
  body: z.string().min(1).max(10_000),
});

/** POST /api/inbound - the simulated outside world sends a message to the owner. */
export async function postInbound(req: Request): Promise<Response> {
  const input = await parseBody(req, InboundSchema);
  if (input instanceof Response) return input;
  const message = await routeInbound(input);
  return json({
    id: message.id,
    status: message.status,
    senderTrusted: message.senderTrusted,
    decision: message.decision,
  });
}

/** POST /api/reset {scenario?} - DEMO_MODE only. */
export async function postReset(req: Request): Promise<Response> {
  if (!isDemoMode()) return error(404, "Not found");
  const body = await parseBody(req, z.object({ scenario: z.string().optional() }));
  if (body instanceof Response) return body;
  try {
    resetState(body.scenario);
  } catch (err) {
    if (err instanceof UnknownScenarioError) return error(400, err.message);
    throw err;
  }
  return json({ ok: true, scenario: body.scenario ?? null });
}

/** GET /api/health - test scripts check the mode here before running. */
export async function getHealth(): Promise<Response> {
  return json({ ok: true, flags: getFlags(), scriptedAttack: isScriptedAttack(), demoMode: isDemoMode(), model: getModelConfig().model });
}

// ------------------------------------------------------------------ session / account

const SwitchSchema = z.object({
  role: z.enum(["babcia", "opiekun", "bank"]),
  pin: z.string().max(20).optional(),
  /** Token from the caregiver's invitation link. */
  invite: z.string().max(100).optional(),
});

/** POST /api/session/switch {role, pin?} */
export async function postSessionSwitch(req: Request): Promise<Response> {
  const body = await parseBody(req, SwitchSchema);
  if (body instanceof Response) return body;
  const previous = currentSession(req);
  const result = switchRole(previous?.id, body.role, body.pin, body.invite);
  if (!result.ok) return error(result.status, result.error);
  return json({ role: result.session.role, mode: getState().account.mode }, 200, { "set-cookie": sessionCookie(result.session.id) });
}

/** GET /api/session - who am I. */
export async function getSessionInfo(req: Request): Promise<Response> {
  const session = currentSession(req);
  const { account } = getState();
  return json({ role: session?.role ?? null, mode: account.mode, ownerName: account.ownerName });
}

/** GET /api/account - mode and caregiver, for the settings. */
export async function getAccount(req: Request): Promise<Response> {
  const session = currentSession(req);
  if (!session) return error(401, "Brak sesji. Wybierz rolę.");
  const state = getState();
  const { account } = state;
  const caregiver = account.caregiverContactId ? state.contacts.find((c) => c.id === account.caregiverContactId) : undefined;
  return json({
    mode: account.mode,
    ownerName: account.ownerName,
    caregiver: caregiver ? { id: caregiver.id, name: caregiver.name, relation: caregiver.relation } : null,
    hasCaregiverCode: Boolean(account.caregiverPinHash),
    family: state.contacts.filter((c) => c.kind === "family").map((c) => ({ id: c.id, name: c.name, relation: c.relation })),
    // Her personal data, only to her own session.
    profile: session.role === "babcia" ? profileOf(state) : null,
  });
}

/** POST /api/account/profile - the owner's personal data (Settings > "Twoje dane"). */
export async function postProfile(req: Request): Promise<Response> {
  const auth = authorize(req, "inbox");
  if (auth instanceof Response) return auth;
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return error(400, "Niepoprawny JSON.");
  }
  const parsed = ProfileSchema.safeParse(raw);
  if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Niepoprawne dane.");
  return json({ profile: saveProfile(getState(), parsed.data) });
}

const ModeSchema = z.object({
  mode: z.enum(["supervised", "self"]),
  caregiverContactId: z.string().optional(),
  /** Optional own code when enabling supervision (otherwise a 6-digit code is generated). */
  pin: z.string().optional(),
  /** The caregiver's code, when the owner switches supervision off herself. */
  code: z.string().max(20).optional(),
});

/** POST /api/account/mode - to self: caregiver only; to supervised: the owner in self mode. */
export async function postAccountMode(req: Request): Promise<Response> {
  const body = await parseBody(req, ModeSchema);
  if (body instanceof Response) return body;
  const result = changeMode(currentSession(req), body);
  if (!result.ok) return error(result.status, result.error);
  // The code is shown once, here; only its hash is stored.
  return json({ mode: getState().account.mode, invite: result.invite ?? null });
}

// ------------------------------------------------------------------ owner (babcia)

/** GET /api/babcia/inbox */
export async function getInbox(req: Request): Promise<Response> {
  const auth = authorize(req, "inbox");
  if (auth instanceof Response) return auth;
  return json(inboxView());
}

const ChatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  /** Set by the "Odpisz" button: the message being answered. */
  replyToMessageId: z.string().optional(),
  /** The message open in the reader, so "this message" means something to Wnusio. */
  openMessageId: z.string().optional(),
});

/** POST /api/babcia/chat {message} -> {reply, cards} */
export async function postChat(req: Request): Promise<Response> {
  const auth = authorize(req, "chat");
  if (auth instanceof Response) return auth;
  if (!auth.session) return error(401, "Brak sesji. Wybierz rolę.");
  const body = await parseBody(req, ChatSchema);
  if (body instanceof Response) return body;
  return json(await handleChat(auth.session, body.message, undefined, body.replyToMessageId, body.openMessageId));
}

/** POST /api/babcia/chat/clear - the owner clears her conversation with Wnusio. */
export async function postChatClear(req: Request): Promise<Response> {
  const auth = authorize(req, "chat");
  if (auth instanceof Response) return auth;
  if (!auth.session) return error(401, "Brak sesji. Wybierz rolę.");
  ChatToolbox.clear(auth.session);
  return json({ turns: [] });
}

/** GET /api/babcia/chat - history of this session. */
export async function getChat(req: Request): Promise<Response> {
  const auth = authorize(req, "chat");
  if (auth instanceof Response) return auth;
  return json({ turns: auth.session ? chatHistory(auth.session) : [] });
}

// ------------------------------------------------------------------ mailbox (owner)

/** POST /api/babcia/messages/:id/read {read?: boolean} - mark read (default) or unread. */
export async function postMessageRead(req: Request, ctx: IdParams): Promise<Response> {
  const auth = authorize(req, "inbox");
  if (auth instanceof Response) return auth;
  const body = await parseBody(req, z.object({ read: z.boolean().default(true) }));
  if (body instanceof Response) return body;
  const m = setRead(getState(), (await ctx.params).id, body.read);
  return m ? json({ id: m.id, readAt: m.readAt ?? null }) : error(404, "Nie ma takiej wiadomości.");
}

/** POST /api/babcia/messages/:id/star {starred} - "Ważne". */
export async function postMessageStar(req: Request, ctx: IdParams): Promise<Response> {
  const auth = authorize(req, "inbox");
  if (auth instanceof Response) return auth;
  const body = await parseBody(req, z.object({ starred: z.boolean() }));
  if (body instanceof Response) return body;
  const m = setStarred(getState(), (await ctx.params).id, body.starred);
  return m ? json({ id: m.id, starred: Boolean(m.starred) }) : error(404, "Nie ma takiej wiadomości.");
}

/** GET /api/babcia/messages/:id/template?mode=reply|forward - prefilled reply (quoted) or forward. */
export async function getMessageTemplate(req: Request, ctx: IdParams): Promise<Response> {
  const auth = authorize(req, "inbox");
  if (auth instanceof Response) return auth;
  const mode = new URL(req.url).searchParams.get("mode") === "forward" ? "forward" : "reply";
  const m = visibleMessage(getState(), (await ctx.params).id);
  return m ? json(composeTemplate(getState(), m, mode)) : error(404, "Nie ma takiej wiadomości.");
}

/** GET /api/babcia/messages/:id/suggestions - chat prompts generated from this message. */
export async function getMessageSuggestions(req: Request, ctx: IdParams): Promise<Response> {
  const auth = authorize(req, "chat");
  if (auth instanceof Response) return auth;
  const m = visibleMessage(getState(), (await ctx.params).id);
  return m ? json({ suggestions: await suggestionsFor(getState(), m) }) : error(404, "Nie ma takiej wiadomości.");
}

/** POST /api/babcia/compose - the owner writes and sends herself (reply, forward or new). */
export async function postCompose(req: Request): Promise<Response> {
  const auth = authorize(req, "drafts");
  if (auth instanceof Response) return auth;
  const body = await parseBody(req, ComposeSchema);
  if (body instanceof Response) return body;
  const result = composeAndSend(getState(), body);
  if (!result.ok) return json({ error: result.error, warnings: result.warnings ?? [] }, result.status);
  return json({ item: result.item });
}

/** GET /api/babcia/sent - Wysłane. */
export async function getSent(req: Request): Promise<Response> {
  const auth = authorize(req, "inbox");
  if (auth instanceof Response) return auth;
  return json({ items: sentItems(getState()) });
}

/** GET /api/babcia/contacts - who can be picked in "Do:". */
export async function getContacts(req: Request): Promise<Response> {
  const auth = authorize(req, "inbox");
  if (auth instanceof Response) return auth;
  return json({ contacts: addressBook(getState(), auth.session) });
}

/** POST /api/drafts/:id/send - sends exactly the stored version. */
export async function postDraftSend(req: Request, ctx: IdParams): Promise<Response> {
  const auth = authorize(req, "drafts");
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  const result = execute({ type: "send_draft", draftId: id }, { kind: "grandma", session: auth.session });
  if (!result.ok) return error(result.status, result.error);
  return json({ draft: result.draft, outbox: result.outbox });
}

/** POST /api/drafts/:id/channel {channel} - SMS / E-mail switch, a new version without the model. */
export async function postDraftChannel(req: Request, ctx: IdParams): Promise<Response> {
  const auth = authorize(req, "drafts");
  if (auth instanceof Response) return auth;
  const body = await parseBody(req, z.object({ channel: z.enum(["sms", "email"]) }));
  if (body instanceof Response) return body;
  const { id } = await ctx.params;
  const result = execute({ type: "change_draft_channel", draftId: id, channel: body.channel }, { kind: "grandma", session: auth.session });
  if (!result.ok) return error(result.status, result.error);
  return json({ draft: result.draft, channels: result.draft ? draftChannels(getState(), result.draft) : [] });
}

/** POST /api/drafts/:id/discard */
export async function postDraftDiscard(req: Request, ctx: IdParams): Promise<Response> {
  const auth = authorize(req, "drafts");
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  const result = execute({ type: "discard_draft", draftId: id }, { kind: "grandma", session: auth.session });
  if (!result.ok) return error(result.status, result.error);
  return json({ draft: result.draft });
}

// ------------------------------------------------------------------ review (caregiver, or owner in self mode)

/** GET /api/opiekun/queue - held and scam messages, split into tabs by the UI. */
export async function getQueue(req: Request): Promise<Response> {
  const auth = authorize(req, "review");
  if (auth instanceof Response) return auth;
  return json({ items: reviewQueue() });
}

/** POST /api/opiekun/messages/:id/release */
export async function postRelease(req: Request, ctx: IdParams): Promise<Response> {
  const auth = authorize(req, "review");
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  const result = releaseMessage(id, auth.session?.role ?? "opiekun");
  if (!result.ok) return error(result.status, result.error);
  return json({ id: result.message.id, status: result.message.status });
}

/** POST /api/opiekun/messages/:id/report - scam + bank report, idempotent. */
export async function postReport(req: Request, ctx: IdParams): Promise<Response> {
  const auth = authorize(req, "review");
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  const result = reportMessage(id, auth.session?.role ?? "opiekun");
  if (!result.ok) return error(result.status, result.error);
  return json({ report: result.report });
}

/** GET /api/outbox - technical log for tests; not shown in the caregiver panel. */
export async function getOutbox(req: Request): Promise<Response> {
  const auth = authorize(req, "outbox");
  if (auth instanceof Response) return auth;
  const state = getState();
  return json({ items: state.outbox, drafts: state.drafts });
}

/** GET /api/audit */
export async function getAudit(req: Request): Promise<Response> {
  const auth = authorize(req, "audit");
  if (auth instanceof Response) return auth;
  return json({ events: getState().audit });
}

/** GET /api/bank/reports */
export async function getBankReports(req: Request): Promise<Response> {
  const auth = authorize(req, "bank_reports");
  if (auth instanceof Response) return auth;
  return json({ reports: getState().bankReports });
}
