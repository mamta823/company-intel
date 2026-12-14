# Company Intelligence — Test App

Next.js app for testing the Company Intelligence & Data Verification workflow:

1. Enter a company website URL
2. **Firecrawl** scans the homepage + up to 3 About/Contact/Team pages and extracts the seven fields
3. Firecrawl finds the LinkedIn company URL, if there is one
4. LinkedIn found → **Apollo** (organization enrich + people search for CEO/CTO)
5. LinkedIn not found → **SerpAPI** (Google Search: company, CEO, CTO)
6. Compare both datasets field by field
7. Score = matching comparable fields ÷ comparable fields × 10
8. Show everything in the UI

There's no separate backend. The API calls run in a Next.js route handler (`src/app/api/enrich/route.ts`), on the server side of this same app, so your keys never reach the browser.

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
| `APOLLO_API_KEY` | External data when LinkedIn is found | When the site links to LinkedIn |
| `SERPAPI_API_KEY` | Google fallback when LinkedIn isn't found | When the site doesn't link to LinkedIn |
| `USE_MOCK_DATA` | `true` = sample data, no API calls | Optional |

## Cost per test (roughly)

- Firecrawl: 1–4 scrapes (homepage + up to 3 pages), JSON extraction uses extra credits per page
- Apollo: organization enrich (uses credits) + people search (0 credits)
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
src/lib/providers/apollo.ts      Apollo org enrich + CEO/CTO people search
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
| Company working | ≥50% word overlap | 20–50% | <20% |
| Address | shorter address fully inside the longer one | ≥50% overlap | <50% |
| Email | identical | same domain, different mailbox | different domain |
| Phone | last 10 digits equal | — | different |

A field missing from either source is **Not available** and doesn't count toward the score. **Review** counts as not matching.

## Notes

- Apollo doesn't return a general company email, so on the Apollo path Email is usually *Not available*.
- On the SerpAPI path, CEO/CTO are parsed from Google snippets — check them before trusting.
- No email verification is done (as agreed).
