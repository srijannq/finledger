import type { EntryType } from "../shared/types.ts";

export function normalizeUpiKey(upiId: string): string {
  return upiId.trim().toLowerCase();
}

export function normalizeMerchantKey(vendor: string, upiId?: string | null): string {
  const cleaned = vendor
    .toLowerCase()
    .replace(/^(upi|imps|neft|rtgs|pos|ach|nach)[/\-\s:]+/i, "")
    .replace(/^(paid\s+to|pay\s+to|transfer\s+to|received\s+from|from|to)\s+/i, "")
    .replace(/\b\d{6,}\b/g, " ") // strip long reference numbers
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  if (cleaned.length >= 2) {
    return cleaned;
  }
  if (upiId && upiId.trim()) {
    return normalizeUpiKey(upiId);
  }
  return "";
}

export function isGenericPersonalPayee(vendor: string, upiId?: string | null): boolean {
  const v = vendor.trim();
  if (!v && !upiId) return true;
  if (/^\+?\d[\d\s\-]{7,}$/.test(v)) return true; // phone number
  if (upiId && /@(okicici|okaxis|oksbi|okhdfcbank|ybl|ibl|axl|paytm)$/i.test(upiId.trim())) {
    // Personal VPA handles are often individuals unless matched by a known business keyword
    const norm = normalizeMerchantKey(v);
    const hasBusinessWord = /(store|mart|shop|cafe|coffee|hotel|restaurant|pharmacy|medical|telecom|broadband|fibernet|enterprise|enterprises|traders|services|solutions|pvt|ltd|llp|india|pay|foods|kitchen|bakery|salon|gym|clinic|hospital|petrol|fuels)/i.test(
      norm,
    );
    if (!hasBusinessWord && norm.split(" ").length <= 3) {
      return true;
    }
  }
  return false;
}

interface VendorPatternGroup {
  type: EntryType;
  categoryPatterns: RegExp[];
  reason: string;
  keywords: string[];
}

