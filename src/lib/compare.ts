import {
  FIELD_KEYS,
  FIELD_LABELS,
  type CompanyFields,
  type ComparisonSummary,
  type FieldComparison,
  type FieldKey,
  type FieldStatus,
} from "@/lib/types";

/* ---------- normalizers ---------- */

const COMPANY_SUFFIXES =
  /\b(private|pvt|pty|proprietary|limited|ltd|llc|llp|inc|incorporated|corp|corporation|co|company|gmbh|plc|sa|ag|technologies|technology|tech|solutions|services|group)\b\.?/g;

const STOP_WORDS = new Set([
  "and", "the", "of", "for", "a", "an", "in", "to", "with", "on", "is", "are", "we", "our", "its", "it",
  "company", "provides", "provider", "leading", "based", "offers", "services", "solutions",
]);

const basic = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9@.+\s]/g, " ").replace(/\s+/g, " ").trim();

const tokens = (s: string) => basic(s).replace(/[.@+]/g, " ").split(" ").filter((t) => t && !STOP_WORDS.has(t));

function overlap(a: string[], b: string[]) {
  const A = new Set(a);
  const B = new Set(b);
  const inter = [...A].filter((t) => B.has(t)).length;
  const smaller = Math.min(A.size, B.size) || 1;
  return inter / smaller; // share of the shorter value found in the longer one
}

/* ---------- per-field rules ---------- */

function compareCompanyName(a: string, b: string): FieldStatus {
  const strip = (s: string) => basic(s).replace(COMPANY_SUFFIXES, "").replace(/[^a-z0-9]/g, "");
  const x = strip(a);
  const y = strip(b);
  if (!x || !y) return basic(a) === basic(b) ? "match" : "review";
  if (x === y) return "match";
  if (x.includes(y) || y.includes(x)) return "review";
  return overlap(tokens(a), tokens(b)) >= 0.5 ? "review" : "mismatch";
}

function comparePerson(a: string, b: string): FieldStatus {
  const strip = (s: string) =>
    basic(s).replace(/\b(mr|mrs|ms|dr|prof)\b\.?/g, "").replace(/\./g, " ").split(" ").filter(Boolean);
  const x = strip(a);
  const y = strip(b);
  if (x.join(" ") === y.join(" ")) return "match";
  const [xf, xl] = [x[0], x[x.length - 1]];
  const [yf, yl] = [y[0], y[y.length - 1]];
  if (xf === yf && xl === yl) return "match"; // middle name differs
  if (xf === yf && (xl?.[0] === yl?.[0])) return "review"; // "Alex K." vs "Alex Kumar"
  if (xl === yl && xf?.[0] === yf?.[0]) return "review"; // "J. Smith" vs "Jane Smith"
  return "mismatch";
}

/** Founders may be a list ("Ann Lee, Bo Chan"): match when every name in the shorter list is in the other. */
function compareFounders(a: string, b: string): FieldStatus {
  const split = (s: string) => s.split(/\s*(?:,|&|\band\b|;)\s*/i).map((n) => n.trim()).filter(Boolean);
  const [xs, ys] = [split(a), split(b)];
  const [short, long] = xs.length <= ys.length ? [xs, ys] : [ys, xs];
  const found = short.map((n) => long.map((m) => comparePerson(n, m))).map((r) =>
    r.includes("match") ? "match" : r.includes("review") ? "review" : "mismatch",
  );
  if (found.every((f) => f === "match")) return "match";
  return found.some((f) => f !== "mismatch") ? "review" : "mismatch";
}

/** Compares the four-digit year only ("Founded in 2022" vs "2022"). */
function compareFounded(a: string, b: string): FieldStatus {
  const year = (s: string) => s.match(/\b(1[6-9]|20)\d{2}\b/)?.[0];
  const [x, y] = [year(a), year(b)];
  if (!x || !y) return "review";
  return x === y ? "match" : "mismatch";
}

function compareWorking(a: string, b: string): FieldStatus {
  const o = overlap(tokens(a), tokens(b));
  if (o >= 0.5) return "match";
  if (o >= 0.2) return "review";
  return "mismatch";
}

function compareAddress(a: string, b: string): FieldStatus {
  const ta = tokens(a);
  const tb = tokens(b);
  const o = overlap(ta, tb);
  if (o >= 0.99) return "match"; // shorter address fully contained, e.g. "Pune, India" in "Pune, Maharashtra, India"
  if (o >= 0.5) return "review";
  return "mismatch";
}

function compareEmail(a: string, b: string): FieldStatus {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (x === y) return "match";
  return x.split("@")[1] === y.split("@")[1] ? "review" : "mismatch";
}

function comparePhone(a: string, b: string): FieldStatus {
  const digits = (s: string) => s.replace(/\D/g, "");
  const x = digits(a);
  const y = digits(b);
  if (!x || !y) return "mismatch";
  if (x === y) return "match";
  const tail = Math.min(10, x.length, y.length);
  return x.slice(-tail) === y.slice(-tail) ? "match" : "mismatch"; // ignore country-code / leading-zero differences
}

const RULES: Record<FieldKey, (a: string, b: string) => FieldStatus> = {
  company_name: compareCompanyName,
  ceo: comparePerson,
  cto: comparePerson,
  founder: compareFounders,
  founded: compareFounded,
  company_working: compareWorking,
  address: compareAddress,
  email: compareEmail,
  phone: comparePhone,
};

/* ---------- public ---------- */

export function compareDatasets(website: CompanyFields, external: CompanyFields) {
  const fields: FieldComparison[] = FIELD_KEYS.map((key) => {
    const w = website[key];
    const e = external[key];
    const status: FieldStatus = w && e ? RULES[key](w, e) : "not_available";
    return { key, label: FIELD_LABELS[key], website: w, external: e, status };
  });

  const count = (s: FieldStatus) => fields.filter((f) => f.status === s).length;
  const matching = count("match");
  const mismatching = count("mismatch");
  const review = count("review");
  const unavailable = count("not_available");
  const comparable = matching + mismatching + review;

  // Score = matching comparable fields ÷ total comparable fields × 10. Review counts as not matching.
  const comparison: ComparisonSummary = {
    matching_fields: matching,
    mismatching_fields: mismatching,
    review_fields: review,
    unavailable_fields: unavailable,
    comparable_fields: comparable,
    score: comparable ? Math.round((matching / comparable) * 1000) / 100 : null,
    rating_out_of: 10,
  };

  return { fields, comparison };
}
