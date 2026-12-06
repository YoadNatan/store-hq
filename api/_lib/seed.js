// Store HQ · the project's opening data: what the dropshipping project found before Store HQ existed (research round 1
// on pets, 5 December 2026, https://claude.ai/artifact/1BNhEmbNgmTn7XfaiKFtzF, and the research-tools decision
// https://claude.ai/artifact/DFgew5DKT27tv3DWU5fysC). Imported once, the first time the owner opens the app
// (cfg "seeded"); importing again updates the same records instead of duplicating them.
"use strict";
const ROUND1 = "https://claude.ai/artifact/1BNhEmbNgmTn7XfaiKFtzF";
const TOOLS_DOC = "https://claude.ai/artifact/DFgew5DKT27tv3DWU5fysC";
const SRC = "סבב מחקר 1, 5.12.2026";
const SRC2 = "סבב מחקר 2 (כיוון הליכה רגועה), 5.12.2026";

const P_LEASH = "כלב מושך ברצועה / הליכה לא רגועה";
const P_LITTER = "ניקיון ארגז חול וריח";
const P_SHED = "נשירת שיער בבית";
const P_FLEAS = "פרעושים וקרציות";

const VERSION = 4;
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
      name: "ערכת הליכה רגועה: רתמה עם שתי נקודות חיבור + מדריך מידות", stage: "research", price: 169,
      c_pain: 4, c_spend: 5, c_demand_il: 4, c_margin: 4, c_brand: 4, c_gap: 4, c_regulatory: 5, c_shipping: 4,
      evidence: `סבב 1 (${ROUND1}): 186K דירוגים לרתמה מובילה; 7/40 מודעות TikTok מובילות; אילוף כלבים 20 בישראל.\nסבב 2: בישראל רתמות נגד משיכה בשוק ההמוני 40–80 ₪ (Zap: Ferplast, DOCO, Easy Leader) ופרימיום 179–375 ₪ (FASS-K9, Julius-K9 IDC 279 ₪). אף מוכר ישראלי לא מצרף תוכנית אימון, ו-FASS-K9 עצמם כותבים שהרתמה לבדה לא עוצרת משיכה → פער 4. ספק: רתמות ב-AliExpress ב-3.3–6.3$ עם אלפי מכירות. כלכלה גסה לערכה ב-169 ₪: כ-88 ₪ להזמנה לפני פרסום → מרווח 4. משלוח 4 (במקום 5): סיכון החלפות מידה בדרופשיפינג.`,
      main_risk: "החלפות מידה בדרופשיפינג; CPA לא נבדק (ההנחה של 60 ₪ להזמנה היא השערה).",
      cheapest_test: "בדיקת מודעות ישראליות של מוכרי רתמות (Minea), דוגמאות מספקים ובדיקת זמן משלוח, ושאלון מידות; אחר כך ניסוי מודעות קטן לדף נחיתה ב-169 ₪.",
      notes: "ערכה מוצעת: רתמה + רצועה + מדריך מידות בעברית + סרטון אימון קצר שלנו. לפי סבב 2: כ-28 ₪ רווח להזמנה אחרי CPA משוער של 60 ₪ (לא נבדק).",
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
  { type: "hook", refs: { pain: P_LEASH }, fields: { template: "עדות חרטה: \"אם הייתי יודע על [פתרון] קודם…\" ואז לפני/אחרי של [הבעיה]", hook_type: "social_proof", proof: "testimonial", source: "competitor", notes: `${SRC2}. מבנה בלבד, מכותרות של מודעות מובילות בארה״ב (אין תמלולים).` } },
  { type: "hook", refs: { pain: P_LEASH }, fields: { template: "זהות: \"שדרג את הציוד של הכלב שלך\" ואז הצגת [המוצר] כחלק מאורח חיים", hook_type: "bold_claim", proof: "demo", source: "competitor", notes: `${SRC2}. מבנה בלבד.` } },
  { type: "hook", refs: { pain: P_LEASH }, fields: { template: "ניפוץ מיתוס: \"[אמונה נפוצה] לא נכונה\" ואז הסבר קצר של [המנגנון] והפתרון", hook_type: "curiosity_gap", proof: "expert", source: "competitor", notes: `${SRC2}. מבנה בלבד. מתאים לזווית \"הרתמה לבדה לא מספיקה\".` } },
  { type: "learning", fields: { topic: "product", confidence: "medium", source: SRC2, insight: "שוק הרתמות בישראל מחולק להמוני (40–80 ₪) ולפרימיום (179–375 ₪), ואף מוכר לא מצרף תוכנית אימון. ערכה ב-169 ₪ עם מדריך מידות ואימון בעברית יושבת בפער שבין השניים." } },
  { type: "learning", fields: { topic: "research", confidence: "high", source: SRC2, insight: "ב-actor של TikTok Creative Center ‏(codebyte), הסינון לפי search_query מחזיר תוצאות לא רלוונטיות, ושדות analytics ו-voice_over חוזרים ריקים. אפשר לחלץ ממנו רק כותרות ומדדי חשיפה, לא תמלולים." } },
  { type: "learning", fields: { topic: "ops", confidence: "medium", source: SRC2, insight: "בדרופשיפינג של רתמות, הסיכון התפעולי העיקרי הוא החלפות מידה. שאלון מידות טוב ומדריך בעברית הם גם הפתרון התפעולי וגם חלק מההבטחה השיווקית." } },
  { type: "task", fields: { title: "בדיקת מודעות Meta ישראליות של מוכרי רתמות (Minea)", area: "research", status: "todo", notes: SRC2 } },
  { type: "task", fields: { title: "הזמנת דוגמאות מספקי רתמות ובדיקת זמן משלוח לישראל", area: "product", status: "todo", notes: `${SRC2}. AliExpress 3.3–6.3$.` } },
  { type: "task", fields: { title: "עיצוב שאלון מידות לרתמה", area: "store", status: "todo", notes: `${SRC2}. מוריד החלפות מידה.` } },
  { type: "task", fields: { title: "בדיקת מתחרים ישראלים בשלושת הכיוונים (מי מפרסם, מחירים, כמה זמן המודעות רצות)", area: "research", status: "todo", notes: "Minea וספריית המודעות של Meta (צפייה ידנית בלבד). מעדכן את ציון הפער התחרותי." } },
  { type: "task", fields: { title: "להרחיב כריית כאבים ל-5–10 מוצרים לכל כיוון", area: "research", status: "waiting", notes: "דורש שדרוג Apify ל-Starter (19$) בגלל מגבלת 10 הביקורות." } },
  { type: "task", fields: { title: "בדיקת ספקים, עלויות משלוח לישראל וזמני אספקה לערכת ההליכה הרגועה", area: "product", status: "todo" } },
  { type: "task", fields: { title: "להעביר את 7 המודעות של מותג הרתמה המוביל דרך hook-dna (מבנה בלבד)", area: "creative", status: "todo" } },
  { type: "task", fields: { title: "להרשם ל-Minea ול-Kalodata (ניסיון)", area: "research", status: "todo", notes: "חלק מחבילת כלי המחקר שנבחרה." } },
  { type: "task", fields: { title: "פריסת Store HQ ל-Vercel, חיבור Upstash והוספת המפתחות", area: "ops", status: "doing" } },
  { type: "task", fields: { title: "לחבר את Store HQ ל-Claude כ-Connector", area: "ops", status: "todo" } },
];


