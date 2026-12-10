import { Hono } from "hono";
import { z } from "zod";
import { inferDefaultAccountingMonth, todayISO } from "../../shared/periods.ts";
import type {
  CategoryConfidence,
  CategorySource,
  EntryType,
  ExtractedTransactionDraft,
  MerchantRule,
  PaymentMethod,
  ScanScreenshotResponse,
  Transaction,
} from "../../shared/types.ts";
import {
  checkAndRecordScanRateLimit,
  requireAuth,
  type AppContext,
} from "../middleware.ts";
import {
  isGenericPersonalPayee,
  matchBuiltInVendorCategory,
  normalizeMerchantKey,
  normalizeUpiKey,
} from "../vendorRules.ts";

const scanRoutes = new Hono<AppContext>();
scanRoutes.use("*", requireAuth);

const MAX_CONTENT_LENGTH_BYTES = 4_000_000;
const MAX_DATA_URL_LENGTH = 3_500_000;
const DATA_URL_REGEX =
  /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

const scanRequestSchema = z.object({
  imageDataUrl: z
    .string()
    .max(MAX_DATA_URL_LENGTH, "Image is too large (max ~2.5 MB)")
    .regex(DATA_URL_REGEX, "Only JPEG, PNG, or WebP images are supported"),
});

const rawExtractedItemSchema = z.object({
  type: z.enum(["income", "expense"]),
  amountRupees: z.number().positive(),
  date: z.string().nullable().optional(),
  vendor: z.string().max(120).optional().default(""),
  upiId: z.string().max(120).nullable().optional().default(null),
  referenceId: z.string().max(80).nullable().optional().default(null),
  paymentMethod: z
    .enum(["UPI", "Card", "Bank", "Cash"])
    .nullable()
    .optional()
    .default(null),
  note: z.string().max(300).optional().default(""),
  suggestedCategoryId: z.string().max(80).nullable().optional().default(null),
});

const rawExtractionResponseSchema = z.object({
  documentType: z
    .enum(["upi_receipt", "bank_statement", "invoice", "unknown"])
    .optional()
    .default("unknown"),
  items: z.array(rawExtractedItemSchema).max(50),
  warnings: z.array(z.string().max(200)).optional().default([]),
});

const confirmItemSchema = z.object({
  type: z.enum(["income", "expense"]),
  amountPaise: z
    .number()
    .int()
    .positive("Amount must be greater than zero")
    .max(1_000_000_000_00),
  categoryId: z.string().min(1, "Category is required"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  accountingMonth: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  startsCycle: z.boolean().optional().default(false),
  note: z.string().max(300).optional().default(""),
  paymentMethod: z
    .enum(["UPI", "Card", "Bank", "Cash"])
    .nullable()
    .optional()
    .default(null),
  rememberMerchant: z.boolean().optional().default(false),
  vendor: z.string().max(120).optional().default(""),
  upiId: z.string().max(120).nullable().optional().default(null),
});

const confirmSchema = z.object({
  items: z.array(confirmItemSchema).min(1).max(100),
});

interface CategoryRow {
  id: string;
  name: string;
  type: EntryType;
  color: string;
  icon: string;
}

interface RuleRow {
  id: string;
  match_key: string;
  display_vendor: string;
  type: EntryType;
  category_id: string;
  category_name: string;
  category_color: string;
  category_icon: string;
  hit_count: number;
  updated_at: string;
}

function normalizeExtractedDate(rawDate: string | null | undefined, fallbackToday: string): string {
  if (!rawDate) return fallbackToday;
  const trimmed = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const dmy = trimmed.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return fallbackToday;
}

function parseJsonPayload(rawText: string): unknown {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const startIdx = trimmed.indexOf("{");
    const endIdx = trimmed.lastIndexOf("}");
    if (startIdx >= 0 && endIdx > startIdx) {
      return JSON.parse(trimmed.slice(startIdx, endIdx + 1));
    }
    throw new Error("Model did not return valid JSON");
  }
}

const EXTRACTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    documentType: {
      type: "string",
      enum: ["upi_receipt", "bank_statement", "invoice", "unknown"],
    },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["income", "expense"] },
          amountRupees: { type: "number" },
          date: { type: ["string", "null"] },
          vendor: { type: "string" },
          upiId: { type: ["string", "null"] },
          referenceId: { type: ["string", "null"] },
          paymentMethod: {
            type: ["string", "null"],
            enum: ["UPI", "Card", "Bank", "Cash", null],
          },
          note: { type: "string" },
          suggestedCategoryId: { type: ["string", "null"] },
        },
        required: ["type", "amountRupees", "vendor", "note"],
      },
    },
    warnings: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: ["documentType", "items"],
};

function buildExtractionPrompt(today: string, categories: CategoryRow[], includeCategoryHint: boolean): string {
  const catList = includeCategoryHint
    ? `\nAvailable ledger categories (pick suggestedCategoryId ONLY if obvious, else null):\n${categories
        .map((c) => `- ${c.id}: ${c.name} (${c.type})`)
        .join("\n")}\n`
    : "";

  return `You are extracting Indian personal finance transactions from a screenshot (UPI receipt like GPay/PhonePe/Paytm/CRED, or a bank statement/passbook, or an invoice).
Today's date is ${today}.

Rules:
1. Extract ONLY completed/successful transactions. Ignore failed, pending, cancelled, declined transactions, account balance lines, and table headers.
2. For bank statements showing multiple rows, extract every visible completed transaction row in order (up to 50).
3. Determine "type": "expense" for money paid/debited/sent (DR/Debit/Paid to); "income" for money received/credited/refunded (CR/Credit/Received from).
4. "amountRupees" must be a positive number in INR (strip ₹, Rs, commas).
5. "date" must be YYYY-MM-DD (if year is omitted in screenshot, infer the most likely year relative to ${today}; if no date is visible, return null).
6. "vendor" should be the clean merchant or payee name (strip prefixes like "UPI/", "Paid to", "To", or numeric transaction IDs).
7. "upiId": extract UPI VPA (e.g. merchant@okaxis) if shown, otherwise null.
8. "referenceId": extract 12-digit UTR / UPI reference / transaction ID if shown, otherwise null.
9. "paymentMethod": "UPI", "Card", "Bank", "Cash", or null.
10. "note": short helpful description (e.g. vendor name or item summary, max 120 chars).
${catList}
Return strict JSON matching the schema.`;
}

async function extractWithGemini(params: {
  apiKey: string;
  model: string;
  mimeType: string;
  base64Data: string;
  prompt: string;
}): Promise<z.infer<typeof rawExtractionResponseSchema>> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model,
  )}:generateContent`;

  const makeBody = (withThinking: boolean) => ({
    contents: [
      {
        role: "user",
        parts: [
          { text: params.prompt },
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.base64Data,
            },
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseJsonSchema: EXTRACTION_JSON_SCHEMA,
      temperature: 0.1,
      ...(withThinking ? { thinkingConfig: { thinkingLevel: "minimal" } } : {}),
    },
  });

  let res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": params.apiKey,
    },
    body: JSON.stringify(makeBody(true)),
    signal: AbortSignal.timeout(25_000),
  });

  if (res.status === 400) {
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": params.apiKey,
      },
      body: JSON.stringify(makeBody(false)),
      signal: AbortSignal.timeout(25_000),
    });
  }

  if (!res.ok) {
    console.error(
      JSON.stringify({
        message: "gemini extraction failed",
        status: res.status,
        model: params.model,
      }),
    );
    throw new Error(`Gemini extraction failed with HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error("Empty Gemini extraction response");
  }

  return rawExtractionResponseSchema.parse(parseJsonPayload(text));
}

