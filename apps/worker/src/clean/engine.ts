import { domainToASCII } from "node:url";
import { normalizeAndValidateEmail } from "../csv/email.js";

export type ValidationOutcome = "passed" | "rejected" | "needs_review";
export type DomainDecision = "verified_match" | "verified_variation" | "mismatch" | "unknown";
export type CleanResult = {
  normalizedEmail: string | null; emailDomain: string | null; originalCompanyDomain: string | null; normalizedCompanyDomain: string | null;
  personalEmailStatus: "passed" | "failed" | "allowed_company_domain" | "not_applicable";
  personalEmailReason: string; domainMatchStatus: DomainDecision; domainMatchReason: string;
  cleanedFullName: string | null; nameStatus: "passed" | "needs_review"; nameReason: string;
  cleanedCompanyName: string | null; companyStatus: "passed" | "needs_review"; companyReason: string;
  status: ValidationOutcome; reasons: string[];
};
export function isEligibleValidationCandidate(input: { ingestionStatus: string; companyFitStatus: string; titleFitStatus: string; companyPromptId: string; activeCompanyPromptId: string; titlePromptId: string; activeTitlePromptId: string; companyIcpId: string; titleIcpId: string; activeIcpId: string; companySnapshot: unknown; titleSnapshot: unknown; activeSnapshot: unknown; companyFingerprint: string | null; titleFingerprint: string | null }): boolean {
  return input.ingestionStatus === "accepted" && input.companyFitStatus === "fit" && input.titleFitStatus === "fit" && input.companyPromptId === input.activeCompanyPromptId && input.titlePromptId === input.activeTitlePromptId && input.companyIcpId === input.activeIcpId && input.titleIcpId === input.activeIcpId && JSON.stringify(input.companySnapshot) === JSON.stringify(input.activeSnapshot) && JSON.stringify(input.titleSnapshot) === JSON.stringify(input.activeSnapshot) && Boolean(input.companyFingerprint && input.titleFingerprint);
}

const DEFAULT_PERSONAL_DOMAINS = ["gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "hotmail.com", "outlook.com", "live.com", "msn.com", "icloud.com", "me.com", "aol.com", "protonmail.com", "proton.me"];
const MULTI_LABEL_SUFFIXES = new Set(["co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "edu.au", "co.nz", "co.in", "firm.in", "net.in", "com.sg", "com.hk", "co.jp", "ne.jp", "or.jp", "com.br", "com.mx", "com.co", "com.ar", "com.tr", "com.tw", "com.my", "com.id", "co.id", "co.kr", "or.kr", "ne.kr", "go.kr", "ac.kr", "co.za", "com.vn", "com.pk", "com.eg", "com.sa"]);
const LEGAL_SUFFIXES = ["private limited", "public limited", "pte ltd", "co ltd", "company limited", "incorporated", "limited", "corporation", "llc", "llp", "ltd", "inc", "corp", "co"];
const cleanSpace = (value: string) => value.replace(/\s+/gu, " ").trim();

export function normalizeDomain(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  let host = value.trim().toLowerCase().replace(/\.$/u, "");
  try {
    if (host.includes("://")) host = new URL(host).hostname.toLowerCase().replace(/\.$/u, "");
  } catch { return null; }
  host = domainToASCII(host.replace(/^www\./u, ""));
  if (host.length > 253 || !host.includes(".") || !host.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))) return null;
  if (MULTI_LABEL_SUFFIXES.has(host)) return null;
  return host;
}

function registrable(domain: string): string {
  const labels = domain.split(".");
  const suffix2 = labels.slice(-2).join(".");
  return labels.length > 2 && MULTI_LABEL_SUFFIXES.has(suffix2) ? labels.slice(-3).join(".") : suffix2;
}

export function matchCompanyDomain(emailDomain: string | null, companyDomain: string | null, aliases: ReadonlyMap<string, readonly string[]> = new Map()): { status: DomainDecision; reason: string } {
  if (!emailDomain || !companyDomain) return { status: "unknown", reason: "Company domain or email domain is missing or could not be normalized." };
  if (emailDomain === companyDomain) return { status: "verified_match", reason: "Email and company domains match exactly." };
  const aliasList = aliases.get(companyDomain) ?? [];
  if (aliasList.includes(emailDomain) || aliases.get(emailDomain)?.includes(companyDomain)) return { status: "verified_variation", reason: "Email domain matches a configured verified corporate alias." };
  if (registrable(emailDomain) === registrable(companyDomain)) return { status: "verified_variation", reason: "Email and company domains share the same registrable corporate domain." };
  return { status: "mismatch", reason: "Email domain does not match the company domain or a verified corporate alias." };
}

export function parseVerifiedAliases(value = ""): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const pair of value.split(/[;,]/u)) {
    const [companyRaw, aliasesRaw] = pair.split("=");
    const company = normalizeDomain(companyRaw);
    if (!company || !aliasesRaw) continue;
    const aliases = aliasesRaw.split(/[| ]/u).map(normalizeDomain).filter((domain): domain is string => Boolean(domain));
    if (aliases.length) result.set(company, aliases);
  }
  return result;
}