// v3 (5 December 2026): every manual step prepared for the owner as an action ("מוכן לביצוע"), and the questions each
// product's suppliers get. Imported on its own (only batches newer than the deployment's version), so the v1/v2 items
// above don't overwrite what changed since.
const APP = "https://store-hq-blue.vercel.app";
const ADLIB = (q) => `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=IL&media_type=all&search_type=keyword_unordered&q=${encodeURIComponent(q)}`;
const NO_SECRETS = "אל תקליד סיסמאות, מספרי זהות, מספרי כרטיס או חשבון בנק: אם צריך, עצור ובקש ממני. עצור לפני כל שליחה, תשלום או אישור תנאים, והראה לי מה מולא.";
const V3 = [
  { type: "product", fields: { name: "ערכת הליכה רגועה: רתמה עם שתי נקודות חיבור + מדריך מידות", supplier_questions: [
    "Please send the size chart in centimeters for every size: chest girth min–max and neck girth min–max, as measured on the actual product.",
    "Does the harness have both a front (chest) D-ring and a back D-ring for the leash?",
    "How many adjustment points does it have (we look for 4–5: neck separately from chest)? Is there a buckle at the neck?",
    "Which sizes do you stock (XS–XL or more), and are sizes overlapping?",
    "Is the product and its packaging free of any brand name or logo (so we can add our own insert card)?",
    "Do you also sell a matching leash we can ship in the same parcel?",
  ].join("\n") } },
  { type: "product", fields: { name: "שואב טיפוח שקט לכלבים", supplier_questions: [
    "Is the unit 220–240V / 50Hz, and can it come with an Israeli plug (type H) or a type C plug?",
    "What is the measured noise level in dB, the suction power (Pa) and the dust container volume?",
    "Is there a lithium battery inside (shipping restrictions)? What are the packed weight and box size per unit?",
    "What warranty do you give, and can you supply spare parts (brushes, filters, clipper blades)?",
    "Which safety certificates does it have (CE, LVD, EMC, RoHS)? Please send copies.",
    "Can it ship without any brand name or logo on the device and the box?",
  ].join("\n") } },
  { type: "action", refs: { task: "פתיחת עוסק מורשה ובחירת רו״ח" }, fields: {
    title: "לפתוח תיק עוסק מורשה (וביטוח לאומי באותו תהליך)", kind: "signup", status: "ready", area: "ops", due: "2026-12-14", minutes: 30,
    why: "בלי עוסק מורשה אי אפשר לפתוח סליקה, חשבון בנק עסקי וחשבונית לכל הזמנה. עוסק פטור לא מתאים: התקרה ב-2026 היא 122,833 ₪ בשנה, והיעד גבוה בהרבה.",
    steps: "1. לפתוח את השירות המקוון (קישור ראשון) ולהזדהות בהזדהות הלאומית (רק את/ה).\n2. לבחור **עוסק מורשה** ולהעתיק את הערכים מלמטה.\n3. לסמן את האפשרות לפתוח גם תיק בביטוח לאומי: לפי ביטוח לאומי, כך שני התיקים נפתחים בתהליך אחד.\n4. לצרף את המסמכים שהטופס מבקש, ולשלוח.\n5. כשמגיע אישור הפתיחה: לסמן כאן \"בוצע\" ולכתוב את מספר העוסק בהערה (מספר עוסק הוא ציבורי, לא סוד).\nלא ברור אם התהליך פותח גם תיק במס הכנסה: זו אחת השאלות לרו״ח (פעולה נפרדת).",
    links: "בקשה לפתיחת תיק עוסק מורשה (טופס 821) | https://www.gov.il/he/service/vat-821\nביטוח לאומי: פתיחת תיק עצמאי | https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/howtoregister.aspx",
    prefill: "סוג התיק: עוסק מורשה\nתחום הפעילות: מסחר מקוון: חנות אינטרנט למוצרים לחיות מחמד (דרופשיפינג, משלוח ישיר מהספק ללקוח)\nמחזור שנתי צפוי: מעל 122,833 ₪ (תקרת עוסק פטור 2026)\nמקום העסק: כתובת המגורים (אין משרד או מחסן)\nעובדים: אין",
    browser_prompt: `פתח את https://www.gov.il/he/service/vat-821 ועבור איתי על טופס פתיחת תיק עוסק מורשה. את ההזדהות אני עושה בעצמי. מלא רק את הערכים העסקיים שאתן לך (תחום פעילות, מחזור צפוי, מקום העסק), וסמן גם פתיחת תיק בביטוח לאומי אם האפשרות מופיעה. ${NO_SECRETS}`,
  } },
  { type: "action", refs: { task: "שאלות לרו״ח: מע״מ בדרופשיפינג, יבוא אישי (פטור 75$), מע״מ על שירותים מחו״ל, מקדמות" }, fields: {
    title: "לשלוח לרו״ח (או ל-2–3 רו״ח לבחירה) את השאלות ובקשת הצעת מחיר", kind: "outreach", status: "needs_approval", area: "ops", due: "2026-12-12", minutes: 3, channel: "email",
    why: "צריך תשובה בכתב לפני המכירה הראשונה, וגם רו״ח שילווה את העסק. אותה הודעה משמשת להשוואת הצעות.",
    steps: "1. להוסיף בשדה \"אל\" את כתובת הרו״ח (אפשר כמה, אחד בכל פעם).\n2. אחרי האישור: \"לפתוח ב-Gmail\", לבדוק ולשלוח.\n3. כשמגיעה תשובה: להדביק אותה כאן, והיא נשמרת בתיק.",
    subject: "פנייה לליווי עסק חדש: חנות אונליין (דרופשיפינג) ושאלות מקדימות",
    message: "שלום,\n\nאני פותח עסק חדש: חנות אינטרנט בשופיפיי למוצרים לחיות מחמד, בשיטת דרופשיפינג (הלקוח בישראל מזמין, והספק בחו״ל שולח אליו ישירות). אני נרשם כעוסק מורשה. מחזור צפוי בשנה הראשונה: מעל תקרת עוסק פטור.\n\nאשמח להצעת מחיר לליווי שוטף (הנהלת חשבונות, דוחות מע״מ, מקדמות ודוח שנתי), ולתשובה על השאלות האלה:\n1. איך מחושב המע״מ על מכירה ללקוח בישראל כשהמוצר נשלח ישירות מהספק בחו״ל? מי נחשב היבואן?\n2. פטור יבוא אישי עד 75$: האם הוא חל על הלקוח במשלוח כזה, ומה קורה מעל הסכום?\n3. מע״מ על שירותים מחו״ל (Shopify, פרסום ב-Meta וב-TikTok, אפליקציות): האם אני צריך לדווח עליו בעצמי (חיוב עצמי)?\n4. מקדמות מס הכנסה וביטוח לאומי בשנה הראשונה: איך קובעים אותן?\n5. האם פתיחת תיק עוסק מורשה באתר רשות המסים פותחת גם תיק במס הכנסה, או שצריך בנפרד?\n6. אני מתכנן חשבונית אוטומטית לכל הזמנה דרך morning: זה מתאים לך?\n7. מתי כדאי לשקול חברה בע״מ במקום עוסק מורשה?\n\nתודה רבה,",
  } },
  { type: "action", refs: { task: "חשבון בנק עסקי וכרטיס אשראי נפרד לפרסום ולספקים" }, fields: {
    title: "לפתוח חשבון בנק עסקי וכרטיס אשראי נפרד לפרסום ולספקים", kind: "config", status: "ready", area: "ops", due: "2026-12-14", minutes: 45,
    why: "הכסף של העסק נפרד מהפרטי: חברת הסליקה מעבירה לכאן, ומכאן משלמים על פרסום וספקים. כרטיס נפרד מאפשר לשומר התקציב לראות רק הוצאות של העסק.",
    steps: "1. אחרי שתיק העוסק נפתח (פעולה קודמת).\n2. לבחור בנק (עדיף זה שכבר יש לך בו חשבון פרטי: הכי מהיר) ולקבוע פגישה או לפתוח באפליקציה.\n3. לבקש: חשבון עסקי, כרטיס אשראי לחיובים בדולרים (פרסום וספקים), גישה לאפליקציה.\n4. לשאול על עמלות המרת מט״ח בכרטיס: רוב ההוצאות בדולרים.\n5. לסמן כאן \"בוצע\". את אישור ניהול החשבון שומרים להעלאה לחברת הסליקה.",
    prefill: "מטרת החשבון: הכנסות מחנות אונליין (סליקה) והוצאות פרסום וספקים בחו״ל\nמחזור צפוי: מעל 122,833 ₪ בשנה\nצורך: כרטיס אשראי לחיובים בדולרים",
  } },
  { type: "action", refs: { task: "פתיחת Meta Business, TikTok for Business ו-Google Ads/Merchant Center על שם העסק" }, fields: {
    title: "לפתוח Meta Business, TikTok Business Center ו-Google Merchant Center", kind: "signup", status: "ready", area: "campaigns", due: "2026-12-14", minutes: 25,
    why: "חשבונות עסקיים מאומתים לוקחים זמן לאשר, ובלעדיהם אין מודעות ואין פיקסל. עדיף לפתוח עכשיו, לפני שיש מה לפרסם.",
    steps: "1. Meta: ליצור Business portfolio, ואז חשבון מודעות במטבע ILS ובאזור הזמן של ירושלים. מטבע ואזור זמן של חשבון מודעות אי אפשר לשנות אחר כך.\n2. להפעיל אימות דו-שלבי בכל אחד מהחשבונות.\n3. TikTok: Business Center, ואז חשבון מודעות באותן הגדרות.\n4. Google: Merchant Center (לשופינג), אחר כך Google Ads.\n5. להוסיף את איתי כמנהל בכל אחד.\n6. לסמן כאן \"בוצע\" ולכתוב בהערה את מזהי החשבונות (לא סיסמאות).",
    links: "Meta Business | https://business.facebook.com/\nTikTok Business Center | https://business.tiktok.com/\nGoogle Merchant Center | https://merchants.google.com/\nGoogle Ads | https://ads.google.com/",
    prefill: "מדינה: ישראל\nמטבע: ILS (שקל)\nאזור זמן: Asia/Jerusalem (GMT+2/+3)\nתחום: Pet supplies / E-commerce\nשם העסק: יעודכן אחרי בחירת שם המותג (אפשר להתחיל עם שמך ולשנות)",
    browser_prompt: `עזור לי לפתוח Business portfolio ב-https://business.facebook.com/ וחשבון מודעות במטבע ILS ובאזור הזמן Asia/Jerusalem, ואחר כך Business Center ב-https://business.tiktok.com/ באותן הגדרות. אני מתחבר בעצמי. ${NO_SECRETS}`,
  } },
  { type: "action", refs: { task: "הקמת Shopify Basic עם תבנית RTL" }, fields: {
    title: "לפתוח את חנות השופיפיי (ניסיון חינם, ואז Basic)", kind: "signup", status: "ready", area: "store", due: "2026-12-26", minutes: 15,
    why: "כל השאר (מוצרים כטיוטה, סליקה, חשבוניות, אפליקציות ספקים ודוגמאות דרך BuckyDrop/HyperSKU) תלוי בחנות. Basic עולה 29$ לחודש בתשלום שנתי או 39$ חודשי.",
    steps: "1. להירשם (קישור), לבחור ישראל ומטבע שקל.\n2. שפת החנות: עברית (זה צעד שלך, אי אפשר דרך ה-API).\n3. לא לבחור תוכנית עדיין: ניסיון חינם מספיק עד שהכל מוכן. התשלום רק אחרי אישור כסף.\n4. לכתוב בהערה את כתובת ה-myshopify.com של החנות.\n5. אחרי זה: פעולת חיבור Store HQ לשופיפיי.",
    links: "הרשמה ל-Shopify | https://www.shopify.com/free-trial",
    prefill: "מדינה: Israel\nמטבע: ILS\nשפת החנות: עברית\nסוג העסק: Online store, pet supplies\nתוכנית מומלצת: Basic (29$ לחודש בשנתי, 39$ בחודשי)",
    browser_prompt: `פתח את https://www.shopify.com/free-trial ועזור לי לפתוח חנות: ישראל, ILS, עברית. אני מקליד את המייל והסיסמה בעצמי. אל תבחר תוכנית בתשלום. ${NO_SECRETS}`,
  } },
  { type: "action", refs: { task: "לחבר את Shopify ל-Store HQ (SHOPIFY_STORE ו-SHOPIFY_ADMIN_TOKEN)" }, fields: {
    title: "לחבר את Store HQ לחנות (אפליקציה ב-Dev Dashboard ושני מפתחות ב-Vercel)", kind: "config", status: "ready", area: "store", minutes: 10,
    why: "בלי החיבור הסוכנים לא רואים הזמנות ולא יכולים להכין מוצרים כטיוטה. מאז 2026 חנות חדשה לא מקבלת טוקן קבוע, ולכן החיבור עובר דרך אפליקציה. דורש את עדכון השופיפיי (PR #7) ואת החנות.",
    steps: "1. ב-Dev Dashboard: ליצור אפליקציה, להדביק את כתובת החזרה מלמטה.\n2. להעתיק את Client ID ואת Client secret.\n3. ב-Vercel (קישור): להוסיף את שני המשתנים בשמות שלמטה, ל-Production, ולפרוס מחדש. ההוספה היא צעד שלך.\n4. ב-Store HQ: בדף המותג ללחוץ \"חיבור לשופיפיי\".",
    links: `Shopify Dev Dashboard | https://dev.shopify.com/dashboard\nמשתני הסביבה ב-Vercel | https://vercel.com/yoadnatans-projects/store-hq/settings/environment-variables`,
    prefill: `כתובת החזרה (Redirect URL): ${APP}/shopify/callback\nשם המשתנה ל-Client ID: SHOPIFY_CLIENT_ID\nשם המשתנה ל-Client secret: SHOPIFY_CLIENT_SECRET`,
  } },
  { type: "action", refs: { task: "שעון הסוכנים: להריץ את tick כל שעה במקום פעם ביום" }, fields: {
    title: "לוודא שהשעון השעתי של הסוכנים רץ (סוד CRON_SECRET ב-GitHub)", kind: "check", status: "ready", area: "ops", minutes: 3,
    why: "בלי הסוד, GitHub Actions לא יכול להפעיל את הסוכנים כל שעה, והם רצים רק פעם ביום.",
    steps: "1. לפתוח את ריצות השעון (קישור ראשון). אם הריצות האחרונות ירוקות: לסמן \"בוצע\".\n2. אם הן נכשלות: ב-Vercel להעתיק את הערך של CRON_SECRET. אם הוא מוסתר (Sensitive), ליצור ערך אקראי חדש ולשמור אותו גם ב-Vercel.\n3. ב-GitHub (קישור שני): סוד חדש בשם CRON_SECRET עם אותו ערך.\n4. להריץ את ה-workflow ידנית (Run workflow) ולבדוק שהוא ירוק.",
    links: "ריצות השעון ב-GitHub | https://github.com/YoadNatan/store-hq/actions/workflows/tick.yml\nסוד חדש ב-GitHub | https://github.com/YoadNatan/store-hq/settings/secrets/actions/new\nמשתני הסביבה ב-Vercel | https://vercel.com/yoadnatans-projects/store-hq/settings/environment-variables",
    prefill: "שם הסוד: CRON_SECRET",
  } },
  { type: "action", fields: {
    title: "לשלוח לאיתי את קישור ההצטרפות ל-Store HQ", kind: "config", status: "ready", area: "ops", minutes: 2,
    why: "איתי מנהל עם כל ההרשאות, אבל הוא נכנס רק דרך קישור הזמנה אישי (פעם אחת, 7 ימים).",
    steps: "1. לפתוח את מסך המשתמשים (קישור).\n2. ללחוץ על איתי, ואז \"קישור הזמנה\" (או \"קישור חדש\" אם עבר שבוע).\n3. \"שיתוף\" או \"העתקה\" ולשלוח לו בוואטסאפ.\n4. לסמן כאן \"בוצע\".",
    links: `המשתמשים ב-Store HQ | ${APP}/#users`,
  } },
  { type: "action", refs: { task: "בדיקת מודעות Meta ישראליות של מוכרי רתמות (Minea)" }, fields: {
    title: "לבדוק בספריית המודעות של Meta מי מפרסם רתמות בישראל", kind: "check", status: "ready", area: "research", due: "2026-12-17", minutes: 10,
    why: "זה מכריע את ציון הפער התחרותי של ערכת ההליכה. הסוכנים לא יכולים לסרוק את ספריית המודעות, אבל צפייה שלך (או של Claude בדפדפן שלך) כן.",
    steps: "1. לפתוח כל קישור (החיפוש כבר מוגדר לישראל ולמודעות פעילות).\n2. לרשום רק מספרים ומבנה: כמה מפרסמים ישראליים, כמה מודעות פעילות, מאיזה תאריך המודעה הוותיקה רצה, סוג ההוק והפורמט.\n3. בלי ניסוחים, בלי צילומי מסך, בלי שמות מותג בהערות.\n4. להדביק את הסיכום בתוצאה ולסמן \"בוצע\".",
    links: [["רתמה לכלב", "רתמה לכלב"], ["רתמה נגד משיכה", "רתמה נגד משיכה"], ["אילוף הליכה", "אילוף הליכה"], ["no pull harness (ישראל)", "no pull harness"]].map(([t, q]) => `${t} | ${ADLIB(q)}`).join("\n"),
    browser_prompt: "פתח כל אחד מהקישורים של ספריית המודעות של Meta (ישראל, מודעות פעילות). לכל חיפוש רשום: מספר מפרסמים שונים שמוכרים רתמות לכלבים, מספר מודעות פעילות לכל אחד, תאריך \"Started running on\" הוותיק ביותר, ולכל מפרסם את סוג ההוק (שאלה, לפני/אחרי, הדגמה, הוכחה חברתית וכו׳) והפורמט (וידאו UGC, תמונה, קרוסלה). אל תעתיק ניסוח, תמונות או שמות מותג, רק מספרים ומבנה מופשט. בסוף תן טבלה קצרה.",
  } },
  { type: "action", refs: { task: "נפחי חיפוש בעברית ב-Keyword Planner וב-Google Trends לרתמות ואילוף הליכה" }, fields: {
    title: "לבדוק נפחי חיפוש בעברית לרתמות ואילוף הליכה", kind: "check", status: "ready", area: "research", due: "2026-12-17", minutes: 10,
    why: "אבן דרך 1 (ביקוש בישראל אומת) צריכה נפח חיפוש בעברית. Keyword Planner דורש חשבון Google Ads, ולכן זה צעד בחשבון שלך.",
    steps: "1. Trends (קישור ראשון): להשוות את הביטויים בישראל ל-12 חודשים.\n2. Keyword Planner: \"Discover new keywords\", ישראל, עברית, להדביק את הביטויים מלמטה.\n3. להדביק בתוצאה את הנפח החודשי הממוצע לכל ביטוי ואת טווח העלות לקליק.",
    links: "Google Trends ישראל | https://trends.google.com/trends/explore?geo=IL&q=%D7%A8%D7%AA%D7%9E%D7%94%20%D7%9C%D7%9B%D7%9C%D7%91,%D7%90%D7%99%D7%9C%D7%95%D7%A3%20%D7%9B%D7%9C%D7%91%D7%99%D7%9D\nKeyword Planner | https://ads.google.com/aw/keywordplanner/home",
    prefill: "ביטויים: רתמה לכלב, רתמה נגד משיכה, רתמה לכלב גדול, כלב מושך ברצועה, אילוף הליכה ברצועה, אילוף כלבים\nמיקום: Israel\nשפה: Hebrew",
    browser_prompt: "פתח את Google Keyword Planner בחשבון Google Ads שלי (אני מתחבר בעצמי), בחר Discover new keywords, מיקום Israel ושפה Hebrew, והכנס את הביטויים: רתמה לכלב, רתמה נגד משיכה, רתמה לכלב גדול, כלב מושך ברצועה, אילוף הליכה ברצועה, אילוף כלבים. תן לי טבלה: ביטוי, חיפושים חודשיים ממוצעים, תחרות, טווח מחיר לקליק. אל תיצור קמפיין ואל תזין אמצעי תשלום.",
  } },
  { type: "action", refs: { task: "לבצע (אושר AP-002): החלפת דוגמאות המפעל (Altra, TIZE) ב־2–3 דוגמאות רתמה בלי מינימום הזמנה", supplier: "AliExpress: Bolux Official Store, רתמת וסט נגד משיכה עם פאץ׳ שם אישי" }, fields: {
    title: "להזמין 3 דוגמאות רתמה מ-AliExpress (אושר ב-AP-002, כ-110 ₪)", kind: "purchase", status: "ready", area: "product", minutes: 10,
    why: "הבעיה המרכזית היא התאמת המידה: מודדים את הדוגמאות בפועל מול טבלת הספק, ומהן בונים את מוצא המידה. התקציב כבר אושר.",
    steps: "1. לפתוח כל דף, לבחור מידה M (אמצע הטווח, כדי להשוות לטבלה) וצבע ניטרלי.\n2. לוודא שהכתובת למשלוח בישראל והמחיר הסופי כולל משלוח.\n3. רתמה שלישית: אחת שעוברת את רשימת הבדיקה (טבעת חזה וגב, 4+ נקודות כיוון, טבלת ס״מ). אפשר לבקש מהעוזר להציע.\n4. לשלם (צעד שלך) ולהדביק בתוצאה את מספרי ההזמנה ותאריכי ההגעה המשוערים.",
    links: "Bolux (SP-033) | https://he.aliexpress.com/item/4000473310633.html\nJTPAWS (SP-032) | https://he.aliexpress.com/item/1005006850095280.html",
    prefill: "מידה: M\nכמות: 1 מכל אחת",
    browser_prompt: `פתח את שני דפי המוצר ב-AliExpress (https://he.aliexpress.com/item/4000473310633.html ו-https://he.aliexpress.com/item/1005006850095280.html), בחר מידה M וצבע שחור או אפור, כמות 1, והוסף לסל. בדוק שהמשלוח לישראל והמחיר הסופי. עצור בדף התשלום ואל תשלם: אני משלם בעצמי. ${NO_SECRETS}`,
  } },
  { type: "action", refs: { task: "השוואת הצעות סליקה ישראלית ב-Shopify (Grow, PayPlus, Cardcom, Pelecard, Allpay)" }, fields: {
    title: "לבקש הצעות סליקה לשופיפיי (Grow, PayPlus, Pelecard, Allpay)", kind: "outreach", status: "needs_approval", area: "store", due: "2026-12-26", minutes: 5, channel: "email",
    why: "Shopify Payments לא פועל בישראל, ולכן צריך סולק ישראלי עם אפליקציה לשופיפיי. ההצעות (עמלה לעסקה, דמי חודשי, ביט ואפל פיי) קובעות חלק מהמרווח.",
    steps: "1. להוסיף בשדה \"אל\" את כתובת המכירות של כל חברה (מהאתר שלה), או להשתמש בטופס יצירת הקשר באתר עם אותה הודעה.\n2. אחרי האישור: לשלוח.\n3. להדביק כל תשובה כאן. העוזר משווה ומעדכן את המשימה.",
    links: "Grow באפליקציות של שופיפיי | https://apps.shopify.com/grow-payments\nPayPlus לשופיפיי | https://payplus.co.il/en/shopify\nPelecard באפליקציות של שופיפיי | https://apps.shopify.com/pelecard-payments\nAllpay באפליקציות של שופיפיי | https://apps.shopify.com/allpay-secure-payment",
    subject: "בקשת הצעת מחיר לסליקה בחנות Shopify חדשה",
    message: "שלום,\n\nאני פותח חנות Shopify חדשה בישראל (מוצרים לחיות מחמד), כעוסק מורשה. אשמח להצעת מחיר לסליקה:\n1. עמלה לעסקה בכרטיס אשראי, ובביט / Apple Pay / Google Pay.\n2. דמי מנוי חודשיים ודמי הקמה, אם יש.\n3. האם יש חיבור מלא לשופיפיי (אפליקציה) כולל החזרים מתוך שופיפיי?\n4. תשלומים: האם אפשר להציע ללקוח תשלומים, ובאיזו עלות?\n5. חשבונית: האם אתם מפיקים חשבונית אוטומטית לכל עסקה?\n6. כמה זמן לוקח לפתוח את החשבון, ואילו מסמכים צריך?\n7. מחזור צפוי בשנה הראשונה: מעל 122,000 ₪.\n\nתודה,",
  } },
  { type: "action", refs: { task: "חיבור morning לחשבונית אוטומטית לכל הזמנה" }, fields: {
    title: "לחבר את morning לשופיפיי (חשבונית אוטומטית לכל הזמנה)", kind: "config", status: "ready", area: "ops", due: "2027-01-05", minutes: 10,
    why: "חשבונית לכל הזמנה בלי עבודה ידנית. אחרי פתיחת העוסק והחנות.",
    steps: "1. חשבון ב-morning (אם עוד אין).\n2. להתקין את האפליקציה בשופיפיי (קישור) ולחבר לפי המדריך שלהם.\n3. לבצע רכישת ניסיון ולבדוק שהחשבונית יצאה.\n4. לסמן \"בוצע\".",
    links: "morning באפליקציות של שופיפיי | https://apps.shopify.com/green-invoice\nהמדריך של morning לחיבור שופיפיי | https://www.greeninvoice.co.il/help-center/connect-shopify/",
  } },
];


