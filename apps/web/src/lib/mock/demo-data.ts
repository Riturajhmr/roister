import type { CampaignStatus } from "@roister/shared";

export interface CampaignSummary {
  id: string;
  name: string;
  leadCount: number;
  status: CampaignStatus;
  createdAt: string;
}

export interface DemoLead {
  id: string;
  email: string;
  firstName: string;
  company: string;
  companyFit: "fit" | "no_fit" | "—";
  titleFit: "fit" | "no_fit" | "—";
  finalStatus: "qualified" | "rejected";
}

export const demoCampaign: CampaignSummary = {
  id: "demo-honeybadger",
  name: "Honeybadger – Tech Companies",
  leadCount: 12_430,
  status: "processing",
  createdAt: "Dec 02, 2026",
};

export const demoCampaigns: CampaignSummary[] = [
  demoCampaign,
  { id: "demo-uq", name: "UQ – Higher Ed", leadCount: 8_215, status: "failed", createdAt: "Nov 28, 2026" },
];

export const demoMetrics = {
  imported: 12_430,
  afterCleaning: 11_902,
  companyFit: 8_764,
  titleFit: 6_921,
  personalEmailDrops: 432,
  domainMismatchDrops: 519,
  qualified: 5_970,
  processingBreakdown: [
    { label: "Blank emails dropped", value: 284 },
    { label: "Malformed emails dropped", value: 71 },
    { label: "Duplicate emails dropped", value: 173 },
    { label: "Company no fit", value: 3_138 },
    { label: "Title no fit", value: 1_843 },
  ],
};

export const demoLeads: DemoLead[] = [
  { id: "lead-1", email: "john@acme.com", firstName: "John", company: "Acme", companyFit: "fit", titleFit: "fit", finalStatus: "qualified" },
  { id: "lead-2", email: "sara@northwind.io", firstName: "Sara", company: "Northwind", companyFit: "fit", titleFit: "fit", finalStatus: "qualified" },
  { id: "lead-3", email: "lee@otherco.com", firstName: "Lee", company: "OtherCo", companyFit: "no_fit", titleFit: "—", finalStatus: "rejected" },
  { id: "lead-4", email: "jane@gmail.com", firstName: "Jane", company: "Acme", companyFit: "—", titleFit: "—", finalStatus: "rejected" },
];

export const demoFiles = [
  { name: "honeybadger-tech-leads.csv", type: "Leads CSV", size: "8.4 MB", status: "Imported" },
  { name: "roister-icp-v5.pdf", type: "ICP PDF", size: "51 KB", status: "Extracted" },
];

export function isDemoCampaign(id: string) {
  return process.env.NODE_ENV !== "production" && demoCampaigns.some((campaign) => campaign.id === id);
}

export function hasDemoResults(id: string) {
  return process.env.NODE_ENV !== "production" && id === demoCampaign.id;
}

export function getCampaignSummary(id: string) {
  return demoCampaigns.find((campaign) => campaign.id === id);
}