async function extractWithWorkersAi(params: {
  ai: Ai;
  imageDataUrl: string;
  prompt: string;
}): Promise<z.infer<typeof rawExtractionResponseSchema>> {
  const result = (await params.ai.run("@cf/meta/llama-4-scout-17b-16e-instruct", {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: params.prompt },
          { type: "image_url", image_url: { url: params.imageDataUrl } },
        ],
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: EXTRACTION_JSON_SCHEMA,
    },
    max_tokens: 2048,
    temperature: 0.1,
  })) as { response?: unknown };

  const raw = result?.response;
  if (!raw) {
    throw new Error("Empty Workers AI response");
  }
  const parsed = typeof raw === "string" ? parseJsonPayload(raw) : raw;
  return rawExtractionResponseSchema.parse(parsed);
}

interface DecisionChoiceAnswer {
  type?: string;
  selected?: string;
  probabilities?: Record<string, number>;
  confidence?: number;
}

async function classifyWithGeminiDecisions(params: {
  apiKey: string;
  decisionModel: string;
  items: Array<{
    idx: number;
    type: EntryType;
    vendor: string;
    upiId: string | null;
    note: string;
    amountRupees: number;
  }>;
  categories: CategoryRow[];
}): Promise<
  Map<
    number,
    {
      categoryId: string | null;
      confidence: CategoryConfidence;
      probability: number | null;
      source: CategorySource;
      reason: string;
    }
  >
> {
  const out = new Map<
    number,
    {
      categoryId: string | null;
      confidence: CategoryConfidence;
      probability: number | null;
      source: CategorySource;
      reason: string;
    }
  >();

  if (params.items.length === 0) return out;

  const inputLines = params.items.map(
    (it) =>
      `[item_${it.idx}] type=${it.type}, amount_inr=${it.amountRupees}, vendor="${it.vendor}", upi_id="${it.upiId ?? ""}", note="${it.note}"`,
  );

  const questions: Record<
    string,
    {
      type: "choice";
      instructions: string;
      criteria: Record<string, string>;
    }
  > = {};

  for (const it of params.items) {
    const matchingCats = params.categories.filter((c) => c.type === it.type);
    if (matchingCats.length === 0) continue;

    const criteria: Record<string, string> = {};
    for (const cat of matchingCats.slice(0, 250)) {
      criteria[cat.id] = `${cat.name} (${cat.type} category)`;
    }
    criteria["__unknown__"] =
      "Ambiguous merchant, generic individual person name, or friend/family P2P UPI transfer where the spending category cannot be inferred.";

    questions[`item_${it.idx}`] = {
      type: "choice",
      instructions: `Select the best ledger category for [item_${it.idx}] (vendor "${it.vendor}", note "${it.note}"). Choose __unknown__ if it looks like a personal name or cannot be categorized reliably.`,
      criteria,
    };
  }

  if (Object.keys(questions).length === 0) return out;

  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/decisions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": params.apiKey,
    },
    body: JSON.stringify({
      model: params.decisionModel,
      input: inputLines.join("\n"),
      questions,
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) {
    console.error(
      JSON.stringify({
        message: "gemini decisions failed",
        status: res.status,
        model: params.decisionModel,
      }),
    );
    return out;
  }

  const data = (await res.json()) as {
    answers?: Record<string, DecisionChoiceAnswer>;
  };

  const validCatMap = new Map(params.categories.map((c) => [c.id, c]));

  for (const it of params.items) {
    const ans = data.answers?.[`item_${it.idx}`];
    if (!ans || !ans.selected) continue;

    const selected = ans.selected;
    const rawProb =
      ans.probabilities?.[selected] ??
      ans.confidence ??
      0;
    const pct = Math.round(rawProb * 100);
    const matchedCat = validCatMap.get(selected);

    if (selected !== "__unknown__" && matchedCat && matchedCat.type === it.type) {
      if (rawProb >= 0.7) {
        out.set(it.idx, {
          categoryId: matchedCat.id,
          confidence: "high",
          probability: pct,
          source: "decision",
          reason: `Gemini Decision (${pct}% match)`,
        });
      } else if (rawProb >= 0.45) {
        out.set(it.idx, {
          categoryId: matchedCat.id,
          confidence: "medium",
          probability: pct,
          source: "decision",
          reason: `Suggested (${pct}% match, please verify)`,
        });
      } else {
        out.set(it.idx, {
          categoryId: null,
          confidence: "low",
          probability: pct,
          source: "unmatched",
          reason: "Low confidence, please select a category",
        });
      }
    } else {
      out.set(it.idx, {
        categoryId: null,
        confidence: "none",
        probability: null,
        source: "unmatched",
        reason: "Unrecognized vendor or personal transfer",
      });
    }
  }

  return out;
}

