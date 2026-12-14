# API providers: usage, credits and pricing

_Prices checked on 14 Dec 2026. All prices are USD. Providers change pricing often: check the linked pages before buying._

## Overview

The app uses three paid APIs:

- **Firecrawl** reads the company website.
- **Crustdata** supplies company data when the website links to a LinkedIn page.
- **SerpAPI** searches Google when there's no LinkedIn link, or when Crustdata has no record for the company.

All three offer free credits for testing.

The app compares nine fields from the website with one outside source: company name, CEO, CTO, founder, year founded, what the company does, address, email and phone. The score is the share of comparable fields that match, out of 10.

```
Company website URL
        │
        ▼
1. Firecrawl scans the site ──► 9 fields + LinkedIn URL (if the site links to it)
        │
        ├── LinkedIn URL found ──► 2. Crustdata (by LinkedIn URL, then by domain)
        │                                │
        │                                ├── record found ──► compare + score
        │                                └── no record / error / no key ─┐
        │                                                                │
        └── no LinkedIn URL ─────────────────────────────────────────────┤
                                                                         ▼
                                              3. SerpAPI Google search (other sites only)
                                                                         │
                                                                         ▼
                                                                  compare + score
```

| Step | API | What it returns |
|---|---|---|
| 1. Scan the website | Firecrawl | The nine fields from the homepage and up to 3 About/Contact/Team pages, plus the LinkedIn company URL if the site links to it |
| 2. LinkedIn URL found | Crustdata | Company record: name, description, industry, address, CEO/CTO, founders, year founded, email, phone |
| 3. Fallback | SerpAPI | Google results for the domain, the CEO and the CTO (founder and year founded come from the same results). The company's own site is ignored, so Source B stays independent |

The first plan used Apollo and People Data Labs (PDL) for step 2. We dropped both because their sign-up doesn't accept a personal Gmail address, and Crustdata replaced them. The code contains no Apollo or PDL integration.

## Firecrawl: website scan

The free plan gives **1,000 credits every month, no card required**. That's enough for roughly 50 to 200 company scans.

The app scrapes each page with AI extraction (the `json` format). That costs **5 credits per page**: 1 for the scrape plus 4 for the extraction. A scan reads 1 to 4 pages, so one company costs **5 to 20 credits**.

