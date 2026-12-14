# Company Intelligence — Test App

Next.js app for testing the Company Intelligence & Data Verification workflow:

1. Enter a company website URL
2. **Firecrawl** scans the homepage + up to 3 About/Contact/Team pages and extracts the company fields (name, CEO, CTO, founder, year founded, what it does, address, email, phone)
3. Firecrawl finds the LinkedIn company URL, if there is one
4. LinkedIn found → **Crustdata** company enrichment (looked up by LinkedIn URL, then by domain)
5. LinkedIn not found, or Crustdata has no record → **SerpAPI** (Google Search: company, CEO, CTO)
6. Compare both datasets field by field
7. Score = matching comparable fields ÷ comparable fields × 10
8. Show everything in the UI

There's no separate backend. The API calls run in a Next.js route handler (`src/app/api/enrich/route.ts`), on the server side of this same app, so your keys never reach the browser.

## Crawling methods

Pick one in the select box next to the URL:

- **Manual**: Firecrawl scans the website, then Crustdata (if the site links to LinkedIn) or SerpAPI supplies the second dataset.
- **Claude**: Claude Opus 5.5 runs two reads in parallel. One reads the company website only (web fetch restricted to its domain). The other searches every other site (web search and fetch with the company's domain blocked). Each finishes by calling a strict `submit_company_data` tool, so the output always matches the field schema. Firecrawl, Crustdata and SerpAPI aren't called. Code: `src/lib/providers/claude.ts`.
- **ChatGPT**: the same two parallel reads, done by an OpenAI model (default `gpt-6.3-astra`) with the Responses API `web_search` tool. One read is limited to the company's domain (`allowed_domains`), the other excludes it (`blocked_domains`). The result comes back through a strict `submit_company_data` function. Code: `src/lib/providers/openai.ts`. Both AI methods share their prompts and field schema in `src/lib/providers/ai-shared.ts`.

## Run it

```bash
npm install
cp .env.example .env   # then paste your keys into .env
npm run dev
```

Open http://localhost:3000.

**No keys yet?** Set `USE_MOCK_DATA=true` in `.env` to see the UI with sample data.

After editing `.env`, restart `npm run dev`.

## Keys

| Variable | Used for | Required |
|---|---|---|
| `FIRECRAWL_API_KEY` | Website scan + LinkedIn discovery | Always |
| `CRUSTDATA_API_KEY` | External data when LinkedIn is found | When the site links to LinkedIn (without it, SerpAPI is used) |
| `SERPAPI_API_KEY` | Google fallback when LinkedIn isn't found or Crustdata has no record | Recommended |
| `ANTHROPIC_API_KEY` | The **Claude** crawling method (Claude reads the site and searches the web) | Only when you pick Claude |
| `OPENAI_API_KEY` | The **ChatGPT** crawling method | Only when you pick ChatGPT |
| `OPENAI_MODEL` | ChatGPT model (default `gpt-6.3-astra`) | Optional |
| `USE_MOCK_DATA` | `true` = sample data, no API calls | Optional |

For free credits, plan prices, limits and alternatives for every API, see [docs/API-PROVIDERS.md](docs/API-PROVIDERS.md).

## Cost per test (roughly)

- Firecrawl: 1–4 scrapes (homepage + up to 3 pages), JSON extraction uses extra credits per page
- Crustdata: 2 credits per matched company (lookups with no match are free)
- SerpAPI: 3 searches

## Test the API directly

```bash
curl -X POST http://localhost:3000/api/enrich \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com"}'
```

## Files

```
src/app/api/enrich/route.ts      the whole workflow (steps 1–7)
src/lib/providers/firecrawl.ts   website scan + LinkedIn discovery
src/lib/providers/crustdata.ts   Crustdata company enrichment (name, address, CEO/CTO…)
src/lib/providers/serpapi.ts     Google Search fallback
src/lib/compare.ts               normalisation, match rules, score
src/lib/types.ts                 response contract
src/app/page.tsx                 UI
src/components/*                 score summary, source panels, comparison table
```

## Match rules (src/lib/compare.ts)

| Field | Match | Review | Mismatch |
|---|---|---|---|
| Company name | same after removing Pvt/Ltd/Inc/Technologies etc. | one contains the other | different |
| CEO / CTO | same first + last name | "Alex K." vs "Alex Kumar" | different person |
| Founder | every founder in the shorter list is in the other | some founders match | no founder in common |
| Founded | same year | year missing on one side | different year |
| Company working | ≥50% word overlap | 20–50% | <20% |
| Address | shorter address fully inside the longer one | ≥50% overlap | <50% |
| Email | identical | same domain, different mailbox | different domain |
| Phone | last 10 digits equal | — | different |

A field missing from either source is **Not available** and doesn't count toward the score. **Review** counts as not matching.

## Notes

- Crustdata often has no general company email or phone, so on the Crustdata path those may be *Not available*.
- On the SerpAPI path, CEO/CTO are parsed from Google snippets — check them before trusting.
- No email verification is done (as agreed).