scanRoutes.post("/", async (c) => {
  const contentLength = Number(c.req.header("Content-Length") || 0);
  if (contentLength > MAX_CONTENT_LENGTH_BYTES) {
    return c.json({ error: "Screenshot payload is too large (max ~2.5 MB)" }, 413);
  }

  const allowed = await checkAndRecordScanRateLimit(c);
  if (!allowed) {
    return c.json(
      { error: "Scan limit reached. Please wait 15 minutes before scanning more screenshots." },
      429,
    );
  }

  const body = await c.req.json().catch(() => null);
  const parsedBody = scanRequestSchema.safeParse(body);
  if (!parsedBody.success) {
    return c.json(
      { error: parsedBody.error.issues[0]?.message ?? "Invalid screenshot payload" },
      400,
    );
  }

  const match = parsedBody.data.imageDataUrl.match(DATA_URL_REGEX);
  if (!match) {
    return c.json({ error: "Only JPEG, PNG, or WebP images are supported" }, 400);
  }
  const mimeType = match[1] === "image/jpg" ? "image/jpeg" : match[1];
  const base64Data = match[2];

  const [catRes, ruleRes, anchorRes] = await Promise.all([
    c.env.DB.prepare(
      "SELECT id, name, type, color, icon FROM categories ORDER BY sort_order ASC, name ASC",
    ).all<CategoryRow>(),
    c.env.DB.prepare(
      "SELECT id, match_key, display_vendor, type, category_id, hit_count, updated_at FROM merchant_category_rules",
    ).all<{
      id: string;
      match_key: string;
      display_vendor: string;
      type: EntryType;
      category_id: string;
      hit_count: number;
      updated_at: string;
    }>(),
    c.env.DB.prepare(
      "SELECT date, accounting_month AS accountingMonth FROM transactions WHERE starts_cycle = 1 ORDER BY date DESC, created_at DESC LIMIT 24",
    ).all<{ date: string; accountingMonth: string }>(),
  ]);

  const categories = catRes.results;
  const catById = new Map(categories.map((cat) => [cat.id, cat]));
  const learnedMap = new Map<string, { categoryId: string; displayVendor: string }>();
  for (const r of ruleRes.results) {
    learnedMap.set(`${r.type}:${r.match_key}`, {
      categoryId: r.category_id,
      displayVendor: r.display_vendor,
    });
  }

  const today = todayISO();
  const hasGeminiKey = Boolean(c.env.GEMINI_API_KEY && c.env.GEMINI_API_KEY.trim().length > 0);
  let extractor: "gemini" | "workers_ai" = hasGeminiKey ? "gemini" : "workers_ai";
  let extracted: z.infer<typeof rawExtractionResponseSchema>;
  const warnings: string[] = [];

  try {
    if (hasGeminiKey) {
      try {
        extracted = await extractWithGemini({
          apiKey: c.env.GEMINI_API_KEY!.trim(),
          model: c.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
          mimeType,
          base64Data,
          prompt: buildExtractionPrompt(today, categories, false),
        });
      } catch (err) {
        console.error(
          JSON.stringify({
            message: "primary gemini scan failed, falling back to workers ai",
            error: err instanceof Error ? err.message : String(err),
          }),
        );
        extractor = "workers_ai";
        warnings.push("Used Cloudflare Workers AI fallback for this scan.");
        extracted = await extractWithWorkersAi({
          ai: c.env.AI,
          imageDataUrl: parsedBody.data.imageDataUrl,
          prompt: buildExtractionPrompt(today, categories, true),
        });
      }
    } else {
      extracted = await extractWithWorkersAi({
        ai: c.env.AI,
        imageDataUrl: parsedBody.data.imageDataUrl,
        prompt: buildExtractionPrompt(today, categories, true),
      });
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "screenshot extraction failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return c.json(
      { error: "Could not read transactions from this screenshot. Try a clearer crop or add manually." },
      502,
    );
  }

  for (const w of extracted.warnings) {
    if (w && !warnings.includes(w)) warnings.push(w);
  }

  // Tier 1 (learned rules) & Tier 2 (built-in Indian vendor dictionary)
  const resolvedCategories = new Map<
    number,
    {
      categoryId: string | null;
      confidence: CategoryConfidence;
      probability: number | null;
      source: CategorySource;
      reason: string;
    }
  >();

  const unmatchedForDecision: Array<{
    idx: number;
    type: EntryType;
    vendor: string;
    upiId: string | null;
    note: string;
    amountRupees: number;
    aiSuggestedId: string | null;
  }> = [];

  extracted.items.forEach((item, idx) => {
    const upiKey = item.upiId ? normalizeUpiKey(item.upiId) : "";
    const vendorKey = normalizeMerchantKey(item.vendor, item.upiId);

    const learnedHit =
      (upiKey ? learnedMap.get(`${item.type}:${upiKey}`) : undefined) ??
      (vendorKey ? learnedMap.get(`${item.type}:${vendorKey}`) : undefined);

    if (learnedHit && catById.has(learnedHit.categoryId)) {
      resolvedCategories.set(idx, {
        categoryId: learnedHit.categoryId,
        confidence: "high",
        probability: 100,
        source: "learned",
        reason: "Matched your saved vendor rule",
      });
      return;
    }

    const builtInHit = matchBuiltInVendorCategory({
      vendor: item.vendor,
      upiId: item.upiId,
      note: item.note,
      type: item.type,
      categories,
    });
    if (builtInHit) {
      resolvedCategories.set(idx, {
        categoryId: builtInHit.categoryId,
        confidence: "high",
        probability: 95,
        source: "rule",
        reason: builtInHit.reason,
      });
      return;
    }

    unmatchedForDecision.push({
      idx,
      type: item.type,
      vendor: item.vendor,
      upiId: item.upiId ?? null,
      note: item.note,
      amountRupees: item.amountRupees,
      aiSuggestedId: item.suggestedCategoryId ?? null,
    });
  });

  // Tier 3: Gemini Decisions API (batched) or Workers AI hint
  let classifier: "rules" | "gemini_decision" | "workers_ai" = "rules";
  if (unmatchedForDecision.length > 0) {
    if (hasGeminiKey) {
      classifier = "gemini_decision";
      const decisionHits = await classifyWithGeminiDecisions({
        apiKey: c.env.GEMINI_API_KEY!.trim(),
        decisionModel: c.env.GEMINI_DECISION_MODEL || "gemini-decision-1",
        items: unmatchedForDecision,
        categories,
      });
      for (const item of unmatchedForDecision) {
        const hit = decisionHits.get(item.idx);
        if (hit) {
          resolvedCategories.set(item.idx, hit);
        } else {
          resolvedCategories.set(item.idx, {
            categoryId: null,
            confidence: "none",
            probability: null,
            source: "unmatched",
            reason: "Please select a category",
          });
        }
      }
    } else {
      classifier = "workers_ai";
      for (const item of unmatchedForDecision) {
        const cat = item.aiSuggestedId ? catById.get(item.aiSuggestedId) : undefined;
        if (cat && cat.type === item.type) {
          resolvedCategories.set(item.idx, {
            categoryId: cat.id,
            confidence: "medium",
            probability: null,
            source: "ai",
            reason: "Suggested by Workers AI (please verify)",
          });
        } else {
          resolvedCategories.set(item.idx, {
            categoryId: null,
            confidence: "none",
            probability: null,
            source: "unmatched",
            reason: "Please select a category",
          });
        }
      }
    }
  }

  // Stage 3: Duplicate detection & pay-cycle month inference
  const normalizedDrafts = extracted.items.map((item, idx) => {
    const isoDate = normalizeExtractedDate(item.date, today);
    const amountPaise = Math.max(1, Math.round(item.amountRupees * 100));
    const resolved = resolvedCategories.get(idx) ?? {
      categoryId: null,
      confidence: "none" as const,
      probability: null,
      source: "unmatched" as const,
      reason: "Please select a category",
    };
    const cat = resolved.categoryId ? catById.get(resolved.categoryId) : undefined;
    const cycle = inferDefaultAccountingMonth({
      date: isoDate,
      type: item.type,
      categoryName: cat?.name,
      anchors: anchorRes.results,
    });

    const cleanVendor = item.vendor.trim();
    const noteText =
      item.note.trim() ||
      cleanVendor ||
      (item.referenceId ? `Ref ${item.referenceId}` : "");

    return {
      tempId: `draft_${crypto.randomUUID()}`,
      type: item.type,
      amountPaise,
      date: isoDate,
      accountingMonth: cycle.accountingMonth,
      startsCycle: cycle.startsCycle,
      vendor: cleanVendor,
      upiId: item.upiId?.trim() || null,
      referenceId: item.referenceId?.trim() || null,
      note: noteText,
      paymentMethod: item.paymentMethod ?? null,
      categoryId: resolved.categoryId,
      categoryConfidence: resolved.confidence,
      categoryProbability: resolved.probability,
      categorySource: resolved.source,
      categoryReason: resolved.reason,
      rememberByDefault:
        Boolean(cleanVendor) &&
        !isGenericPersonalPayee(cleanVendor, item.upiId) &&
        resolved.source !== "learned",
    };
  });

  // Check D1 for likely duplicates on extracted dates
  const uniqueDates = Array.from(new Set(normalizedDrafts.map((d) => d.date)));
  const existingKeys = new Set<string>();
  if (uniqueDates.length > 0) {
    const placeholders = uniqueDates.map(() => "?").join(", ");
    const dupRes = await c.env.DB.prepare(
      `SELECT date, type, amount_paise FROM transactions WHERE date IN (${placeholders})`,
    )
      .bind(...uniqueDates)
      .all<{ date: string; type: EntryType; amount_paise: number }>();

    for (const r of dupRes.results) {
      existingKeys.add(`${r.date}|${r.type}|${r.amount_paise}`);
    }
  }

  const drafts: ExtractedTransactionDraft[] = normalizedDrafts.map((d) => ({
    ...d,
    possibleDuplicate: existingKeys.has(`${d.date}|${d.type}|${d.amountPaise}`),
  }));

  const payload: ScanScreenshotResponse = {
    documentType: extracted.documentType,
    extractor,
    classifier,
    items: drafts,
    warnings,
  };

  return c.json(payload);
});