const VENDOR_GROUPS: VendorPatternGroup[] = [
  {
    type: "expense",
    categoryPatterns: [/bill|util|internet|broadband|telecom|recharge/i],
    reason: "ISP / telecom / utility bill",
    keywords: [
      "act fibernet",
      "alliance broadband",
      "jiofiber",
      "jio fiber",
      "airtel",
      "vodafone",
      "vi prepaid",
      "vi postpaid",
      "bsnl",
      "hathway",
      "spectra",
      "excitel",
      "tikona",
      "tataplay",
      "tata play",
      "dish tv",
      "d2h",
      "bescom",
      "cesc",
      "wbsetcl",
      "tata power",
      "adani electricity",
      "torrent power",
      "msedcl",
      "mahanagar gas",
      "indane",
      "hp gas",
      "bharatgas",
      "broadband",
      "fibernet",
      "electricity",
      "postpaid",
      "recharge",
    ],
  },
  {
    type: "expense",
    categoryPatterns: [/shop|ecom|retail/i],
    reason: "E-commerce / retail purchase",
    keywords: [
      "amazon",
      "amzn",
      "flipkart",
      "myntra",
      "ajio",
      "nykaa",
      "meesho",
      "croma",
      "reliance digital",
      "tatacliq",
      "tata cliq",
      "decathlon",
      "ikea",
      "snapdeal",
      "firstcry",
      "lenskart",
      "uniqlo",
      "zara",
      "h&m",
      "westside",
      "shoppers stop",
    ],
  },
  {
    type: "expense",
    categoryPatterns: [/grocer|supermarket|mart/i, /food|dining/i],
    reason: "Grocery / quick-commerce order",
    keywords: [
      "blinkit",
      "zepto",
      "instamart",
      "swiggy instamart",
      "bigbasket",
      "bbnow",
      "dmart",
      "jiomart",
      "milkbasket",
      "country delight",
      "licious",
      "more supermarket",
      "reliance smart",
      "spencer",
      "nature s basket",
      "supermarket",
      "kirana",
    ],
  },
  {
    type: "expense",
    categoryPatterns: [/food|dining|restaurant|eat/i],
    reason: "Food delivery / dining",
    keywords: [
      "swiggy",
      "zomato",
      "dominos",
      "domino s",
      "pizza hut",
      "mcdonalds",
      "mcdonald",
      "kfc",
      "burger king",
      "subway",
      "starbucks",
      "third wave",
      "blue tokai",
      "chai point",
      "chaayos",
      "eatsure",
      "faasos",
      "behrouz",
      "haldiram",
      "bikanervala",
      "barbeque nation",
      "cafe",
      "restaurant",
      "bakery",
      "biryani",
    ],
  },
  {
    type: "expense",
    categoryPatterns: [/transport|travel|commute|fuel/i],
    reason: "Cab / transit / travel / fuel",
    keywords: [
      "uber",
      "ola",
      "rapido",
      "blusmart",
      "namma yatri",
      "indrive",
      "irctc",
      "indigo",
      "air india",
      "akasa",
      "vistara",
      "spicejet",
      "makemytrip",
      "goibibo",
      "cleartrip",
      "redbus",
      "abhibus",
      "dmrc",
      "bmrc",
      "metro",
      "fastag",
      "hpcl",
      "iocl",
      "bpcl",
      "indian oil",
      "bharat petroleum",
      "nayara",
      "shell",
      "petrol",
      "fuel",
    ],
  },
  {
    type: "expense",
    categoryPatterns: [/health|medic|pharm/i],
    reason: "Pharmacy / healthcare",
    keywords: [
      "apollo pharmacy",
      "apollo hospital",
      "apollo",
      "pharmeasy",
      "tata 1mg",
      "1mg",
      "netmeds",
      "medplus",
      "practo",
      "lal pathlabs",
      "dr lal",
      "thyrocare",
      "cult fit",
      "cultfit",
      "hospital",
      "clinic",
      "pharmacy",
      "diagnostic",
    ],
  },
  {
    type: "expense",
    categoryPatterns: [/entertain|subscrip|media/i],
    reason: "Streaming / entertainment",
    keywords: [
      "netflix",
      "spotify",
      "bookmyshow",
      "hotstar",
      "jiohotstar",
      "prime video",
      "youtube",
      "apple media",
      "google play",
      "steam",
      "playstation",
      "xbox",
      "pvr",
      "inox",
      "audible",
      "sony liv",
      "zee5",
    ],
  },
  {
    type: "expense",
    categoryPatterns: [/invest|sip|mutual|wealth/i],
    reason: "Investment / brokerage / SIP",
    keywords: [
      "zerodha",
      "groww",
      "kuvera",
      "coin by zerodha",
      "upstox",
      "angel one",
      "indmoney",
      "smallcase",
      "iccl",
      "indian clearing",
      "mutual fund",
      "nps",
      "ppf",
      "epfo",
    ],
  },
  {
    type: "expense",
    categoryPatterns: [/rent|hous|home/i],
    reason: "Rent / housing society",
    keywords: ["nobroker", "mygate", "adda", "apnacomplex", "house rent"],
  },
  {
    type: "income",
    categoryPatterns: [/salary|payroll/i],
    reason: "Salary credit",
    keywords: ["salary", "payroll", "stipend"],
  },
  {
    type: "income",
    categoryPatterns: [/dividend|interest/i],
    reason: "Interest / dividend credit",
    keywords: ["interest", "dividend", "int pd", "sb int"],
  },
  {
    type: "income",
    categoryPatterns: [/refund|cashback/i],
    reason: "Refund / cashback",
    keywords: ["refund", "cashback", "reversal"],
  },
];

export function matchBuiltInVendorCategory(params: {
  vendor: string;
  upiId?: string | null;
  note: string;
  type: EntryType;
  categories: Array<{ id: string; name: string; type: EntryType }>;
}): { categoryId: string; reason: string } | null {
  const haystack = ` ${normalizeMerchantKey(params.vendor, params.upiId)} ${normalizeMerchantKey(params.note)} ${
    params.upiId ? normalizeUpiKey(params.upiId) : ""
  } `;

  const matchingCategories = params.categories.filter((c) => c.type === params.type);
  if (matchingCategories.length === 0) return null;

  for (const group of VENDOR_GROUPS) {
    if (group.type !== params.type) continue;

    const matchedKeyword = group.keywords.find((kw) => {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(haystack);
    });

    if (!matchedKeyword) continue;

    for (const pat of group.categoryPatterns) {
      const cat = matchingCategories.find((c) => pat.test(c.name));
      if (cat) {
        return { categoryId: cat.id, reason: group.reason };
      }
    }
  }

  return null;
}
