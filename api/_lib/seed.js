// Store HQ · the project's opening data: what the dropshipping project found before Store HQ existed (research round 1
// on pets, 5 December 2026, https://claude.ai/artifact/1BNhEmbNgmTn7XfaiKFtzF, and the research-tools decision
// https://claude.ai/artifact/DFgew5DKT27tv3DWU5fysC). Imported once, the first time the owner opens the app
// (cfg "seeded"); importing again updates the same records instead of duplicating them.
"use strict";
const ROUND1 = "https://claude.ai/artifact/1BNhEmbNgmTn7XfaiKFtzF";
const TOOLS_DOC = "https://claude.ai/artifact/DFgew5DKT27tv3DWU5fysC";
const SRC = "סבב מחקר 1, 5.12.2026";

const P_LEASH = "כלב מושך ברצועה / הליכה לא רגועה";
const P_LITTER = "ניקיון ארגז חול וריח";
const P_SHED = "נשירת שיער בבית";
const P_FLEAS = "פרעושים וקרציות";

const VERSION = 1;
const ITEMS = [
  {
    type: "problem", fields: {
      title: P_LEASH, niche: "pets", audience: "בעלי כלבים, בעיקר כלבים בינוניים וגדולים", severity: 4, regulated: "no", status: "open",
      spend_signal: "רתמה נגד משיכה מובילה ב-Amazon עם 186,066 דירוגים; מותג רתמות אחד מחזיק 7 מתוך 40 המודעות המובילות ב-TikTok בקטגוריית Pets (ארה״ב/בריטניה, 180 יום); \"אילוף כלבים\" = 20 בעניין יחסי ב-Google Trends ישראל.",
      failed_solutions: "התאמת מידה קשה (בין שתי מידות, רצועת צוואר שקשה לכוון, משתחררת עם הזמן); כלבים בורחים מהרתמה; הרתמה לבדה לא עוצרת משיכה, קונים אותה בתקווה לפתרון התנהגותי; פלסטיק ותפרים חלשים.",
      evidence: `${ROUND1}\nhttps://www.amazon.com/Rabbitgoo-Harness-Adjustable-Reflective-Material/dp/B01M6YASY1`,
      notes: "המועמד המוביל בסבב 1. כיוון מותג לבדיקה: \"הליכה רגועה\" (רתמה עם שתי נקודות חיבור + מדריך מידות בעברית + רצועה תואמת + תוכנית אימון קצרה בווידאו שלנו).",
    },
  },
  {
    type: "problem", fields: {
      title: P_LITTER, niche: "pets", audience: "בעלי חתולים", severity: 5, regulated: "maybe", status: "open",
      spend_signal: "8 מתוך 40 המודעות המובילות ב-TikTok (ארגזים אוטומטיים, חול אוטם); ארגז אוטומטי נמכר ב-200–300$ ולקוחות מוכנים לשלם 500–800$ על מותג אמין. \"חול לחתולים\" = 7 בעניין יחסי בישראל.",
      failed_solutions: "ארגזים אוטומטיים מתקלקלים תוך חודשים, בלי שירות, חלקים או הוראות מובנות; ריח בורח ממגירת הפסולת; אפליקציה לא אמינה; מקרה של כבל שהעלה עשן.",
      evidence: `${ROUND1}\nhttps://www.amazon.com/Cleanpethome-Cleaning-Automatic-Protection-Multiple/dp/B0BXRWGVHJ`,
      notes: "ארגז אוטומטי הוא מכשיר חשמלי גדול: משלוח יקר, החזרות קשות, וככל הנראה דרישות מכון התקנים (לא אומת).",
    },
  },
  {
    type: "problem", fields: {
      title: P_SHED, niche: "pets", audience: "בעלי כלבים וחתולים, משפחות עם אלרגיה", severity: 4, regulated: "no", status: "open",
      spend_signal: "6 מתוך 40 המודעות המובילות ב-TikTok (שואב טיפוח, מברשת אדים, מסיר שיער מספה); שואב טיפוח עם 14,232 דירוגים ב-Amazon; קונים כדי לחסוך בספר כלבים.",
      failed_solutions: "מברשות שלא אוספות שיער מת, מכל קטן, רעש שמפחיד את הכלב, עמידות חלשה (ראש תספורת נשבר, סוללה מתה אחרי 7 חודשים). אלרגיה לשיער בבית היא מניע רגשי חזק.",
      evidence: `${ROUND1}\nhttps://www.amazon.com/oneisall-Grooming-Grinder-Shedding-Cleaning/dp/B0BHYZV3HY`,
    },
  },
  {
    type: "problem", fields: {
      title: P_FLEAS, niche: "pets", audience: "בעלי כלבים וחתולים", severity: 5, regulated: "yes", status: "rejected",
      spend_signal: "הביקוש הגבוה ביותר בישראל: \"פרעושים\" = 41, \"קרציות\" = 10 בעניין יחסי; החיפוש הקשור המוביל הוא \"כדור נגד קרציות לכלב\".",
      failed_solutions: "רוב הפתרונות הם תכשירים ותרופות וטרינריות מוסדרות.",
      evidence: ROUND1,
      notes: "נפסל בשלב הזה: וטו רגולציה (מוצרים וטרינריים מוסדרים).",
    },
  },
  {
    type: "product", refs: { problem: P_LEASH }, fields: {
      name: "ערכת הליכה רגועה: רתמה עם שתי נקודות חיבור + מדריך מידות", stage: "research",
      c_pain: 4, c_spend: 5, c_demand_il: 4, c_margin: 3, c_brand: 4, c_gap: 3, c_regulatory: 5, c_shipping: 5,
      evidence: `סבב מחקר 1 (${ROUND1}): 186K דירוגים לרתמה מובילה; 7/40 מודעות TikTok מובילות; אילוף כלבים 20 בישראל. פער תחרותי 3 כברירת מחדל: עוד לא נבדקו מתחרים ישראלים. מרווח 3: עוד אין הצעת מחיר מספק.`,
      main_risk: "מרווח לא ידוע עד הצעת מחיר; תחרות ישראלית לא נבדקה.",
      cheapest_test: "בדיקת מתחרים ישראלים (Minea + ספריית המודעות של Meta), הצעת מחיר מספק, ואז ניסוי מודעות קטן לדף נחיתה.",
    },
  },
  {
    type: "product", refs: { problem: P_LITTER }, fields: {
      name: "ארגז חול אוטומטי לחתולים", stage: "research",
      c_pain: 5, c_spend: 5, c_demand_il: 3, c_margin: 3, c_brand: 3, c_gap: 4, c_regulatory: 2, c_shipping: 1,
      evidence: `סבב מחקר 1 (${ROUND1}): 8/40 מודעות TikTok מובילות; ביקורות על תקלות ושירות; מחיר 200–300$.`,
      main_risk: "מכשיר חשמלי גדול: משלוח, החזרות ודרישות תקינה. ציון משלוח 1 (לא וטו, אבל סיכון גבוה).",
      cheapest_test: "לאמת דרישות מכון התקנים ועלות משלוח לישראל לפני כל השקעה.",
    },
  },
  {
    type: "product", refs: { problem: P_SHED }, fields: {
      name: "שואב טיפוח שקט לכלבים", stage: "research",
      c_pain: 4, c_spend: 4, c_demand_il: 2, c_margin: 4, c_brand: 4, c_gap: 3, c_regulatory: 4, c_shipping: 3,
      evidence: `סבב מחקר 1 (${ROUND1}): 6/40 מודעות TikTok; 14K דירוגים לשואב מוביל; ביקוש ישראלי נמוך לביטויים.`,
      main_risk: "ביקוש חיפוש נמוך בישראל; עמידות ורעש הם הכאבים, אז איכות הספק קריטית.",
      cheapest_test: "דגימת 2–3 ספקים לבדיקת רעש ועמידות.",
    },
  },
  {
    type: "product", refs: { problem: P_FLEAS }, fields: {
      name: "פתרון פרעושים וקרציות", stage: "killed",
      c_pain: 5, c_spend: 4, c_demand_il: 5, c_margin: 3, c_brand: 3, c_gap: 2, c_regulatory: 1, c_shipping: 4,
      evidence: `סבב מחקר 1 (${ROUND1}).`, main_risk: "תכשירים וטרינריים מוסדרים: וטו רגולציה.",
    },
  },
  { type: "learning", fields: { topic: "research", confidence: "medium", source: SRC, evidence: ROUND1, insight: "בישראל מחפשים את הקטגוריה (\"אילוף כלבים\", \"מיטה לכלב\") ולא את הבעיה המנוסחת: ביטויים ארוכים כמו \"כלב מושך ברצועה\" כמעט לא מחופשים בעברית. המסר והמודעות יכולים לדבר על הבעיה, אבל מילות המפתח צריכות להיות של הקטגוריה." } },
  { type: "learning", fields: { topic: "research", confidence: "medium", source: SRC, evidence: ROUND1, insight: "מודעות מוצר ישיר עם מטרת מכירה ב-TikTok Pets מתרכזות בשלוש קטגוריות: ארגז חול וריח, נשירת שיער, וציוד הליכה. מזון ותוספים הם בעיקר מודעות מותג." } },
  { type: "learning", fields: { topic: "product", confidence: "high", source: SRC, evidence: ROUND1, insight: "תכשירים נגד פרעושים וקרציות הם מוצרים וטרינריים מוסדרים: הביקוש הגבוה ביותר בישראל, אבל וטו רגולציה לדרופשיפינג." } },
  { type: "learning", fields: { topic: "research", confidence: "high", source: SRC, evidence: TOOLS_DOC, insight: "בתוכנית החינמית של Apify, actor הביקורות של Amazon מוגבל ל-10 ביקורות למוצר בהרצה. כריית כאבים רחבה (5–10 מוצרים לכיוון) דורשת מסלול Starter (19$)." } },
  { type: "learning", fields: { topic: "research", confidence: "high", source: "החלטת כלי מחקר, 5.12.2026", evidence: TOOLS_DOC, insight: "תנאי השימוש של Meta (3.2.3) אוסרים איסוף אוטומטי בלי רשות, ו-Ad Library API מחזיר מודעות מסחריות רק אם הגיעו לאיחוד האירופי (מודעות ישראליות בלבד חסרות). לא סורקים את Meta מחשבון המודעות." } },
  { type: "learning", fields: { topic: "product", confidence: "medium", source: "החלטת כלי מחקר, 5.12.2026", evidence: TOOLS_DOC, insight: "רגולציה בישראל: קוסמטיקה דורשת הודעה למשרד הבריאות ורישום עוסק (קשה בדרופשיפינג טהור); טענות בריאות מפוקחות; אביזרים לחיות מחמד הם הקטגוריה הכי פחות מוסדרת." } },
  { type: "task", fields: { title: "בדיקת מתחרים ישראלים בשלושת הכיוונים (מי מפרסם, מחירים, כמה זמן המודעות רצות)", area: "research", status: "todo", notes: "Minea וספריית המודעות של Meta (צפייה ידנית בלבד). מעדכן את ציון הפער התחרותי." } },
  { type: "task", fields: { title: "להרחיב כריית כאבים ל-5–10 מוצרים לכל כיוון", area: "research", status: "waiting", notes: "דורש שדרוג Apify ל-Starter (19$) בגלל מגבלת 10 הביקורות." } },
  { type: "task", fields: { title: "בדיקת ספקים, עלויות משלוח לישראל וזמני אספקה לערכת ההליכה הרגועה", area: "product", status: "todo" } },
  { type: "task", fields: { title: "להעביר את 7 המודעות של מותג הרתמה המוביל דרך hook-dna (מבנה בלבד)", area: "creative", status: "todo" } },
  { type: "task", fields: { title: "להרשם ל-Minea ול-Kalodata (ניסיון)", area: "research", status: "todo", notes: "חלק מחבילת כלי המחקר שנבחרה." } },
  { type: "task", fields: { title: "פריסת Store HQ ל-Vercel, חיבור Upstash והוספת המפתחות", area: "ops", status: "doing" } },
  { type: "task", fields: { title: "לחבר את Store HQ ל-Claude כ-Connector", area: "ops", status: "todo" } },
];

module.exports = { VERSION, ITEMS };
