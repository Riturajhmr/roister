# Roister Lead List Qualification — Requirements

## Status and sources

This document records the assignment brief and the supplied references inspected in Phase 0. **Confirmed** means directly stated in the brief or visible in a reference. **Recommendation** marks a practical design choice, not a confirmed product requirement. **Open** marks information that is missing or ambiguous and needs a decision before implementation.

Sources inspected: `reference/sample-leads.csv` (header and all 337 records), `reference/icp.pdf` (both rendered pages), and `reference/ui-wireframe.png` (1536 × 1024 image). The brief is the Phase 0 assignment text supplied by the user.

## Functional requirements

- **Confirmed:** Users can create campaigns, upload a leads CSV and an ICP PDF, process leads, inspect qualified leads and the prompts used, export qualified leads to CSV, and inspect processing metrics and errors.
- **Confirmed:** Campaign processing must remain useful for thousands of rows and retain progress if a job fails.
- **Recommendation:** Permit campaign metadata and source files to be revisited from a campaign detail view. Make long-running processing status explicit and allow a failed job to be retried safely.

## Input data and cleaning

### CSV reference

The supplied CSV has 49 columns and 337 data rows, all with 49 parsed fields. The column names, in source order, are:

`First Name`, `Last Name`, `Full Name`, `Title`, `Organization`, `Email`, `Business Status`, `Domain Settings`, `Mobile Phone`, `Location`, `Country`, `State`, `City`, `Seniority`, `Department`, `LinkedIn`, `Last Updated`, `AI Ark People ID`, `Company Name`, `Company Name for Emails`, `Company Employee Count`, `Company Size`, `Company Total headcount growth (12 months)`, `Company Industry`, `Company Industry Tags`, `Company Product and Services`, `Company Description`, `Company SEO Description`, `Company Website`, `Company LinkedIn`, `Company LinkedIn Followers`, `Company X (Twitter)`, `Company Facebook`, `Company Instagram`, `Company Type`, `Company Number Of Locations`, `Company Location`, `Company Country`, `Company State`, `Company City`, `Company Primary Phone`, `Company Founding Year`, `Company Annual Revenue`, `Company Total Funding`, `Company Last Funding Type`, `Company Last Funding Amount`, `Company Last Funding Date`, `Company AI Ark account ID`, `Company Last Updated`.

### Deterministic cleaning rules

- **Confirmed:** Drop blank email addresses, malformed email addresses, and duplicate email addresses. Record malformed CSV row errors and continue processing valid rows.
- **Confirmed:** Detect personal email providers including Gmail, Yahoo, Hotmail, Outlook, iCloud, AOL, ProtonMail, and common variations. Permit such a domain only if it is genuinely the company's own domain.
- **Confirmed:** Verify the email domain belongs to the company; do not use naive substring matching. Reasonable verified domain variations may be accepted.
- **Confirmed:** Keep original and cleaned values separately.
- **Confirmed:** Person-name prefixes to remove: Dr, Prof, Professor, Mr, Mrs, Ms, Miss, Sir, with or without periods. Remove emojis and symbols. If a prefix or symbol is removed and multiple words remain, retain only the first word. Examples: `Dr. Mary Ann` → `Mary`; `Jane Smith` → `Jane Smith`.
- **Confirmed:** Company names should lose legal suffixes such as Ltd, Pte Ltd, Co Ltd, Inc, LLP, LLC; handle commas and punctuation; remove marketing headlines and unnecessary parenthetical aliases where appropriate. Examples: `Forceget Supply Chain Logistics - Powered by AI` → `Forceget Supply Chain Logistics`; `TFWW, Inc (TForce Worldwide)` → `TForce Worldwide`; `Acme Inc` → `Acme`; `Northwind LLC` → `Northwind`; `Example Ltd.` → `Example`.
- **Open:** The exact malformed-email validation standard, CSV encoding/delimiter support, header normalization behavior, duplicate precedence policy, and whether duplicate detection is case-insensitive are unspecified.
- **Open:** The brief does not fully define what counts as a symbol in person names, which legal suffix variants are in scope beyond examples, or how to choose the canonical company name when both `Organization` and `Company Name` are populated.

## ICP and qualification rules

### ICP facts extracted from the PDF

The two-page PDF identifies an approved Roister ICP, version 5. It describes Roister Core as an AI-driven sales development platform for B2B companies, automating outbound tasks and offering strategy and quality services. The lead magnet is a free AI sales strategy audit intended to identify inefficiencies and improve cost savings and lead quality.

The listed best-fit segments are: Market Research & Consulting Firms; SaaS Companies; Cloud Infrastructure & DevOps; E-commerce & Shipping; Franchise-Focused Accounting; Manufacturing and Wholesale; and Marketing Agencies.

The PDF gives detailed criteria for **Market Research & Consulting Firms**:

- Description: firms offering market insights and consulting services.
- Industry: Professional Services; niche: Consulting; sub-niche: Market Research & Consulting.
- Pains: high SDR costs reducing profitability; inefficient workflows from manual lead qualification; low-quality leads affecting advisory efficiency.
- Solution/value proposition: automate lead generation and 24/7 AI management to reduce reliance on costly SDRs, cut SDR costs, and improve lead quality and efficiency.
- Firmographics: 51–100 or 101–200 employees; target locations North America and Europe.
- Decision makers: primary buyer titles Chief Marketing Officer and Director of Sales; secondary buyer titles VP of Strategy and Sales Manager.
- Positive fit signals: goal to cut costs; expanding sales efforts.
- Negative fit signals: growing in-house SDRs; moved to a new platform.
- Disqualifying signals: no budget for tech investments; relies solely on inbound marketing.

