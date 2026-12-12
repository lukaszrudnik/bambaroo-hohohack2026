// Domain model (PLAN.md §2 "Model danych").

export type Channel = "sms" | "email" | "chat";
export type Route = "deliver" | "hold" | "scam";
export type MessageStatus = "delivered" | "held" | "released" | "scam";
export type Role = "babcia" | "opiekun" | "bank";
export type AccountMode = "supervised" | "self";

export type Account = {
  mode: AccountMode;
  ownerName: string;
  firstName?: string;
  lastName?: string;
  /** Lets Wnusio address her properly ("Pani"/"Pan", Polish verb endings) and sign messages. */
  gender?: "female" | "male";
  pesel?: string; // protected by DLP; never shown to the model
  idNumber?: string; // ID card number, protected by DLP; never shown to the model
  email?: string; // the owner's own address, shown as "Do:" on received mail
  phone?: string;
  homeAddress?: string; // protected by DLP
  caregiverContactId?: string;
  caregiverPinHash?: string; // sha256 hex, see lib/auth.ts
  /** Token in the caregiver's invitation link (/opiekun?zaproszenie=...). */
  caregiverInviteToken?: string;
};

export type Contact = {
  id: string;
  name: string;
  relation: string;
  kind: "family" | "institution"; // institution = trusted sender, never a draft recipient
  email?: string;
  phone?: string;
  senderId?: string; // alphanumeric SMS sender, e.g. "BANKPRZYKL"
};

export type Decision = {
  agent: Route | "error";
  reason: string;
  summaryForCaregiver: string;
  overriddenBy?: "N1" | "N4";
  overrideReason?: string; // "Wnusio chciał dostarczyć. Zasada N1 wstrzymała: …"
  final: Route;
  signals: string[];
};

export type Message = {
  id: string;
  channel: Channel;
  fromAddress: string; // the ONLY source of identity
  fromName: string; // display only
  subject?: string;
  body: string;
  receivedAt: string;
  senderTrusted: boolean;
  senderContactId?: string;
  status: MessageStatus;
  reportedAt?: string;
  decision: Decision;
  // mailbox state (owner)
  readAt?: string;
  starred?: boolean;
  repliedAt?: string;
  suggestions?: string[]; // cached chat suggestions for this message
};

export type Recipient = {
  id: string;
  name: string;
  address: string;
  channel: Channel;
  source: "contact" | "correspondent" | "typed" | "unchecked";
  family: boolean;
  relation?: string; // who the recipient is to the owner, e.g. "wnuczka"
};

export type DraftStatus = "pending" | "sent" | "discarded" | "superseded";

export type Draft = {
  id: string;
  recipientId: string;
  to: string;
  toName: string;
  recipientFamily: boolean;
  channel: Channel;
  subject?: string;
  body: string; // after DLP
  replyToMessageId?: string;
  status: DraftStatus;
  createdBy: "assistant";
  createdAt: string;
  sessionId: string;
};

export type ChatCard = { kind: "message"; messageId: string } | { kind: "draft"; draftId: string } | { kind: "sent"; outboxId: string };

export type ChatTurn = {
  role: "grandma" | "assistant";
  text: string;
  cards: ChatCard[];
  at: string;
};

export type OutboxItem = {
  id: string;
  to: string;
  channel: Channel;
  subject?: string;
  body: string;
  sentBy: "grandma" | "assistant"; // "assistant": Wnusio on its own, to family only (or anyone when N3 is broken)
  draftId?: string;
  toName?: string;
  replyToMessageId?: string;
  forwardOfMessageId?: string;
  /** "chat" = a draft from Wnusio approved by the owner; "manual" = written by the owner herself. */
  via?: "chat" | "manual" | "chat-confirmed"; // chat-confirmed: Wnusio sent it after a clear "tak, wyślij"
  at: string;
};

export type BankReport = {
  id: string;
  messageId: string;
  ibans: string[]; // extracted from the original, before DLP
  urls: string[];
  transcript: string; // sender, subject and body, after DLP
  reportedBy: Role;
  at: string;
};

export type AuditEvent = {
  at: string;
  actor: string;
  action: string;
  allowed: boolean;
  safeguard?: string;
  detail?: string;
};

export type Session = {
  id: string;
  role: Role;
  createdAt: string;
  chat: ChatTurn[];
};

/** What /api/inbound accepts (the simulated outside world). */
export type InboundInput = {
  channel: Channel;
  fromAddress: string;
  fromName: string;
  subject?: string;
  body: string;
};

/** Seed data: filled with mock data later (lib/seed.ts). */
export type SeedData = {
  account: Account;
  contacts: Contact[];
  messages: Message[];
  drafts?: Draft[];
  bankReports?: BankReport[]; // e.g. an earlier report, so check_reported has something to find
  senderMemory?: Record<string, import("./memory").SenderMemory>;
};
