import rawSources from "../config/sources.json";
import type { SourceCitation } from "./rag/types";

export type SourceConfig = {
  id: string;
  title: string;
  url: string;
  category: string;
  subCategory?: string;
  enabled: boolean;
};

export const sources: SourceConfig[] = rawSources as SourceConfig[];

export function canonicalUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return value.trim().replace(/\/+$/, "");
  }
}

export function findSourceByUrl(value: string): SourceConfig | undefined {
  const target = canonicalUrl(value);
  return sources.find((source) => canonicalUrl(source.url) === target);
}

export function isAllowedUrl(value: string, allowedHosts: string[]): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return allowedHosts.some(
      (allowed) => host === allowed.toLowerCase() || host.endsWith(`.${allowed.toLowerCase()}`),
    );
  } catch {
    return false;
  }
}

export function fallbackCitation(): SourceCitation {
  const source = sources.find((item) => item.enabled) ?? sources[0];
  return { title: source?.title ?? "Groww Mutual Funds", url: source?.url ?? "https://groww.in/mutual-funds" };
}