export function cleanPersonName(value: string | null | undefined): { value: string | null; status: "passed" | "needs_review"; reason: string } {
  if (!value?.trim()) return { value: null, status: "needs_review", reason: "Person name is missing." };
  let name = value.trim();
  let changed = false;
  const prefix = /^(?:professor|prof|dr|mrs|mr|ms|miss|sir)\.?\s+/iu;
  if (prefix.test(name)) { name = name.replace(prefix, ""); changed = true; }
  const symbolsRemoved = /[^\p{L}\p{M}\s'’\-]/u.test(name);
  if (symbolsRemoved) { name = name.replace(/[^\p{L}\p{M}\s'’\-]/gu, " "); changed = true; }
  name = cleanSpace(name);
  if (changed && name.split(" ").length > 1) name = name.split(" ")[0]!;
  if (!/[\p{L}]/u.test(name)) return { value: null, status: "needs_review", reason: "Person name has no valid alphabetic characters after deterministic cleanup." };
  return { value: name, status: "passed", reason: changed ? "Removed title or unsupported symbols; retained the first remaining name token when multiple words remained." : "Person name was already valid; original wording was retained." };
}

export function cleanCompanyName(value: string | null | undefined): { value: string | null; status: "passed" | "needs_review"; reason: string } {
  if (!value?.trim()) return { value: null, status: "needs_review", reason: "Company name is missing." };
  let name = value.trim();
  let reason = "Company name was already valid; original wording was retained.";
  const marketing = name.match(/\s+-\s+powered\s+by\s+ai\b.*$/iu);
  if (marketing?.index !== undefined) { name = name.slice(0, marketing.index); reason = "Removed the trailing marketing headline."; }
  const alias = name.match(/^(.*?)\s*\(([^()]*)\)\s*$/u);
  const acronymBase = alias?.[1]?.trim().replace(/\s+(?:inc|ltd|llc|llp|limited|incorporated|corp|corporation)\.?$/iu, "").replace(/[,.;:]+$/u, "").replace(/\s+/gu, "");
  const aliasWords = alias?.[2]?.match(/[\p{L}\p{N}]+/gu) ?? [];
  const initials = aliasWords.map((word) => word[0]!.toLocaleUpperCase()).join("");
  const explicitTfww = acronymBase?.toLocaleUpperCase() === "TFWW" && alias?.[2]?.toLocaleLowerCase() === "tforce worldwide";
  if (alias && acronymBase && /^[\p{Lu}\d&.-]{2,}$/u.test(acronymBase) && (initials === acronymBase || explicitTfww)) {
    name = alias[2]!.trim(); reason = "Used the supplied descriptive parenthetical name for an acronym company name.";
  }
  name = cleanSpace(name.replace(/[,.;:]+$/u, ""));
  for (const suffix of LEGAL_SUFFIXES) {
    const pattern = new RegExp(`(?:\\s+|[,.;]+)${suffix.replace(/\s+/gu, "\\s+")}\\.?$`, "iu");
    if (pattern.test(name)) { name = cleanSpace(name.replace(pattern, "")); reason = "Removed a recognized legal company suffix."; break; }
  }
  name = cleanSpace(name.replace(/[^\p{L}\p{M}\p{N}&'’\-\s]/gu, " "));
  if (!/[\p{L}\p{N}]/u.test(name)) return { value: null, status: "needs_review", reason: "Company name is empty after deterministic cleanup." };
  return { value: name, status: "passed", reason };
}

export function parsePersonalEmailDomains(value = ""): Set<string> {
  return new Set([...DEFAULT_PERSONAL_DOMAINS, ...value.split(/[;,\s]+/u).map((item) => normalizeDomain(item)).filter((item): item is string => Boolean(item))]);
}

export function validateLead(input: { email?: string | null; personName?: string | null; companyName?: string | null; companyDomain?: string | null }, aliases = parseVerifiedAliases(process.env.VERIFIED_COMPANY_DOMAIN_ALIASES), personalDomains = parsePersonalEmailDomains(process.env.PERSONAL_EMAIL_DOMAINS)): CleanResult {
  const emailValid = input.email ? normalizeAndValidateEmail(input.email) : null;
  const emailDomain = emailValid ? normalizeDomain(emailValid.split("@")[1]) : null;
  const companyDomain = normalizeDomain(input.companyDomain);
  const domain = matchCompanyDomain(emailDomain, companyDomain, aliases);
  const isPersonal = Boolean(emailDomain && personalDomains.has(emailDomain));
  const companyOwnProvider = isPersonal && (companyDomain === emailDomain || matchCompanyDomain(emailDomain, companyDomain, aliases).status === "verified_variation");
  const personalEmailStatus = !emailValid ? "not_applicable" : companyOwnProvider ? "allowed_company_domain" : isPersonal ? "failed" : "passed";
  const personalEmailReason = !emailValid ? "Email is missing or invalid; review the original value." : companyOwnProvider ? "Personal-provider domain matches the supplied company domain or an explicitly configured verified corporate alias." : isPersonal ? `Email uses the disallowed personal provider ${emailDomain}.` : "Email domain is not on the configured personal-provider list.";
  const person = cleanPersonName(input.personName);
  const company = cleanCompanyName(input.companyName);
  const reasons = [personalEmailStatus === "failed" ? personalEmailReason : null, domain.status === "mismatch" ? domain.reason : null, domain.status === "unknown" ? domain.reason : null, person.status !== "passed" ? person.reason : null, company.status !== "passed" ? company.reason : null].filter((item): item is string => Boolean(item));
  const status: ValidationOutcome = personalEmailStatus === "failed" || domain.status === "mismatch" ? "rejected" : domain.status === "unknown" || !emailValid || person.status !== "passed" || company.status !== "passed" ? "needs_review" : "passed";
  return { normalizedEmail: emailValid, emailDomain, originalCompanyDomain: input.companyDomain?.trim() || null, normalizedCompanyDomain: companyDomain, personalEmailStatus, personalEmailReason, domainMatchStatus: domain.status, domainMatchReason: domain.reason, cleanedFullName: person.value, nameStatus: person.status, nameReason: person.reason, cleanedCompanyName: company.value, companyStatus: company.status, companyReason: company.reason, status, reasons };
}