scanRoutes.post("/confirm", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = confirmSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid confirmation payload" },
      400,
    );
  }

  const catRes = await c.env.DB.prepare(
    "SELECT id, name, type, color, icon FROM categories",
  ).all<CategoryRow>();
  const catById = new Map(catRes.results.map((cat) => [cat.id, cat]));

  for (const item of parsed.data.items) {
    const cat = catById.get(item.categoryId);
    if (!cat || cat.type !== item.type) {
      return c.json(
        { error: `Invalid category selected for "${item.note || item.vendor || item.type}"` },
        400,
      );
    }
  }

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  const createdTxs: Transaction[] = [];
  const seenRuleKeys = new Set<string>();
  let rulesSavedCount = 0;

  for (const item of parsed.data.items) {
    const cat = catById.get(item.categoryId)!;
    const txId = `tx_${crypto.randomUUID()}`;
    const accountingMonth = item.accountingMonth ?? item.date.slice(0, 7);
    const startsCycle = item.type === "income" && item.startsCycle ? 1 : 0;
    const note = item.note.trim();

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO transactions (
          id, type, amount_paise, category_id, date, accounting_month, starts_cycle, note, payment_method, recurring_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      ).bind(
        txId,
        item.type,
        item.amountPaise,
        cat.id,
        item.date,
        accountingMonth,
        startsCycle,
        note,
        item.paymentMethod ?? null,
        now,
        now,
      ),
    );

    createdTxs.push({
      id: txId,
      type: item.type,
      amountPaise: item.amountPaise,
      categoryId: cat.id,
      categoryName: cat.name,
      categoryColor: cat.color,
      categoryIcon: cat.icon,
      date: item.date,
      accountingMonth,
      startsCycle: startsCycle === 1,
      note,
      paymentMethod: (item.paymentMethod as PaymentMethod | null) ?? null,
      recurringId: null,
      createdAt: now,
      updatedAt: now,
    });

    if (item.rememberMerchant) {
      const matchKey = normalizeMerchantKey(item.vendor || item.note, item.upiId);
      const displayVendor = (item.vendor || item.upiId || item.note).trim();
      if (matchKey.length >= 2 && displayVendor && !seenRuleKeys.has(`${item.type}:${matchKey}`)) {
        seenRuleKeys.add(`${item.type}:${matchKey}`);
        rulesSavedCount++;
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO merchant_category_rules (
              id, match_key, display_vendor, type, category_id, hit_count, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
            ON CONFLICT(match_key) DO UPDATE SET
              display_vendor = excluded.display_vendor,
              type = excluded.type,
              category_id = excluded.category_id,
              hit_count = merchant_category_rules.hit_count + 1,
              updated_at = excluded.updated_at`,
          ).bind(
            `rule_${crypto.randomUUID()}`,
            matchKey,
            displayVendor,
            item.type,
            cat.id,
            now,
            now,
          ),
        );
      }
    }
  }

  for (let i = 0; i < statements.length; i += 100) {
    await c.env.DB.batch(statements.slice(i, i + 100));
  }

  return c.json(
    {
      savedCount: createdTxs.length,
      rulesSavedCount,
      transactions: createdTxs,
    },
    201,
  );
});

scanRoutes.get("/rules", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT r.id, r.match_key, r.display_vendor, r.type, r.category_id,
            c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
            r.hit_count, r.updated_at
     FROM merchant_category_rules r
     JOIN categories c ON c.id = r.category_id
     ORDER BY r.hit_count DESC, r.updated_at DESC`,
  ).all<RuleRow>();

  const rules: MerchantRule[] = rows.results.map((r) => ({
    id: r.id,
    matchKey: r.match_key,
    displayVendor: r.display_vendor,
    type: r.type,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categoryColor: r.category_color,
    categoryIcon: r.category_icon,
    hitCount: r.hit_count,
    updatedAt: r.updated_at,
  }));

  return c.json({ rules });
});

scanRoutes.delete("/rules/:id", async (c) => {
  const id = c.req.param("id");
  const res = await c.env.DB.prepare(
    "DELETE FROM merchant_category_rules WHERE id = ?",
  )
    .bind(id)
    .run();
  if (!res.meta.changes) {
    return c.json({ error: "Rule not found" }, 404);
  }
  return c.json({ ok: true });
});

export default scanRoutes;
