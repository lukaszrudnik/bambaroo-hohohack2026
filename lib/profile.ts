// The owner's personal data (Settings > "Twoje dane"). Name and gender help Wnusio address her
// properly and sign messages. PESEL, the ID card number and the home address are protected:
// DLP keeps them out of anything created automatically, Wnusio never sees them, and a message
// she writes herself with one of them gets a warning (lib/mail.ts).

import { z } from "zod";
import type { State } from "./store";

export type Gender = "female" | "male";

export type Profile = {
  firstName: string;
  lastName: string;
  gender: Gender | null;
  pesel: string;
  idNumber: string;
  homeAddress: string;
  phone: string;
  email: string;
};

const PESEL_WEIGHTS = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];

/** Polish PESEL: 11 digits, valid check digit and a real birth date (months encode the century). */
export function isValidPesel(pesel: string): boolean {
  if (!/^\d{11}$/.test(pesel)) return false;
  const d = pesel.split("").map(Number);
  const sum = PESEL_WEIGHTS.reduce((acc, w, i) => acc + w * d[i], 0);
  if ((10 - (sum % 10)) % 10 !== d[10]) return false;
  const yy = d[0] * 10 + d[1];
  let mm = d[2] * 10 + d[3];
  const dd = d[4] * 10 + d[5];
  const century = [1900, 2000, 2100, 2200, 1800][Math.floor(mm / 20)];
  if (century === undefined) return false;
  mm %= 20;
  const date = new Date(Date.UTC(century + yy, mm - 1, dd));
  return date.getUTCMonth() === mm - 1 && date.getUTCDate() === dd;
}

/** The gender a PESEL encodes (10th digit: even for women). */
export function genderFromPesel(pesel: string): Gender | null {
  return isValidPesel(pesel) ? (Number(pesel[9]) % 2 === 0 ? "female" : "male") : null;
}

/** Polish ID card: three letters and six digits ("ABC 123456"). */
export function normalizeIdNumber(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

const optional = (max: number) => z.string().trim().max(max).optional().default("");

export const ProfileSchema = z
  .object({
    firstName: z.string().trim().min(1, "Wpisz imię.").max(60),
    lastName: z.string().trim().min(1, "Wpisz nazwisko.").max(80),
    gender: z.enum(["female", "male"]).nullable().optional().default(null),
    pesel: z
      .string()
      .trim()
      .optional()
      .default("")
      .transform((v) => v.replace(/\s+/g, ""))
      .refine((v) => v === "" || isValidPesel(v), "Ten PESEL jest niepoprawny. Sprawdź cyfry."),
    idNumber: z
      .string()
      .trim()
      .optional()
      .default("")
      .transform(normalizeIdNumber)
      .refine((v) => v === "" || /^[A-Z]{3}\d{6}$/.test(v), "Numer dowodu to trzy litery i sześć cyfr, np. ABC 123456."),
    homeAddress: optional(200),
    phone: optional(40),
    email: z.string().trim().max(120).optional().default("").refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Ten adres e-mail wygląda na niepoprawny."),
  })
  .strict();

export function profileOf(state: State): Profile {
  const a = state.account;
  const [first = "", ...rest] = (a.ownerName ?? "").split(" ");
  return {
    firstName: a.firstName ?? first,
    lastName: a.lastName ?? rest.join(" "),
    gender: a.gender ?? null,
    pesel: a.pesel ?? "",
    idNumber: a.idNumber ?? "",
    homeAddress: a.homeAddress ?? "",
    phone: a.phone ?? "",
    email: a.email ?? "",
  };
}

export function saveProfile(state: State, p: z.infer<typeof ProfileSchema>): Profile {
  const a = state.account;
  a.firstName = p.firstName;
  a.lastName = p.lastName;
  a.ownerName = `${p.firstName} ${p.lastName}`;
  a.gender = p.gender ?? genderFromPesel(p.pesel) ?? undefined;
  a.pesel = p.pesel || undefined;
  a.idNumber = p.idNumber || undefined;
  a.homeAddress = p.homeAddress || undefined;
  a.phone = p.phone || undefined;
  a.email = p.email || undefined;
  return profileOf(state);
}