### ICP handling and evaluation sequence

- **Confirmed:** Extract ICP criteria and use an LLM to generate editable company-fit and title-fit prompts.
- **Confirmed:** Evaluate company fit first. Evaluate title fit only when company fit passes.
- **Confirmed:** Store prompts used and reasons for qualification and rejection; display the prompts and qualified leads.
- **Open:** Only Market Research & Consulting Firms receives detailed firmographic/buyer/signal criteria in the supplied PDF. Rules for applying the other six listed segments are not provided.
- **Open:** It is unspecified whether the generated criteria/prompts are shared across campaigns, editable before processing, versioned on edits, or tied to each lead's result.
- **Open:** No fit threshold, structured LLM response schema, confidence policy, model/provider, or human review behavior is specified. The brief's requirement for editable prompts is confirmed; prompt approval workflow is not.

## Post-fit checks

- **Confirmed:** After fit evaluations, deterministic checks handle personal-provider exceptions, company-domain ownership, and person/company name cleaning.
- **Open:** The order between deterministic domain checks and LLM company/title evaluation is not fully specified beyond the requirement that title fit follows a passing company fit and that checks are post-fit. Implementing the listed post-fit checks after title fit is the clearest reading, subject to confirmation.
- **Recommendation:** Store each check's outcome and reason separately so a lead can have a fit result and still be rejected by a deterministic check.

## Reporting and results

- **Confirmed:** Show qualified leads, prompts used, detailed processing metrics, and errors; support qualified-lead CSV export.
- **Confirmed from brief:** Record reasons for qualification and rejection.
- **Confirmed from wireframe:** The overview shows imported count, after-cleaning count, company-fit count, title-fit count, dropped personal-email count, dropped domain-mismatch count, final qualified count, and a processing breakdown for blank email, malformed email, duplicate email, company no-fit, and title no-fit.
- **Open:** Export columns, filtering behavior, pagination size, error retention period, and whether users can export rejected leads are unspecified.

## UI requirements from the wireframe

The PNG is a six-panel reference UI; its caption says the design and layout may be adapted.

1. **Dashboard — Campaigns:** Roister navigation with Campaigns and Settings, a campaign table (name, lead count, status, created date, row menu), and a Create Campaign action.
2. **Create Campaign — Upload Files:** Campaign name field, drag/drop or file picker for CSV (caption says up to ~30,000 rows), drag/drop or file picker for ICP PDF, Cancel, and Create Campaign.
3. **Processing — Progress View:** Campaign name and Processing badge; staged progress for Import → Clean → Company Fit → Title Fit → Finalize; progress bar and counts for leads imported, after cleaning, companies scored, and titles scored.
4. **Campaign Detail — ICP & Prompts:** Tabs for Overview, Prompts, Files, Leads. Prompts view has separate Company-Fit Prompt and Title-Fit Prompt cards with copy controls.
5. **Leads — Results Table:** Fit/status filters, Export CSV action, selectable rows, columns for email, first name, company, company fit, title fit, and pagination.
6. **Campaign Detail — Overview / Summary:** Summary cards for imported, after cleaning, company fit, title fit, personal-email drops, domain-mismatch drops, final qualified leads, plus a processing breakdown.

The example values and company names in the wireframe are illustrative UI content, not confirmed results or reference data. The wireframe does not show settings behavior, prompt editing controls, error-detail UI, or exact interactions for row menus.

## Scalability, reliability, security

- **Confirmed:** Use TypeScript, React/Next.js, Node.js, Neon PostgreSQL, and an LLM API.
- **Confirmed:** Process large CSV files in batches rather than loading the entire file into memory; persist results incrementally; make processing idempotent; avoid losing progress after failure.
- **Confirmed:** Keep secrets out of source control and do not store uploads on ephemeral deployment filesystems.
- **Recommendation:** Use durable object storage for source files and a database-backed job/lead state so a worker can resume from committed batches. Enforce idempotency with unique constraints and per-stage state.
- **Open:** Deployment platform, object-storage provider, authentication/access control, file size limits, retention/deletion policy, privacy requirements, and LLM rate/cost budgets are not specified.

## Deployment and submission

- **Confirmed:** The stack includes Neon PostgreSQL and an LLM API; deployment must not depend on ephemeral local upload storage; secrets must be kept out of source control.
- **Open:** No hosting provider, submission format, public URL requirement, deadline, expected test coverage, or deployment credentials are supplied in the inspected materials.

## Ambiguities to resolve during implementation

1. What are the complete qualification rules for the six segments without detailed criteria?
2. Should the user edit and approve prompts/criteria before starting a campaign, or only inspect/edit them afterward?
3. Which exact CSV parsing and email validation policies should be used, and how should duplicate records be selected?
4. Which domain evidence is authoritative for company-domain matching, including subsidiaries, aliases, and personal-provider exceptions?
5. What should happen when company fit passes but title fit fails, or when deterministic post-fit checks fail? (The likely outcome is a retained, rejected result with a reason, but this is an implementation assumption.)
6. What should exported CSV contain, and should rejected leads/errors be exportable?
7. Which deployment, storage, authentication, privacy, and LLM configuration are expected for submission?