// v4 (5 December 2026): competitor research. The two sites the owner sent (ragli.co.il, dogo.co.il and its "Dogiz" brand
// page) and the direct competitor found on the way (Petrix), checked in the browser. Facts and our own summary only.
// Report: https://claude.ai/artifact/EAK9FQTxrTnWc2cyZRdvXW . The import also installs the competitor scout agent.
const CMP_DOC = "https://claude.ai/artifact/EAK9FQTxrTnWc2cyZRdvXW";
const KIT = "ערכת הליכה רגועה: רתמה עם שתי נקודות חיבור + מדריך מידות";
const V4 = [
  { type: "competitor", refs: { product: KIT, problem: P_LEASH }, fields: {
    name: "Petrix", url: "https://petrix.co.il/", market: "il", kind: "store", status: "direct", threat: 4, match: "רתמ|harness",
    positioning: "חנות Shopify ישראלית של אביזרי טיול מעוצבים בצבעים תואמים: סטים של רצועה, רתמה ותיק שקיות, קערות קרמיקה עם שם ותגי שם. המיצוב הוא עיצוב והתאמה, לא פתרון למשיכה.",
    offers: "משלוח חינם מעל 229 ₪; מתנה (תג שם) מעל 229 ₪; החלפת מידה על חשבונם; מחירי מבצע מול מחיר לפני הנחה; סטים.",
    free_shipping_over: 229, size_exchange: "free", size_guide: "cm_table", bundle: "yes", training: "no",
    ads_active: 2, ads_since: "2026-12-03", traffic: "215 מוצרים, רובם נוספו מיולי 2026 (התרחבות מהירה). מודעות Meta בישראל מ-3.12.2026.",
    strengths: "סט מלא במחיר אחד; משלוח חינם והחלפת מידה; טבלת מידות עם צוואר, חזה ומשקל בכל וריאנט; מגוון צבעים.",
    gaps: "אין אימון או הדרכה; אין מוצא מידה אינטראקטיבי; 4 מידות בלבד; ההבטחה היא עיצוב ולא הליכה רגועה. המחיר שלנו (169 ₪) נמוך מהסט שלהם (249–289 ₪).",
    evidence: `https://petrix.co.il/products.json (5.12.2026): 215 מוצרים, 29 עם רתמה, 36 סטים; סט רצועה+רתמה+תיק 249 ₪ (לפני הנחה 320).\nספריית המודעות של Meta, ישראל, "רתמה נגד משיכות": 2 מודעות פעילות מ-3.12.2026, סט מ-289 ₪ עם משלוח חינם.\n${CMP_DOC}`,
  } },
  { type: "competitor", refs: { product: KIT, problem: P_LEASH }, fields: {
    name: "DOGO (כולל המותג דוגיז)", url: "https://dogo.co.il/", market: "il", kind: "store", status: "indirect", threat: 3, match: "רתמ|harness",
    positioning: "חנות חיות פיזית ואונליין גדולה עם מותגים בינלאומיים מוכרים. \"דוגיז\" הוא עמוד מותג באתר (חטיפים, צעצועים, תיקי נשיאה), לא רתמות. ברתמות: מבחר רחב במחיר מלא, ובדף רתמה הם עצמם אומרים שרתמה היא כלי ולא פתרון למשיכה.",
    offers: "משלוח באותו יום עסקים במרכז, עד 5 ימי עסקים לשאר הארץ; הנחת כמות על חטיפים (6+ ו-10+); Apple Pay ו-Bit; אפשר להגיע לחנות.",
    shipping: "אותו יום במרכז (נתניה–רחובות), עד 5 ימי עסקים בשאר הארץ", returns: "ביטול לפי חוק (5% או 100 ₪, הנמוך); החלפה בשליח 29 ₪",
    size_exchange: "paid", size_guide: "basic", bundle: "no", training: "no", reviews_count: 0, ads_active: 0,
    traffic: "1,526 מוצרים; 0 ביקורות על 60 רתמות ורצועות; לא נמצאו מודעות פעילות לפי הדומיין.",
    strengths: "משלוח מהיר מאוד, חנות פיזית, מותגים מוכרים, 40 רתמות ב-59–609 ₪.",
    gaps: "אין ערכה, אין אימון, אין ביקורות, אין מוצא מידה. אנחנו זולים מרוב רתמות הנגד-משיכה שלהם (99–289 ₪) ומוסיפים תוכנית אימון.",
    evidence: `dogo.co.il WooCommerce Store API (5.12.2026): 1,526 מוצרים; 40 רתמות 59–609 ₪, חציון כ-219; עמוד דוגיז 138 מוצרים.\nhttps://dogo.co.il/faq ; https://dogo.co.il/terms\n${CMP_DOC}`,
    notes: "האתר חוסם קריאה מהשרת (Cloudflare). הבדיקה השבועית תעבור דרך בדיקה מוכנה בדפדפן.",
  } },
  { type: "competitor", refs: { problem: P_LEASH }, fields: {
    name: "רגלי", url: "https://ragli.co.il/", market: "il", kind: "content", status: "watching", threat: 1, match: "רתמ|רצוע|קולר",
    positioning: "פורטל תוכן לבעלי כלבים (מסלולי טיול, גינות כלבים, אימוץ, מאמרים) עם חנות קטנה של תכשיטים בהתאמה אישית, קולרים וצעצועי אימון. אחוז מכל רכישה נתרם לעמותות.",
    offers: "משלוח חינם מעל 250 ₪; תרומה לעמותות מכל רכישה.", free_shipping_over: 250, bundle: "no", training: "no", size_guide: "none", reviews_count: 11, ads_active: 0,
    traffic: "721 פוסטים, אבל החמישה האחרונים (2025–2026) הם ספאם קזינו; 10 מתוך 29 מוצרים במלאי. אתר מוזנח.",
    strengths: "תוכן מקומי רחב (גינות, מסלולים) עם ותק ב-SEO.",
    gaps: "לא מוכר רתמות; חנות דועכת. הזדמנות: תוכן מקורי שלנו על הליכה רגועה בגינות ובמסלולים.",
    evidence: `ragli.co.il/wp-json/wc/store/v1/products ו-/wp-json/wp/v2/posts (5.12.2026).\n${CMP_DOC}`, check_days: 30,
  } },
];

