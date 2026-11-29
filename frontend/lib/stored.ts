import { access } from "node:fs/promises";
import path from "node:path";

// What the site has already saved, so routes can tell a saved company (free to reopen) from a new one (a counted
// build). Also where the owner's watchlist lives: CHAINSTOX_WATCHLIST in the container (its own mounted folder, so
// the reference files in data/ ship with the image), data/watchlist.json on the owner's Mac.

const ROOT = path.resolve(process.cwd(), "..");
export const TICKER_PATTERN = /^[A-Za-z0-9.^=-]{1,12}$/;

export function validTicker(ticker: string) { return TICKER_PATTERN.test(ticker) && !ticker.startsWith("-"); }

/** The company has a stored profile or a saved judgment card. */
export async function hasSavedResearch(tickerInput: string) {
  const ticker = tickerInput.trim().toUpperCase();
  if (!validTicker(ticker)) return false;
  const exists = (file: string) => access(file).then(() => true, () => false);
  const [profile, card] = await Promise.all([
    exists(path.join(ROOT, ".cache", "company_economics", `${ticker}.json`)),
    exists(path.join(ROOT, ".cache", "verdicts", `${ticker}.json`)),
  ]);
  return profile || card;
}

export function watchlistFile() {
  return process.env.CHAINSTOX_WATCHLIST?.trim() || path.join(ROOT, "data", "watchlist.json");
}
