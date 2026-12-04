import { domainToASCII } from "node:url";

/** Practical RFC 5322 subset: avoids whitespace/control characters without rejecting common quoted/local-part characters. */
export function normalizeAndValidateEmail(value: string): string | null {
  const email = value.trim();
  if (!email || email.length > 254) return null;
  const at = email.lastIndexOf("@");
  if (at < 1 || at !== email.indexOf("@") || at > 64 || at === email.length - 1) return null;
  const local = email.slice(0, at);
  const domain = domainToASCII(email.slice(at + 1));
  if (!domain || /\s/.test(domain)) return null;
  if (local.startsWith('"') && local.endsWith('"')) {
    const inner = local.slice(1, -1);
    for (let index = 0; index < inner.length; index += 1) {
      const code = inner.charCodeAt(index);
      if (code < 32 || code > 126) return null;
      if (inner[index] === "\\") { index += 1; const escapedCode = inner.charCodeAt(index); if (index >= inner.length || escapedCode < 32 || escapedCode > 126) return null; }
      else if (inner[index] === '"') return null;
    }
  } else if (/\s/.test(local) || local.startsWith(".") || local.endsWith(".") || local.includes("..") || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return null;
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some((label) => label.length < 1 || label.length > 63 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label))) return null;
  return `${local.toLowerCase()}@${domain.toLowerCase()}`;
}