Source: [firecrawl.dev/pricing](https://www.firecrawl.dev/pricing) (pricing effective 4 Sep 2026)

| Plan | Price / month | Billed yearly | Credits / month | Scrape rate limit | Concurrent browsers |
|---|---|---|---|---|---|
| Free | $0 | – | 1,000 | 10 / min | 2 |
| Hobby | $19 | $16 | 5,000 | 100 / min | 5 |
| Standard | $99 | $83 | 100,000 | 500 / min | 25 |
| Growth | $399 | $333 | 500,000 | 5,000 / min | 50 |
| Scale | $749 | $599 | 1,000,000 | 10,000 / min | 100 |
| Enterprise | Custom | Custom | Custom | Custom | Custom |

**Limits**
- Unused credits don't roll over, except on Scale (kept for one month).
- Extra credits come in $5 packs on paid plans only. On Hobby, $5 buys 1,000 credits; higher plans get more per $5.
- A page that returns 403 or 404 still costs 1 credit. A scrape that returns nothing is free.
- Firecrawl only finds a LinkedIn URL if the website links to it. Example: brventures.com.au links only to Facebook and Instagram, so that company goes to the SerpAPI fallback.

## Crustdata: company enrichment (replaces Apollo / PDL)

Crustdata charges **2 credits for each company it finds** and **nothing when it finds no match**. The app calls Company Enrich (`POST https://api.crustdata.com/company/enrich`, API version `2025-11-01`). It looks up the LinkedIn URL first; if that finds nothing, it tries the website domain once. In testing, it returned the correct name, address, CEO, CTO and email for firecrawl.dev in one call.

Sources: [pricing](https://docs.crustdata.com/general/pricing.md), [credits](https://docs.crustdata.com/general/credits.md), [rate limits](https://docs.crustdata.com/general/rate-limits.md)

| Endpoint | Credits |
|---|---|
| **Company Enrich** (used by the app) | 2 per company found. A lookup can return up to 3 companies, so 2 to 6 |
| Company Enrich add-on: technographics | +2 per company |
| Company Enrich add-on: social posts | +5 per company (must be enabled on the account) |
| Company Identify | 0.2 per company found |
| Company Search / Person Search | 0.03 per result |
| Person Enrich | 1 base, up to 14 with email and phone add-ons |

**Plans and limits**
- **Free credits:** a new self-serve account gets a one-time grant. This project's account got **200 credits, expiring 14 days after sign-up**, and they don't renew. That's about 100 company lookups.
- **Paid plans:** credit packages, billed monthly or yearly. Prices appear only in the dashboard: [app.crustdata.com/billing/credits](https://app.crustdata.com/billing/credits).
- **Expiry:** purchased credits expire 12 months after purchase.
- **Rate limits rise with total spend:** 5 requests/min per endpoint at $0 spent, 15 after $5, and 30 after $95.
- **Enterprise only:** real-time company and people search, and contact enrichment (verified emails and phone numbers).
- **Sign-up:** accepted a personal Gmail address, unlike Apollo and PDL.

## SerpAPI: Google search fallback

The free plan gives **250 searches per month**. The app uses **3 searches** per fallback (the domain, the CEO, the CTO), so the free plan covers about **83 fallback lookups a month**. Only successful searches count; failed and cached searches are free.

Source: [serpapi.com/pricing](https://serpapi.com/pricing)

| Plan | Price / month | Searches / month | Searches / hour |
|---|---|---|---|
| Free | $0 | 250 | 50 |
| Starter | $25 | 1,000 | 200 |
| Developer | $75 | 5,000 | 1,000 |
| Production | $150 | 15,000 | 3,000 |
| Big Data | $275 | 30,000 | 6,000 |
| Searcher | $725 | 100,000 | 20,000 |
| Volume | $1,475 | 250,000 | 50,000 |

Higher-volume "Cloud" plans go up to 54 million searches a month.

**Limits**
- Legal Shield (legal protection for scraping Google) starts at Production. The free plan doesn't have it.
- The pricing page doesn't say whether unused searches roll over or whether the free plan may be used commercially.
- Faster response modes cost 2× or 4× the plan price.
- Full refund within 7 days if under 20% of searches were used.
- Google results are less reliable than a company database. CEO/CTO names come from text in search results, and companies with similar names can mix in. The app filters these, but check its CEO/CTO answers.

## Claude: alternative crawling method

The **Claude** option in the crawling-method select box uses only the Claude API (model `claude-opus-5-5`). In that mode, Firecrawl, Crustdata and SerpAPI aren't called.

| Read | Claude tools | Restriction |
|---|---|---|
| Company website | Web fetch (up to 5 pages) | Only the company's own domain |
| Other sources | Web search (up to 5) and web fetch (up to 4) | The company's domain is blocked, so this source stays independent |

**Cost:** Claude Opus 5.5 costs $4 per million input tokens and $20 per million output tokens. Web search costs $10 per 1,000 searches, and web fetch costs only the tokens it adds. A company typically costs **about $0.50–1.50**. The exact figure for each run appears in the Notes box.

**Limits**
- No free monthly allowance; billed per use from the start.
- Anthropic has no balance endpoint for a normal API key. The credits panel links to the [Console billing page](https://console.anthropic.com/settings/billing) instead.
- Slower than Manual: about 1–3 minutes per company.
- Can't read LinkedIn pages, which need a login. Leadership data is weaker than Crustdata's.
- Every value must come from a page Claude read. Anything else is returned as "Not found".

## ChatGPT (OpenAI): alternative crawling method

The **ChatGPT** option uses only OpenAI's Responses API. Firecrawl, Crustdata and SerpAPI aren't called.

| Read | OpenAI tool | Restriction |
|---|---|---|
| Company website | `web_search`, which opens pages itself | `filters.allowed_domains`: only the company's domain |
| Other sources | `web_search` | `filters.blocked_domains`: the company's domain is excluded |

Source: [web search guide](https://developers.openai.com/api/docs/guides/tools-web-search), [pricing](https://developers.openai.com/api/docs/pricing)

| Model | Input / output per 1M tokens | Notes |
|---|---|---|
| `gpt-6.3-astra` (default) | $8 / $40 | OpenAI's recommended model for web search |
| `gpt-6.2-sol` | $2 / $10 | Set `OPENAI_MODEL=gpt-6.2-sol` to cut cost |

Web search costs **$10 per 1,000 calls**, and search content tokens are billed at the model's rates. Each run's estimated cost appears in the Notes box.

**Limits**
- No free monthly allowance. A ChatGPT Plus subscription doesn't include API usage.
- OpenAI has no balance endpoint for API keys. The credits panel links to the [billing page](https://platform.openai.com/settings/organization/billing) instead.
- There's no separate "open this URL" tool: the search tool decides which pages to open.
- `blocked_domains` is a documented API filter that the OpenAI Node SDK's types omit, so the code casts it.

## Cost per company lookup

| Path | Firecrawl | Crustdata | SerpAPI |
|---|---|---|---|
| LinkedIn found, Crustdata has the company | 5–20 credits | 2 credits | 0 |
| LinkedIn found, Crustdata matches only by domain | 5–20 credits | 2 credits (the first lookup is free) | 0 |
| LinkedIn found, Crustdata has no record | 5–20 credits | 0 | 3 searches |
| No LinkedIn link on the website | 5–20 credits | 0 | 3 searches |

**What the free tiers cover each month:** about 50–200 Firecrawl scans and about 83 SerpAPI fallbacks. Crustdata's one-time 200 free credits cover about 100 lookups in total, not per month.

**The cheapest paid setup** for regular use is Firecrawl Hobby ($19, about 250–1,000 scans) plus SerpAPI Starter ($25, about 333 fallbacks) plus a Crustdata credit package (price in the dashboard).

## Alternatives

### Company enrichment (in place of Crustdata)

| Provider | Free tier | Cheapest paid | Company lookup cost | Limitations |
|---|---|---|---|---|
| [Crustdata](https://docs.crustdata.com/general/pricing.md) (current) | Free credits (amount in dashboard) | Credit packages (prices in dashboard) | 2 credits per company found | Real-time search and verified contacts need Enterprise |
| [People Data Labs](https://www.peopledatalabs.com/pricing) | 100 company records/month; emails, phones and addresses hidden | Company Pro $100/mo (1,000 records); Person Pro from $98/mo (350 credits) | 1 record | **Sign-up rejected personal Gmail.** Contact data needs Pro |
| [Apollo.io](https://www.apollo.io/pricing) | Free plan with credits | Prices not shown on the page | Not published (in-app table) | **Sign-up rejected personal Gmail.** API only on Custom (sales) plans. Data for internal use only |
| [Coresignal](https://coresignal.com/pricing/) | 2,000 credits (the page says both "7-day trial" and "per month") | Mini $49/mo (2,500 credits) | 20 credits for a full company record | Credits expire monthly (3-month rollover from Premium up). 5 requests/sec on lower plans |
| [The Companies API](https://www.thecompaniesapi.com/pricing) | None shown | Startup $95/mo (50,000 credits) | Not published | No free tier. All API features on every plan |
| [Hunter.io](https://hunter.io/pricing) | 50 credits/month | Starter $49/mo (2,000 credits) | No company-enrichment price published | Built for finding emails (1 credit per email found), not company profiles or executives |
| Clearbit | – | – | – | Now part of HubSpot; [clearbit.com/pricing](https://clearbit.com/pricing) shows no API plans. Not usable on its own |
| Proxycurl | – | – | – | Pricing page returns 404. Treat it as unavailable |

**Crustdata stays the best fit:** it accepted a personal Gmail address, costs nothing when it finds no match, looks companies up by LinkedIn URL, and returns CEO/CTO names in the same call.

### Google search (in place of SerpAPI)

| Provider | Free tier | Cheapest paid | Cost per 1,000 searches | Notes |
|---|---|---|---|---|
| [SerpAPI](https://serpapi.com/pricing) (current) | 250/month | $25/mo for 1,000 | $25 | Mature, many search engines, Legal Shield from $150 |
| [Serper.dev](https://serper.dev/) | 2,500 one-time, no card | $50 one-time for 50,000 | $1.00 | Credits last 6 months, no subscription, charged only for successful searches. Prices read from a partial copy of the page: check before buying |
| [SearchApi.io](https://www.searchapi.io/pricing) | 100 one-time | $40/mo for 10,000 | $4.00 | Failed searches free. Max 20% of the plan per hour |
| [Brave Search API](https://brave.com/search/api/) | $5–$20 of free calls/month (the page states both) | Pay as you go | $5.00 | Brave's own index, not Google. 50 queries/sec |
| [Tavily](https://www.tavily.com/pricing) | 1,000 credits/month, no card | $30/mo for 4,000 credits | about $7.50 per 1,000 credits | AI-oriented search with summarised results. Credits per request vary |
| [Exa](https://exa.ai/pricing) | $10 of credit/month (about 2,500 searches) | Pay as you go | $4.00 | Its own AI search index, not Google. Can also return page contents ($1 per 1,000 pages) |

**Serper.dev is the clearest saving:** Google results like SerpAPI's at about $1 per 1,000 searches instead of $25, and 2,500 free searches to test with. Switching means changing only `src/lib/providers/serpapi.ts`.

### Website scanning (in place of Firecrawl)

| Provider | Free tier | Cheapest paid | Notes |
|---|---|---|---|
| [Firecrawl](https://www.firecrawl.dev/pricing) (current) | 1,000 credits/month, no card | Hobby $19/mo (5,000 credits) | Scraping and AI field extraction in one call (5 credits per page) |
| [Jina AI Reader](https://jina.ai/reader) | Free without a key (20 req/min); 10M free tokens with a key | Token top-ups (price page returned 404) | Turns pages into clean text and supports schema extraction. Its extraction model (ReaderLM-v2) is licensed non-commercial. Doesn't get past anti-bot protection |
| [ScrapingBee](https://www.scrapingbee.com/pricing/) | 1,000 credits, no card | Hobby $19/mo (75,000 credits) | Raw HTML only, with proxies and JS rendering (+5 credits). Needs a separate AI step to pull out the fields |
| [Exa](https://exa.ai/pricing) | $10 of credit/month | $1 per 1,000 pages | Returns page text and summaries. No field extraction to a schema |

**Firecrawl stays the best fit:** it's the only option here that scrapes the page and extracts the fields in the same call. The others would need an extra AI step.

## Recommendation

1. **Keep Firecrawl and Crustdata.** They're the best fit for this app's flow and work with a personal Gmail account.
2. **Consider Serper.dev in place of SerpAPI** if the fallback is used a lot. It costs about 4% as much per search.
3. **Optional improvement:** when the website doesn't link to LinkedIn, find the LinkedIn page through one Google search and send it to Crustdata. More companies would get Crustdata data instead of the weaker Google fallback.
4. **Before buying,** check Crustdata's free-credit amount and package prices in its dashboard, since the docs don't publish them.

## Checking remaining credits

The **API credits** panel at the top of the page shows the remaining balance for each provider, with the date it resets or expires. It loads when the page opens, refreshes after every enrichment, and has a Refresh button. The bar turns amber below 20% and red below 5%.

These balance checks are free: none of them uses credits or searches.

| Provider | Balance endpoint | What it reports |
|---|---|---|
| Firecrawl | `GET https://api.firecrawl.dev/v2/team/credit-usage` | Credits left of the monthly plan, billing period end |
| Crustdata | `GET https://api.crustdata.com/account/credits` (header `x-api-version: 2025-11-01`) | Credits left, grants and their expiry dates |
| SerpAPI | `GET https://serpapi.com/account.json?api_key=…` | Searches left this month, plan name, renewal date |

The app combines all three at `GET /api/credits` (code in `src/lib/credits.ts`):

```bash
curl -s http://localhost:3000/api/credits | jq .providers
```

```json
[
  { "provider": "firecrawl", "remaining": 810, "limit": 1000, "unit": "credits", "resets_at": "2027-01-14T08:10:26.209Z" },
  { "provider": "crustdata", "remaining": 188, "limit": 200, "unit": "credits", "expires_at": "2026-12-28T10:16:13.686957+00:00" },
  { "provider": "serpapi", "remaining": 235, "limit": 250, "unit": "searches", "resets_at": "2027-01-14" }
]
```

If one provider can't be reached, or its key is missing, its card shows the error and the other cards still load.

## Seeing the API calls (debugging)

The page no longer shows the provider calls. They're still available in two places, and API keys never appear in either (SerpAPI's key shows as `api_key=***`).

**1. The `api_calls` list in the response.** Every `/api/enrich` response, including error responses, lists each provider call the server made:

```json
"api_calls": [
  { "provider": "Firecrawl", "method": "POST", "url": "https://api.firecrawl.dev/v2/scrape", "status": 200, "ok": true, "duration_ms": 1879 },
  { "provider": "Crustdata (LinkedIn URL)", "method": "POST", "url": "https://api.crustdata.com/company/enrich", "status": 200, "ok": true, "duration_ms": 640 },
  { "provider": "SerpAPI", "method": "GET", "url": "https://serpapi.com/search.json?engine=google&q=brventures.com.au&api_key=***&num=10&hl=en", "status": 200, "ok": true, "duration_ms": 386 }
]
```

A failed call has `"ok": false` and an `"error"` message, for example `Firecrawl returned 401: Unauthorized: Invalid token`.

You can see it in three ways:
- **On the page:** click "Show raw API response".
- **In the browser:** DevTools → Network → `enrich` → Response.
- **From a terminal:**
  ```bash
  curl -s -X POST http://localhost:3000/api/enrich -H "Content-Type: application/json" \
    -d '{"url":"https://example.com"}' | jq .api_calls
  ```

**2. The server log.** Each call prints one line in the terminal running `npm run dev` (on Vercel: the project's **Logs** tab):

```
[api] Firecrawl POST https://api.firecrawl.dev/v2/scrape -> 200 (1879ms)
[api] SerpAPI GET https://serpapi.com/search.json?engine=google&q=brventures.com.au&api_key=***&num=10&hl=en -> 200 (386ms)
```

The browser itself only ever calls `/api/enrich`. The provider calls run on the server so the API keys stay out of the browser. The logging lives in `src/lib/http.ts` (`fetchJson` and `withCallLog`).

## Not confirmed

- Crustdata's paid plan prices (dashboard only).
- Apollo's paid prices and credit costs (not on its pricing page).
- Serper.dev and Brave prices were read from partial copies of their pages.
- Whether SerpAPI's free plan allows commercial use.