// Imports the opening data when this deployment hasn't yet (or has an older version). Called wherever the app is
// first reached: the page (api/app.js), Claude's connector (api/mcp.js) and the clock (api/tick.js). Costs one store
// read once done.
async function ensureSeed() {
  if ((process.env.SHQ_NO_SEED || "") === "1") return null;
  // The chief manager (once): upgrades "מנהל העסק" in place or installs it.
  await require("./agents.js").ensureChief("import").catch((e) => console.error("chief:", e && e.message));
  const S = require("./store.js");
  const M = require("./model.js");
  const done = await S.hget("cfg", "seeded");
  if (done && done.version >= VERSION) return null;
  if (!(await S.claim("lock:seed", { at: Date.now() }, 120))) return null;
  try {
    // Only the batches this deployment doesn't have yet, so older items don't overwrite later changes.
    const have = done ? Number(done.version) || 0 : 0;
    // V3 links to tasks by title; on a fresh store some of them don't exist, so those links stay empty.
    const items = [...(have < 2 ? ITEMS : []), ...(have < 3 ? V3.map((it) => ({ ...it, optional_refs: true })) : []), ...(have < 4 ? V4 : [])];
    const r = await M.importRecords(items, "import");
    // v4 brings the competitor scout agent (once; install() skips an agent that's already there).
    if (have < 4) await require("./agents.js").install("competitor_scout", "import").catch((e) => r.errors.push({ type: "agent", error: e.message }));
    await S.hset("cfg", "seeded", { version: VERSION, at: new Date().toISOString(), created: r.created, updated: r.updated, errors: r.errors.length });
    if (r.errors.length) console.error("seed errors:", JSON.stringify(r.errors).slice(0, 500));
    return r;
  } finally {
    await S.del("lock:seed");
  }
}

module.exports = { VERSION, ITEMS, V3, V4, ensureSeed };
