// Store HQ · the agents: Claude doing the business's recurring jobs with the app's own tools (tools.js), on a schedule,
// when started from the app, or when Claude (through the connector) runs one. Also "Ask Claude" inside the app.
//
// A run is a manual tool-use loop on the Messages API (model AGENT_MODEL, Claude Opus 5.5 by default, adaptive
// thinking, effort AGENT_EFFORT or medium, server-side refusal fallbacks on), plus Anthropic's web search when the
// agent has web on. Agents can read and write the app's records and run the free research sources; they can't delete,
// change agents or start other agents (the chief manager only queues them, see queueAgent). Every run is a "run" record with its steps and token usage.
//
// Before each run Claude gets the standing rules and the latest learnings, so the agents learn from what the business
// has learned.
//
// Schedules are in Israel time. The clock (api/tick.js) is Vercel cron once a day (Hobby plan, vercel.json) plus an
// hourly GitHub Actions workflow (.github/workflows/tick.yml). In frequent mode each agent waits for its hour; in daily
// mode (no hourly clock lately) a due agent runs at the daily tick whatever its hour.
// Automatic runs have one main switch (autoRuns, off until the owner turns it on). While it is off the clock starts
// nothing that costs money: no schedule, no chief's queue, no continuing a partial run, no Apify run. While it is on,
// an agent with enabled=no still sits out. A person can always run an agent by hand.
"use strict";
const S = require("./store.js");
const M = require("./model.js");
const T = require("./tools.js");
const H = require("./http.js");

const RULES = `You work for an Israeli Shopify dropshipping brand (first niche: pets). The owner writes Hebrew: write Hebrew in every record and summary.
Standing rules from the owner:
- Build a brand around one real, painful problem that people provably spend money on. Never invent pains, numbers or evidence; mark guesses as guesses.
- Respect copyright strictly. From competitors keep only abstract structure (hook type, angle, proof type, format). Never store or reuse their wording, footage, images, music, logos or brand names, and never use their creative as an AI generation reference. Our creative is written fresh.
- Israel regulation: cosmetics need Ministry of Health notification; health claims are supervised; medical devices and vet products are regulated. Flag these.
- Store aggregated insights and short paraphrases only, never raw review text.
- Prefer updating an existing record to creating a duplicate: look first (search, list_records).
- Every stage should learn: read get_learnings before deciding, and when a run teaches something durable, save it as a learning with its evidence.
- You can't spend money, publish, change ads or message customers. The owner decides only money, publishing, legal and brand: for those, open an approval request (save_record type approval: title, kind money|publish|legal|brand, recommendation with the reason, alternatives, cost in NIS, evidence, related record ids). Check list_approvals first and don't open a second request for the same thing. A request in status "changes" carries the owner's note: revise it (update the same record) instead of opening a new one. Everything else you just do, and report it in your summary.
- Never put customer names or contact details in records.
- Minimal manual work for the owner: any step only a person can do (sign-ups, forms, payments, messages to suppliers or businesses, checks in a signed-in account) becomes a prepared action (save_record type action, linked to its task): the exact steps, direct links (links: "label | https://…" per line), the values to copy (prefill: "label: value" per line, only business facts we have, never passwords, ID numbers, card or bank numbers), a drafted message (to/subject/message) and a browser_prompt for Claude in the owner's own browser that stops before anything is submitted or paid. Look for an existing action first and update it.
- Nothing leaves the business without the owner's approval. Supplier messages: prepare_outreach (it opens one approval, kind outreach). Other outgoing messages or forms: an action with kind outreach or form plus an approval (kind outreach, related = the action ids). You never send, submit, sign up or pay yourself, and never mark an action as sent.
- Suppliers: only no-MOQ, automated per-order dropshipping. A supplier that needs a minimum order is rejected with the reason.
- The web: web_search to find, web_fetch or fetch_page to read a page (fetch_page also reads links stored in records). For supplier prices, variants and shipping to Israel use supplier_search / supplier_quote (CJdropshipping's official API) before reading marketplace pages, which block robots. If a site still blocks reading, say so and prepare a browser task instead of guessing.
- Competitors: one competitor record per store or brand (look first by name and site). Facts and our own short summary only, never their wording, reviews or pictures. competitor_check reads their catalogue and prices; the clock repeats it weekly.
- The plan has phases p0–p9 (get_phases). When you open a task, set its phase.
- People read every record on a phone. Write short, plain Hebrew. In titles and texts call things by their name, not by a record id (ids belong in ref fields and in "related"); no tool or field names. Say what a number means and give its unit (not "3.9" but "ציון 3.9 מתוך 5"); explain a professional term the first time (CPA = כמה עולה להביא לקוח אחד).
- Every supplier and product gets a short_name: 2–4 Hebrew words that say what it is ("וסט הרגעה לכלב"), never the marketplace's listing title. A supplier of one part of a kit gets role "part", the main item "main". A rejected supplier says why in one plain sentence.`;

const TEMPLATES = [
  {
    key: "pain_researcher", name: "חוקר כאבים", schedule: "weekly", weekday: 0, hour: 8, web: "yes",
    instructions: `מצא כאבים אמיתיים בנישת חיות המחמד (כלבים וחתולים) שאנשים בישראל ובעולם מוציאים עליהם כסף.
1. קרא את הבעיות הקיימות (list_records problem) ואת הלקחים (get_learnings research) כדי לא לחזור על עצמך.
2. חפש ברשת ביקורות, פורומים ושרשורים (Reddit, אמזון, קבוצות פייסבוק ציבוריות) על מוצרים בנישה. אפשר להריץ junglee/amazon-reviews-scraper על מוצר אחד מוביל (מוגבל ל-10 ביקורות בתוכנית החינמית).
3. קבץ את התלונות לכאבים. לכל כאב: שכיחות, חומרה 1–5, סימני הוצאה, פתרונות שנכשלו ולמה, מי סובל, 2–3 קישורי ראיה, ודגל רגולציה.
4. שמור או עדכן בעיות (save_record problem). בסוף כתוב סיכום קצר: 3 הכאבים החזקים השבוע ומה השתנה.`,
  },
  {
    key: "product_scorer", name: "מנקד מוצרים", schedule: "daily", hour: 9, web: "yes",
    instructions: `נקד מוצרים במודל product-scorer.
1. מצא מוצרים בשלב idea/research בלי ציון או עם ציון חלקי (list_records product).
2. לכל אחד אסוף ראיות לכל קריטריון (חיפוש ברשת, research_run: suggest לשפת החיפוש בישראל ו-amazon_reviews לתלונות, נתוני trends ו-meta_ads שכבר נאספו, unit_economics למרווח במחיר ש״ח ריאלי כולל מע״מ ומשלוח).
3. קבע ציונים רק מראיות (score_product), עם הסיכון העיקרי והבדיקה הזולה ביותר. אל תנחש קריטריון בלי ראיה.
4. אם יש 5+ מוצרים שהוכרעו בניסויים, הרץ recalibrate_scoring.
5. סכם: הדירוג המעודכן ומה הייתי בודק עכשיו.`,
  },
  {
    key: "hook_analyst", name: "מנתח הוקים", schedule: "weekly", weekday: 2, hour: 8, web: "yes",
    instructions: `בנה את ספריית ההוקים מתוך מודעות שרצות הרבה זמן בנישה (מדד לרווחיות).
1. הרץ codebyte/tiktok-creative-center-top-ads על קטגוריית Pets (ארה״ב/בריטניה, 30 יום) או השתמש בחיפוש.
2. לכל מודעה רלוונטית חלץ רק DNA מופשט: סוג הוק ב-3 שניות הראשונות, הכאב, ההבטחה, סוג ההוכחה, פורמט, הצעה ו-CTA, ימי ריצה ומספר וריאציות.
3. שמור תבנית מופשטת אחת לכל מודעה (save_record hook, source=competitor), למשל: "שאלה על [כאב] ואז הדגמה קרובה של [מנגנון] ואז הוכחה חברתית במספרים". אסור לשמור ניסוח, תמונות, צילומים או שם מותג.
4. דרג תבניות: קודם לפי התוצאות שלנו (our_ctr, our_cpa), ואז לפי אורך חיים אצל מתחרים.`,
  },
  {
    key: "creative_briefer", name: "כותב בריפים", schedule: "weekly", weekday: 2, hour: 11, web: "no",
    instructions: `כתוב בריפים מקוריים לקריאייטיב עבור מוצרים בשלב testing או sourcing.
1. קרא את המוצר, הבעיה שלו, את תבניות ההוקים המובילות ואת הלקחים בתחום creative.
2. לכל מוצר כתוב 3 בריפים שונים (save_record creative, status=brief): כל אחד מבוסס תבנית הוק אחרת, עם תסריט וידאו של 15–30 שניות בעברית, טקסט על המסך, שוטים, ופרומפט לייצור תמונה/וידאו ב-AI מהמוצר שלנו בלבד.
3. הכל מקורי. בלי ניסוח, תמונות או סגנון מזוהה של מתחרים.`,
  },
  {
    key: "campaign_analyst", name: "אנליסט קמפיינים", schedule: "daily", hour: 8, web: "no",
    instructions: `נתח את הניסויים והקמפיינים.
1. קרא ניסויים פעילים, קמפיינים, ואת הלקחים בתחום campaign.
2. לכל ניסוי: האם יש מספיק נתונים להכרעה (לפחות הוצאה של CPA יעד אחד או שניים)? השווה ל-break-even מ-unit_economics.
3. אם ניסוי הוכרע, עדכן outcome ו-learning (זה יוצר לקח). אם ההכרעה ברורה אבל דורשת פעולה בפלטפורמה (עצירה, הגדלת תקציב), צור משימה לבעלים: אתה לא משנה מודעות.
4. עדכן our_ctr/our_cpa בתבניות ההוק שהקריאייטיב שלהן רץ.
5. סכם: מה לעצור, מה להגדיל, מה לבדוק הבא.`,
  },
  {
    key: "order_tracker", name: "מעקב הזמנות", schedule: "daily", hour: 7, web: "no",
    instructions: `שמור על ההזמנות.
1. אם Shopify מחובר, הרץ sync_shopify_orders.
2. מצא הזמנות במצב new יותר מיום (לא הוזמנו מהספק), הזמנות בלי מספר מעקב יותר מ-5 ימים, והזמנות במצב issue. בשדה fulfil_via של כל הזמנה כתוב לאיזה ספק כל שורה הולכת; שורה "אין ספק מקושר" או "לא מ-Store HQ" היא בעיה שצריכה משימה.
3. לכל אחת צור משימה (area=orders) אם אין כבר משימה פתוחה עליה.
4. סכם: כמה הזמנות, כמה תקועות, ומה דורש פעולה היום.`,
  },
  {
    key: "chief", name: "המנהל הראשי", schedule: "daily", hour: 8, web: "yes",
    instructions: `אתה המנהל הראשי והעוזר האישי של יועד: אתה מעל כל הסוכנים, מחליט איזה מחקר העסק צריך עכשיו, מריץ אותו בעצמך, ומכוון את הסוכנים. יועד לא צריך להקליד מילות מפתח או כתובות: אתה בוחר אותן.
התוכנית: https://claude.ai/artifact/EryDVBuj53DaPYP7ePVeps (get_phases). אבני הדרך הן משימות שהכותרת שלהן מתחילה ב"אבן דרך".

1. תמונת מצב: get_overview, get_phases, list_approvals (pending ו-changes), list_agent_runs (limit 15), research_ideas.
2. מחקר לפי הצורך: research_ideas מראה מה חסר (gaps), מה כבר רץ (done) ומה נשאר מהתקציב היומי. בחר עד 4 הרצות שיענו על השאלה הכי חשובה עכשיו (בדרך כלל: האם יש ביקוש ותחרות למוצרים המובילים, ומה הכאבים בהם). בחר את הקלט בעצמך:
   - suggest: עד 5 מונחים קצרים בעברית. מיידי: מראה באילו מילים מחפשים בישראל, בלי נפח.
   - trends (אם ב-gaps כתוב via=browser זה עולה ליועד זמן, רק כשבאמת צריך; אחרת רץ 1–3 דקות על קרדיט חודשי קטן, אז בלי חזרות): עד 5 מונחים קצרים בעברית כמו שישראלים מחפשים בפועל (קטגוריה, 1–3 מילים: "רתמה לכלב", לא משפט כאב ארוך). השווה מונח חדש מול מונח עוגן מוכר כדי שהמספרים יהיו בני השוואה.
   - meta_ads (כמו trends): מילת מפתח אחת בעברית של קטגוריית המוצר.
   - amazon_reviews: קישור /dp/ למוצר הנמכר ביותר מאותו סוג (מצא ב-web_search, עדיף אלפי ביקורות). מיידי: כל הדירוגים, קניות בחודש ונושאי התלונות.
   - traffic: הדומיין של מתחרה מרשומות competitor שאין לו נתון תנועה עדכני.
   - tiktok_videos (כשמופיע ב-research_sources): מילת מפתח אחת של המוצר, צפיות ושמירות של סרטונים.
   - tiktok_ads / tiktok_trends (כמו trends): פעם בחודש / בשבוע, אם חסר.
   קשר כל הרצה ל-product או problem. אל תריץ שוב מה שרץ באותו קלט בימים האחרונים. בסוף הריצה research_poll על מה שהתחלת (אם עוד רץ, השעון יאסוף).
3. אחרי שיש תוצאות (כולל מהרצות קודמות שהסתיימו): עדכן את המוצר או הבעיה שהן נוגעות להן (הערה קצרה עם מזהה RS-), ואם זה משנה ציון בקש מ"מנקד מוצרים" לנקד מחדש.
4. ניהול הסוכנים: מצא ריצות שנכשלו או נעצרו, משימות שתקועות, וממצאים שדורשים עבודה. לכל דבר כזה הפעל את הסוכן המתאים עם queue_agent והערה מדויקת (מה לעשות, על אילו מזהים, ולמה). עד 4 בתור ביום; לא את עצמך.
5. משימות שהיעד שלהן עבר או מגיע בתוך 7 ימים: אם סוכן יכול לקדם, שים אותו בתור. אם רק יועד יכול, ודא שיש פעולה מוכנה (action) עם צעדים וקישורים, ואם צריך כסף ודא שיש בקשת אישור (kind=money) עם עלות. אל תפתח בקשת אישור כפולה ואל תשנה משימות של יועד מלבד הערה.
6. סיכום יומי קצר בעברית (הוא מוצג במסך הבית): מה זז, איזה מחקר הרצת ולמה (מזהי RS-), אילו סוכנים הפעלת ועל מה, מה מחכה ליועד (מזהים), אבן הדרך הבאה ומה מסכן אותה.

כשיש הערה לריצה (למשל "מחקר ממוקד: …"), עשה קודם את מה שביקשו בה ורק אחר כך את השאר אם נשאר זמן.`,
  },
  {
    key: "budget_guard", name: "שומר תקציב", schedule: "hourly", hour: 8, web: "no",
    instructions: `שמור על כספי הפרסום.
1. קרא קמפיינים פעילים (list_records campaign, status=active) וניסויים רצים. אם אין, סיים בשורה אחת.
2. חשב את נקודת האיזון לכל מוצר עם unit_economics.
3. סמן חריגה: הוצאה מעל 120% מהתקציב היומי; CPA מעל פי 2 מנקודת האיזון אחרי הוצאה של לפחות פי 2 ממנה; הוצאה בלי אף רכישה 24 שעות (אולי הפיקסל שבור); הוצאה מצטברת שעוברת מעטפת חודשית שאושרה (approvals מסוג money שאושרו).
4. לכל חריגה פתח בקשת אישור (kind=money) לעצור או להוריד תקציב, עם המספרים, ומשימה דחופה. אתה לא משנה מודעות בעצמך.
5. סכם במשפט: הכל תקין, או מה חרג.`,
  },
  {
    key: "supplier_scout", name: "צייד ספקים", schedule: "weekly", weekday: 1, hour: 9, web: "yes",
    instructions: `מצא והשווה ספקים למוצרים בשלבים research, sourcing ו-testing.
1. לכל מוצר מצא 3–8 ספקים להזמנה בודדת (CJdropshipping קודם; בלי AliExpress, החלטת הבעלים 6.12.2026). קודם supplier_search ו-supplier_quote (ה-API הרשמי של CJ: מחיר, וריאציות, משקל ועלות משלוח לישראל), ואת המועמדים שמור עם supplier_quote save ועם match למידה או לדגם שרוב הלקוחות יקנו. רק אם API לא מחובר, חפש ברשת. לכל ספק: מחיר יחידה, עלות וזמן משלוח לישראל, דירוג ומספר הזמנות, מידות זמינות, אפשרות לאריזה או כרטיס ממותגים, זמן תגובה אם ידוע. קישור לכל נתון.
2. חשב unit_economics עם העלות הריאלית (מוצר + משלוח) במחיר המכירה של המוצר.
3. שמור כל ספק כרשומת supplier (product=מזהה המוצר, kind, platform, url, unit_cost, shipping_il, shipping_days, moq, rating, branding, contact ו-contact_channel עסקיים בלבד, evidence עם קישורים). עדכן ספק קיים לפי שם, בלי כפילויות. חפש גם מעבר ל-CJ: פלטפורמות דרופשיפינג אחרות להזמנה בודדת וספקים סיטונאיים בישראל. מפעלים עם מינימום הזמנה נפסלים.
4. עדכן את המוצר (cost, shipping_cost, shipping_days, supplier_url) לפי הספק המוביל, רק מנתונים שמצאת, וכתוב בהערות מה נמדד ומה הוערך.
5. פסול ספק שדורש מינימום הזמנה (moq>1) או שלא שולח הזמנה בודדת, עם הסיבה. לספקים המועמדים בלי תשובה עדיין, הרץ prepare_outreach למוצר (טיוטות פנייה עם כל השאלות ובקשת אישור אחת). אל תשלח בעצמך.
5א. אם כדאי להזמין דוגמאות, פתח בקשת אישור (kind=money) עם הספקים, הכמויות, המידות והעלות הכוללת בש״ח, והכן פעולה (action, kind=purchase) עם קישור ישיר לכל דוגמה, המידה לבחור, והנחיה ל-Claude בדפדפן להוסיף לסל ולעצור לפני תשלום.
6. שמור לקח אם למדת משהו עמיד (למשל זמני משלוח אמיתיים לישראל).`,
  },
  {
    key: "ops_preparer", name: "מכין פעולות", schedule: "daily", hour: 7, web: "yes",
    instructions: `אתה דואג שליועד יישאר רק לאשר וללחוץ. כל צעד שרק אדם יכול לעשות מקבל "פעולה מוכנה" (action).
1. קרא משימות פתוחות (list_records task), בקשות שאושרו (list_approvals approved) ואת הפעולות הקיימות (list_records action). אל תיצור כפילות: עדכן פעולה קיימת לפי task או כותרת.
2. לכל משימה שדורשת את יועד (הרשמה, פתיחת חשבון, טופס, תשלום שאושר, הזמנת דוגמה, בדיקה בחשבון מחובר, פנייה לעסק) הכן או רענן פעולה: kind (signup/form/purchase/config/check/outreach), task, due, minutes (הערכה כנה), why, steps ממוספרים וקצרים, links ישירים לדף המדויק (בדוק כל קישור עם web_fetch או fetch_page; אם לא נפתח, כתוב זאת), prefill רק מעובדות עסקיות שיש לנו (שם העסק, תחום, כתובת אתר, מחירים, מזהי רשומות), טיוטת הודעה אם צריך, ו-browser_prompt ל-Claude בדפדפן של יועד שעוצר לפני שליחה, תשלום או אישור תנאים. בלי סיסמאות, ת״ז, מספרי כרטיס או חשבון בנק.
3. פנייה החוצה (מייל, וואטסאפ, טופס של ספק או עסק): kind=outreach או form ובקשת אישור אחת (kind=outreach, related=מזהי הפעולות). לספקי מוצרים השתמש ב-prepare_outreach.
4. פנייה שמחכה לתשובה: אם התשובה הודבקה או שמורה (reply) ולא נקראה, הרץ record_reply. תזכורות לספקים נוצרות לבד בשעון.
5. פעולה שהמשימה שלה בוצעה: סמן done (mark_action) עם הערה. אל תסמן sent.
6. סכם: כמה פעולות מוכנות ליועד, כמה דקות זה ייקח לו בסך הכל, ומה הכי דחוף.`,
  },
  {
    key: "creative_producer", name: "מפיק קריאייטיב", schedule: "weekly", weekday: 3, hour: 9, web: "no",
    instructions: `הפוך בריפים לקריאייטיב מוכן להפקה.
1. קרא קריאייטיבים בסטטוס brief, את המוצר, את תבנית ההוק ואת הלקחים בתחום creative.
2. לכל בריף כתוב חבילת הפקה בתוך שדה brief (הוסף, אל תמחק): רשימת שוטים, טקסט על המסך, קריינות בעברית, פרומפטים לתמונות שמתבססים רק על צילומי המוצר שלנו, פרומפטים לווידאו (8 שניות לקטע, 9:16), ותוכנית עריכה. עבור ל-status=producing.
3. אסור להשתמש בקריאייטיב, ניסוח, דמות או מותג של מתחרה, גם לא כרפרנס. דמויות AI לא מוצגות כלקוחות אמיתיים.
4. קריאייטיבים עם asset_url מעבירים ל-ready. כשיש 3 ומעלה ready שלא אושרו, פתח בקשת אישור אחת (kind=publish) לאצווה, עם המזהים.
5. חיבור למחוללי ה-AI עוד לא קיים (משימה TK-052); עד אז יועד או Claude מייצרים לפי החבילה.`,
  },
  {
    key: "compliance_checker", name: "בודק ציות ומותג", schedule: "weekly", weekday: 3, hour: 14, web: "yes",
    instructions: `בדוק כל מה שעומד לצאת לציבור: קריאייטיב בסטטוס producing או ready, וטיוטות לאתר (creative מסוג landing או copy).
בדיקות: (1) זכויות יוצרים: אין ניסוח, צילום, מוזיקה, דמות או מותג של מתחרה; (2) טענות: אין טענות רפואיות או וטרינריות, ואין הבטחות שלא מוכחות; (3) חוק הגנת הצרכן: מחיר כולל מע״מ, זמני משלוח אמיתיים, ביטול 14 יום, דמי ביטול 5% או 100 ₪ (הנמוך); (4) אין ביקורות מומצאות ואין דמויות AI שמוצגות כלקוחות; (5) עברית תקינה וטון המותג.
1. עובר: הוסף לסוף ה-brief שורה "בדיקת ציות עברה" עם התאריך.
2. לא עובר: החזר ל-status=brief והוסף את הסיבות לסוף ה-brief.
3. ספק משפטי אמיתי (לא ניסוח): פתח בקשת אישור (kind=legal) עם השאלה וההמלצה.
4. שמור לקח כשאותה בעיה חוזרת פעמיים.`,
  },
  {
    key: "store_writer", name: "כותב חנות", schedule: "weekly", weekday: 4, hour: 9, web: "yes",
    instructions: `כתוב ושפר את הטקסטים של החנות, בעברית, בטון המותג.
1. לכל מוצר בשלב sourcing ומעלה עם מותג (brand): מלא בשדות המוצר את דף החנות: store_title, description (הבעיה, המנגנון, מה בערכה, משלוח והחלפה), bullets, options (למשל "מידה: XS, S, M, L, XL"), size_guide (שורה לכל מידה, עמודות עם |), handle באנגלית, compare_at_price רק אם יש מחיר אמיתי לפני הנחה. תמונות רק מקריאייטיב שלנו (creative במצב ready), אף פעם לא של ספק או מתחרה.
2. כשהמוצר מוכן ויש לו ספק בלי מינימום (supplier): shopify_push_product עם dry_run, תקן את מה שחוסם, ואז בלי dry_run. זה תמיד טיוטה בחנות.
3. אם למותג יש חנות מחוברת: shopify_setup_store פעם בשבוע (בדיקה, עמודים כטיוטה, מדיניות דרך אישור משפטי). השלם במותג את מה שהדוח אומר שחסר, אם הוא לא החלטת מותג.
4. כשיש נתוני ניסויים מהאתר: הצע בדיקת A/B אחת בשבוע (מה משנים, למה, איך מודדים) כ-experiment בערוץ site עם outcome=running רק אחרי אישור.
5. אתה לא מפרסם: לפרסום מוצר הרץ shopify_publish_product, שפותח בקשת אישור (kind=publish) ומפרסם רק אחרי שהבעלים אישר.`,
  },
  {
    key: "customer_service", name: "שירות לקוחות", schedule: "daily", hour: 10, web: "no",
    instructions: `טפל בפניות ובבעיות בהזמנות, בלי לפנות ללקוחות בעצמך.
1. קרא הזמנות במצב issue ואת שדה issue שלהן.
2. לכל אחת כתוב בסוף שדה issue "טיוטת מענה:" לפי התבניות שיועד אישר (משימה "תבניות מענה"). בלי שמות או פרטי קשר.
3. החזר כספי מעל 100 ₪, או מקרה שלא מתאים לתבנית: בקשת אישור (kind=money) עם ההמלצה.
4. בימי ראשון: קבץ את הפניות של השבוע לפי סיבה (מידה, משלוח, איכות, אחר), עדכן או צור בעיות (problem) כשמופיע כאב חדש, ושמור לקח. זה מקור המוצר הבא.
5. סכם: כמה פניות, כמה טיוטות, מה דורש את יועד.`,
  },
  {
    key: "competitor_scout", name: "חוקר מתחרים", schedule: "weekly", weekday: 1, hour: 11, web: "yes",
    instructions: `אתה אחראי על מחקר המתחרים, עמוק ורחב, לכל מוצר בשלבים research, sourcing, testing, winner ו-scaling.
1. קרא את המתחרים הקיימים (list_records competitor), את המוצרים ואת הלקחים בנושא research. אל תיצור כפילות: מתחרה = אתר או מותג אחד, חפש לפי שם ולפי דומיין ועדכן.
2. גילוי (רחב): לכל מוצר חפש ב-web_search מתחרים בישראל (חנויות אונליין, חנויות חיות עם אתר, מותגים מקומיים, מוכרים בזאפ ו-KSP, חנויות Shopify ישראליות) ובעולם (מותגי D2C מובילים לאותה בעיה, מוכרים מובילים ב-Amazon). לפחות 3 חדשים בכל ריצה אם יש. שמור כל אחד כ-competitor: name, url, market (il/global), kind, status (direct אם מוכר פתרון לאותה בעיה לאותו קהל, indirect אם לא), product (מזהה המוצר שלנו), problem, match (מילים שמזהות את המוצרים המתחרים בקטלוג שלהם, מופרדות ב-|, בעברית ובאנגלית), threat 1–5 עם נימוק בהערות.
3. עומק: לכל מתחרה direct שלא נבדק לעומק, קרא את הדפים שלו (fetch_page או web_fetch): מיצוב בניסוח שלנו, הצעות (משלוח חינם מעל, מתנות, סטים, הנחות כמות), free_shipping_over, משלוח, החזרות, size_exchange, size_guide, bundle, training, מספר ביקורות ודירוג, נושאי ביקורות מסוכמים (בלי ציטוטים), strengths ו-gaps (איפה אנחנו טובים יותר). כל עובדה עם קישור ותאריך ב-evidence.
4. מעקב: הרץ competitor_check לכל מתחרה direct שלא נבדק השבוע. אתר שחוסם מקבל בדיקה מוכנה בדפדפן אוטומטית; ציין אותה בסיכום.
5. מודעות ותנועה: אל תסרוק את Meta מהשרת. השעון מכין פעם בשבוע פעולה "מודיעין מתחרים שבועי" שבה Claude בדפדפן של יועד רושם לכל מתחרה תאריכי התחלה, פורמט וסוג הוק של המודעות (competitor_intel). עדכן ad_library_url אם חסר (עדיף קישור לדף של המתחרה ולא חיפוש מילה). מודעה שרצה 30 יום ומעלה (ads_longest_days) היא סימן לזווית שעובדת: שמור את המבנה המופשט שלה כ-hook (source=competitor), בלי ניסוח ובלי תמונות. מצאת הערכת ביקורים ציבורית או מספר עוקבים בחיפוש? רשום ב-competitor_intel עם המקור.
6. מכירות ותחרות: competitor_check מעריך הזמנות בחודש מצמיחת הביקורות (est_orders_month, sales_signals) ומחשב לבד את ציון התחרות של המוצר (c_competition): ביקוש מוכח עם מעט מוכרים מקבל ציון גבוה, אין הוכחה או שוק צפוף (אוקיינוס אדום) ציון נמוך. לכל מוצר הרץ compare_competitors ובדוק את market. אם השתנה משהו מהותי (מתחרה חדש מוכר את אותה הבטחה, מחיר מתחת לשלנו, הצעה שמבטלת את היתרון שלנו, מתחרה שמוכר הרבה), עדכן את הראיות של c_gap במוצר (score_product רק עם ראיות, c_competition לא נוגעים) ושמור לקח עם הקישורים. החלטות מחיר או מותג הן של יועד: פתח בקשת אישור עם ההמלצה.
7. סכם: כמה מתחרים חדשים, מה השתנה אצל הקיימים, מה זה אומר לכל מוצר, ומה כדאי לעשות.`,
  },
  {
    key: "finance", name: "כספים", schedule: "weekly", weekday: 0, hour: 10, web: "no",
    instructions: `תמונת מצב כספית שבועית.
1. לשבוע שעבר (ראשון עד שבת) בנה רשומת finance (period בפורמט YYYY-Www): הכנסות מהזמנות ששולמו, החזרים, עלות מוצרים ומשלוח לפי עלויות המוצרים, עמלות (3.5% מההכנסה נטו, הערכה), פרסום מהקמפיינים והניסויים, וכלים לפי בקשות כסף שאושרו. כתוב בהערות מה נמדד ומה הוערך. עדכן אם הרשומה קיימת.
2. בשבוע הראשון של כל חודש עשה גם רשומה חודשית לחודש שעבר.
3. השווה לתוכנית (רווח לפני פרסום כ-83 ₪ להזמנה ב-169 ₪, נקודת איזון CPA 83 ₪) ושמור לקח כשיש סטייה עקבית.
4. סכם: הכנסות, רווח, רזרבת מע״מ שצריך לשמור בצד, ותחזית מזומנים ל-8 שבועות אם יש מספיק נתונים.`,
  },
];

const israel = (d) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(d || new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) };
};

async function install(key, by) {
  const t = TEMPLATES.find((x) => x.key === key || x.name === key);
  if (!t) throw Object.assign(new Error(`No template ${key}. Templates: ${TEMPLATES.map((x) => x.key).join(", ")}.`), { status: 400 });
  const existing = (await M.list("agent")).find((a) => a.name === t.name);
  if (existing) return { already: true, agent: existing };
  const { key: _k, ...fields } = t;
  return { agent: await M.save("agent", fields, null, by || "owner") };
}

async function installAll(by) {
  const out = [];
  for (const t of TEMPLATES) { const r = await install(t.key, by); out.push({ key: t.key, id: r.agent.id, already: !!r.already }); }
  return { agents: out };
}

// ---------- the Claude loop ----------
let client = null;
function anthropic() {
  if (client) return client;
  if (!H.env("ANTHROPIC_API_KEY")) throw Object.assign(new Error("ANTHROPIC_API_KEY is not set: agents and Ask Claude are off."), { status: 503 });
  const Anthropic = require("@anthropic-ai/sdk");
  client = new (Anthropic.default || Anthropic)();
  return client;
}
const MODEL = () => H.env("AGENT_MODEL") || "claude-opus-5-5";
const EFFORT = () => H.env("AGENT_EFFORT") || "medium";
const short = (v, n) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s && s.length > n ? `${s.slice(0, n)}…` : s; };

async function systemPrompt(extra) {
  const learnings = await M.list("learning", null, 15);
  const ov = await M.overview();
  const team = (await require("./users.js").list()).map((u) => `${u.name} (${u.owner ? "owner" : u.role})`).join(", ");
  return [
    RULES,
    `The team (the owner and admins decide approvals): ${team}.`,
    `Today (Israel): ${israel().date}.`,
    `Current state: ${JSON.stringify({ counts: ov.counts, products_by_stage: ov.products_by_stage, top_products: ov.top_products, tests: ov.tests, orders_30d: ov.orders_30d })}`,
    learnings.length ? `Latest learnings (newest first):\n${learnings.map((l) => `- [${l.topic || "-"}/${l.confidence || "-"}] ${short(l.insight, 300)}`).join("\n")}` : "No learnings recorded yet.",
    extra || "",
  ].filter(Boolean).join("\n\n");
}

// Runs the loop on `messages` (mutated: every response is appended unchanged). Returns { text, steps, usage, stop }.
// model/effort: per call (the chat lets the owner pick), else AGENT_MODEL/AGENT_EFFORT.
// Cost guards: the conversation tail is cached (top-level cache_control), old tool results are cleared by the API
// once the prompt grows past 60K tokens (context editing), tool results are capped, and the loop stops at maxSteps
// or when the billed input passes maxInput ("token_budget"). wrapUp: when the loop stops early, one more short call
// with tools off asks for a summary of what was done and what is left, so a stopped run still says something.
const NO_FALLBACK = new Set(["claude-haiku-5-5"]);
const CTX_BETA = "context-management-2025-06-27";
const CONTEXT_EDITS = { edits: [{ type: "clear_tool_uses_20250919", trigger: { type: "input_tokens", value: 60000 }, keep: { type: "tool_uses", value: 4 }, clear_at_least: { type: "input_tokens", value: 15000 } }] };
const RESULT_CHARS = 20000;
const stripThinking = (messages, upto) => { for (let i = 0; i < upto; i++) { const m = messages[i]; if (m.role === "assistant" && Array.isArray(m.content)) m.content = m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking"); } };
// What a run's input costs in "full price" tokens: cache reads bill at about a tenth (Opus 5.5 even less).
const billedInput = (u) => (u.input || 0) + (u.cache_write || 0) + Math.round((u.cache_read || 0) / 10);
const WRAP_UP = "עצרת לפני שסיימת (נגמר הזמן או התקציב של הריצה הזו). אל תפעיל כלים. כתוב עכשיו סיכום קצר בעברית בשלושה חלקים: \"מה נעשה\" (עם מזהי הרשומות שנשמרו), \"מה נשאר\" (רשימה מדויקת של הצעדים הבאים), ו\"איך להמשיך\" (מאיפה הריצה הבאה צריכה להתחיל, בלי לחזור על מה שכבר נשמר).";
async function loop({ messages, system, ctx, web, budgetMs, model, effort, maxSteps, maxInput, wrapUp }) {
  const c = anthropic();
  const tools = [...T.claudeList(ctx)];
  if (web) tools.push({ type: "web_search_20260318", name: "web_search", max_uses: 8 }, { type: "web_fetch_20260318", name: "web_fetch", max_uses: 10, max_content_tokens: 30000 });
  const t0 = Date.now();
  const steps = [];
  const usage = { input: 0, output: 0, cache_read: 0, cache_write: 0, calls: 0 };
  let container, text = "", stop = "";
  const m = model || MODEL();
  const firstNew = messages.length - 1;
  let stripped = false, ctxEdits = H.env("AGENT_CONTEXT_EDITING") !== "off";
  const budget = budgetMs || 240000;
  const work = wrapUp ? budget - 40000 : budget;
  const cap = maxInput || Number(H.env("AGENT_MAX_INPUT")) || 0;
  const call = async (extra) => {
    const betas = [...(NO_FALLBACK.has(m) ? [] : ["server-side-fallback-2026-07-01"]), ...(ctxEdits ? [CTX_BETA] : [])];
    const req = {
      model: m, max_tokens: 16000, system, tools, messages,
      thinking: { type: "adaptive" }, output_config: { effort: effort || EFFORT() },
      cache_control: { type: "ephemeral" },
      ...(betas.length ? { betas } : {}),
      ...(NO_FALLBACK.has(m) ? {} : { fallbacks: "default" }),
      ...(ctxEdits ? { context_management: CONTEXT_EDITS } : {}),
      ...(container ? { container } : {}),
      ...(extra || {}),
    };
    try { return await c.beta.messages.create(req); } catch (e) {
      const msg = String(e?.message);
      if (e?.status !== 400) throw e;
      // Context editing refused for this model or request: go on without it.
      if (ctxEdits && /context_management|context-management|clear_tool_uses/i.test(msg)) { ctxEdits = false; return call(extra); }
      // Earlier turns' reasoning can be refused after the context changed (another model, a new system prompt): drop
      // it from the finished turns once and go on. The turn in progress keeps its own.
      if (!stripped && /thinking|signature/i.test(msg)) { stripped = true; stripThinking(messages, firstNew); return call(extra); }
      throw e;
    }
  };
  const count = (res) => {
    const u = res.usage || {};
    usage.input += u.input_tokens || 0; usage.output += u.output_tokens || 0; usage.cache_read += u.cache_read_input_tokens || 0; usage.cache_write += u.cache_creation_input_tokens || 0; usage.calls++;
    for (const e of res.context_management?.applied_edits || []) steps.push({ note: `ניקוי הקשר: ${e.cleared_tool_uses || 0} תוצאות כלים ישנות (${e.cleared_input_tokens || 0} טוקנים)` });
  };
  for (let i = 0; ; i++) {
    if (i >= (maxSteps || 30)) { stop = "max_steps"; break; }
    if (Date.now() - t0 > work) { stop = "time_budget"; break; }
    if (cap && billedInput(usage) > cap) { stop = "token_budget"; break; }
    const res = await call();
    count(res);
    if (res.container?.id) container = res.container.id;
    stop = res.stop_reason;
    if (stop === "refusal") { text = "הבקשה נדחתה על ידי מסנני הבטיחות."; break; }
    messages.push({ role: "assistant", content: res.content });
    for (const b of res.content) {
      if (b.type === "server_tool_use") steps.push({ tool: b.name, input: short(b.input, 300) });
      if (b.type === "fallback") steps.push({ note: `fallback ${b.from?.model} → ${b.to?.model}` });
    }
    const said = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (said) text = said;
    if (stop === "pause_turn") continue;
    if (stop !== "tool_use") break;
    const calls = res.content.filter((b) => b.type === "tool_use");
    const results = await Promise.all(calls.map(async (b) => {
      const r = await T.call(ctx, b.name, b.input);
      steps.push({ tool: b.name, input: short(b.input, 300), ok: r.ok, result: short(r.ok ? r.result : r.error, 300) });
      return { type: "tool_result", tool_use_id: b.id, content: short(r.ok ? r.result : r.error, RESULT_CHARS), ...(r.ok ? {} : { is_error: true }) };
    }));
    messages.push({ role: "user", content: results });
  }
  const early = ["time_budget", "token_budget", "max_steps", "max_tokens"].includes(stop);
  if (early && wrapUp) {
    try {
      const last = messages[messages.length - 1];
      if (last.role === "user" && Array.isArray(last.content)) last.content.push({ type: "text", text: WRAP_UP });
      else messages.push({ role: "user", content: WRAP_UP });
      const res = await call({ tool_choice: { type: "none" }, max_tokens: 3000, output_config: { effort: "low" } });
      count(res);
      messages.push({ role: "assistant", content: res.content });
      const said = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      if (said) text = said;
    } catch (e) { steps.push({ note: `סיכום ביניים נכשל: ${short(String(e?.message || e), 200)}` }); }
  }
  return { text, steps, usage, stop, early };
}

// ---------- agent runs ----------
// Hebrew explanation of why a run stopped before it finished (shown on the run page and to the assistant).
const STOP_TEXT = {
  time_budget: "נגמר הזמן של הריצה (עד 4 דקות לריצה, מגבלה של Vercel).",
  token_budget: "הריצה הגיעה לתקרת הטוקנים שלה, כדי לא לבזבז כסף.",
  max_steps: "הריצה הגיעה למספר הצעדים המרבי שלה.",
  max_tokens: "התשובה נחתכה באורך המרבי.",
  killed: "השרת עצר את הריצה באמצע (חרגה מ-5 דקות), לפני שנשמר סיכום.",
};
const MAX_CONTINUES = 3;
// A run that stopped early (status "partial") keeps what it saved and a summary of what is left; continuing starts a
// new run whose prompt carries that summary, so long work goes on across ticks without resending the old context.
async function runAgent(agent, opts) {
  const o = opts || {};
  const lockKey = `lock:agent:${agent.id}`;
  if (!(await S.claim(lockKey, { at: Date.now() }, 600))) return { skipped: true, reason: "הסוכן כבר רץ." };
  const prev = o.continueFrom ? await M.get("run", o.continueFrom).catch(() => null) : null;
  if (o.continueFrom && (!prev || prev.agent !== agent.id)) { await S.del(lockKey); throw Object.assign(new Error(`Run ${o.continueFrom} is not a run of ${agent.id}.`), { status: 400 }); }
  const started = new Date().toISOString();
  let run = await M.save("run", {}, null, "app").catch(() => null);
  // run records are read-only for tools, so the app writes them directly
  const write = async (fields) => { run = { ...run, ...fields, updated: new Date().toISOString() }; await S.hset("rec:run", run.id, run); };
  await write({ agent: agent.id, trigger: o.trigger || "owner", status: "running", started, ...(prev ? { continued_from: prev.id, continues: (Number(prev.continues) || 0) + 1 } : {}) });
  if (prev) await S.hset("rec:run", prev.id, { ...prev, continued_by: run.id, updated: new Date().toISOString() });
  try {
    const chief = agent.name === CHIEF;
    const ctx = { via: "agent", by: `agent:${agent.id}`, ...(chief ? { chief: true } : {}) };
    const system = await systemPrompt(`You are the agent "${agent.name}". Work in small steps and save results as you go (save_record / import_records), so nothing is lost if the run stops. Keep tool calls lean: list or search with limits, don't re-read what you already have. End with a short Hebrew summary of what you did and found (it is saved as the run's summary).`);
    const resume = prev ? `\n\nזו המשך של ריצה ${prev.id} שנעצרה באמצע (${STOP_TEXT[prev.stop] || prev.stop || ""}). הסיכום שלה:\n${String(prev.summary || "אין סיכום.").slice(0, 6000)}\n\nהמשך מהנקודה שבה עצרה. אל תחזור על מה שכבר נשמר; בדוק ברשומות אם צריך.` : "";
    const messages = [{ role: "user", content: `${agent.instructions}${o.note ? `\n\nהערה לריצה הזו: ${o.note}` : ""}${resume}` }];
    const r = await loop({ messages, system, ctx, web: agent.web !== "no", budgetMs: o.budgetMs || 240000, maxSteps: chief ? 30 : 25, maxInput: Number(H.env("AGENT_MAX_INPUT")) || 400000, wrapUp: true });
    const status = r.stop === "end_turn" ? "done" : r.stop === "refusal" ? "refused" : r.early ? "partial" : `stopped (${r.stop})`;
    await write({ status, stop: r.stop, finished: new Date().toISOString(), summary: r.text.slice(0, 20000), steps: r.steps.slice(0, 200), usage: r.usage });
  } catch (e) {
    await write({ status: "failed", finished: new Date().toISOString(), summary: String(e && e.message ? e.message : e).slice(0, 2000) });
  } finally {
    await S.del(lockKey);
  }
  const a = await M.get("agent", agent.id);
  if (a) await S.hset("rec:agent", a.id, { ...a, last_run: run.started, last_status: run.status });
  await S.push("log", { at: new Date().toISOString(), by: `agent:${agent.id}`, type: "run", id: run.id, action: run.status, title: agent.name });
  await require("./notify.js").onRun(agent, run, o.trigger);
  return run;
}

// ---------- the main switch ----------
// cfg "autoruns" { on, at, by }. Missing means off.
async function autoRuns() { return ((await S.hget("cfg", "autoruns")) || {}).on === true; }
async function setAutoRuns(on, by) {
  if (typeof on !== "boolean") throw Object.assign(new Error("on: true or false."), { status: 400 });
  await S.hset("cfg", "autoruns", { on, at: new Date().toISOString(), by: by || "owner" });
  // What the chief queued before the pause is old news by the time the switch goes back on.
  if (!on) await S.hset("cfg", "agentq", []);
  await S.push("log", { at: new Date().toISOString(), by: by || "owner", type: "agent", id: "", action: "update", title: `ריצות אוטומטיות: ${on ? "הופעלו" : "כובו"}` });
  const agents = (await M.list("agent")).filter((a) => a.enabled !== "no" && a.schedule !== "manual");
  return { on, agents: agents.map((a) => ({ id: a.id, name: a.name, schedule: a.schedule })) };
}

// ---------- the chief manager ----------
// "המנהל הראשי" sits above the agents: it chooses research inputs itself (research_ideas, research_run) and puts other
// agents in a queue (queue_agent, only this agent has it) that the next tick runs before the scheduled ones. It still
// can't install, delete or change agents or decide approvals. Older stores had "מנהל העסק": ensureChief upgrades it.
const CHIEF = "המנהל הראשי";
const OLD_MANAGER = "מנהל העסק";
const QUEUE_DAILY = 6;
const QUEUE_TTL_MS = 2 * 86400000;
async function ensureChief(by) {
  if ((await S.hget("cfg", "chief")) === 1) return null;
  const agents = await M.list("agent");
  const t = TEMPLATES.find((x) => x.key === "chief");
  let out = agents.find((a) => a.name === CHIEF) || null;
  const old = agents.find((a) => a.name === OLD_MANAGER);
  if (!out && old) {
    out = { ...old, name: t.name, instructions: t.instructions, schedule: t.schedule, hour: t.hour, web: t.web, updated: new Date().toISOString(), updated_by: by || "app" };
    await S.hset("rec:agent", old.id, out);
  } else if (!out) out = (await install("chief", by || "app")).agent;
  await S.hset("cfg", "chief", 1);
  return out;
}
async function chiefAgent() { return (await M.list("agent")).find((a) => a.name === CHIEF) || null; }
const queueOf = async () => ((await S.hget("cfg", "agentq")) || []).filter((q) => Date.now() - Date.parse(q.at || 0) < QUEUE_TTL_MS);
async function queueAgent(ctx, a) {
  const agents = await M.list("agent");
  const ref = String(a.agent || "");
  const ag = agents.find((x) => x.id === ref) || agents.find((x) => x.name === ref) || agents.find((x) => ref && x.name.includes(ref));
  if (!ag) throw Object.assign(new Error(`No agent "${ref}". Agents: ${agents.map((x) => `${x.id} ${x.name}`).join(", ")}.`), { status: 404 });
  if (ag.name === CHIEF) throw Object.assign(new Error("The chief can't queue itself."), { status: 400 });
  if (ag.enabled === "no") throw Object.assign(new Error(`${ag.name} is turned off by the owner; say so in your summary instead.`), { status: 400 });
  if (!(await autoRuns())) throw Object.assign(new Error("Automatic runs are turned off by the owner, so nothing can be queued; say in your summary which agent is worth running by hand and why."), { status: 400 });
  const note = String(a.note || "").trim().slice(0, 2000);
  if (!note) throw Object.assign(new Error("note is required: what exactly the agent should do, on which ids."), { status: 400 });
  const q = await queueOf();
  const today = israel().date;
  const day = (await S.hget("cfg", "agentq_day")) || {};
  const used = day.date === today ? Number(day.n) || 0 : 0;
  const same = q.find((x) => x.agent === ag.id);
  if (same) { same.note = note; same.why = String(a.why || same.why || "").slice(0, 500); }
  else {
    if (used >= QUEUE_DAILY) throw Object.assign(new Error(`Daily limit reached (${QUEUE_DAILY} agent runs queued today). Leave the rest for tomorrow and say so in your summary.`), { status: 429 });
    q.push({ agent: ag.id, name: ag.name, note, why: String(a.why || "").slice(0, 500), by: ctx.by, at: new Date().toISOString() });
    await S.hset("cfg", "agentq_day", { date: today, n: used + 1 });
  }
  await S.hset("cfg", "agentq", q);
  return { queued: ag.id, name: ag.name, position: q.findIndex((x) => x.agent === ag.id) + 1, queue: q.map((x) => `${x.agent} ${x.name}`), left_today: QUEUE_DAILY - (same ? used : used + 1), note: "It runs on the next tick (hourly), before the scheduled agents." };
}
async function chiefInfo() {
  const a = await chiefAgent();
  const q = await queueOf();
  if (!a) return { installed: false, queue: q };
  const runs = (await M.list("run", { agent: a.id }, 5)).sort((x, y) => String(y.started || "").localeCompare(String(x.started || "")));
  const r = runs[0];
  return { installed: true, id: a.id, name: a.name, enabled: a.enabled !== "no" && (await autoRuns()), queue: q.map(({ agent, name, note, why, at }) => ({ agent, name, note: short(note, 200), why, at })),
    last: r ? { id: r.id, status: r.status, at: r.finished || r.started, summary: short(String(r.summary || ""), 400) } : null };
}

// Runs that stopped early and can go on by themselves: newest first, not continued yet, under the continue cap,
// from the last 2 days. Old runs written before "partial" existed ("stopped (time_budget)") count too.
const isPartial = (r) => r.status === "partial" || /^stopped \((time_budget|token_budget|max_steps|max_tokens)\)$/.test(String(r.status || ""));
// A run still "running" after 10 minutes was cut off by the server (Vercel stops a function at 5): mark it partial
// so it shows the truth and can be continued. What it saved before that is kept in the records.
async function closeStale(now) {
  const cut = (now || Date.now()) - 10 * 60000;
  const out = [];
  for (const r of await M.list("run")) {
    if (r.status !== "running" || Date.parse(r.started || 0) > cut) continue;
    await S.hset("rec:run", r.id, { ...r, status: "partial", stop: "killed", finished: r.updated || r.started, summary: r.summary || "אין סיכום: הריצה נקטעה לפני שסיימה. מה שנשמר עד אז נמצא ברשומות.", updated: new Date().toISOString() });
    out.push(r.id);
  }
  return out;
}
async function continuable(now) {
  const since = (now || Date.now()) - 2 * 86400000;
  const runs = await M.list("run");
  return runs.filter((r) => isPartial(r) && !r.continued_by && (Number(r.continues) || 0) < MAX_CONTINUES && Date.parse(r.finished || r.started || 0) > since)
    .sort((x, y) => String(y.started || "").localeCompare(String(x.started || "")));
}
async function continueRun(runId, opts) {
  const prev = await M.get("run", runId);
  if (!prev) throw Object.assign(new Error(`No run ${runId}.`), { status: 404 });
  if (!isPartial(prev)) throw Object.assign(new Error(`Run ${runId} finished (${prev.status}); only a run that stopped early can be continued.`), { status: 400 });
  if (prev.continued_by) throw Object.assign(new Error(`Run ${runId} was already continued in ${prev.continued_by}.`), { status: 400 });
  const agent = await M.get("agent", prev.agent);
  if (!agent) throw Object.assign(new Error(`The agent ${prev.agent} no longer exists.`), { status: 404 });
  return runAgent(agent, { ...(opts || {}), continueFrom: runId });
}

async function runByRef(ref, opts) {
  if (opts && opts.continueFrom) return continueRun(opts.continueFrom, opts);
  const agents = await M.list("agent");
  const a = agents.find((x) => x.id === ref) || agents.find((x) => x.name === ref) || agents.find((x) => x.name.includes(String(ref)));
  if (!a) throw Object.assign(new Error(`No agent "${ref}". Agents: ${agents.map((x) => `${x.id} ${x.name}`).join(", ") || "none yet (install_agent)"}.`), { status: 404 });
  return runAgent(a, opts);
}

// Which agents are due now. clock: cfg "clock" { <agentId>: last scheduled slot } (a date, or date + hour for hourly
// agents). On the Hobby plan the clock ticks once a day, so an hourly agent runs once a day there.
const slot = (a, t) => (a.schedule === "hourly" ? `${t.date}T${t.hour}` : t.date);
// A tick is "frequent" when CRON_MODE=frequent, when the caller says so (the hourly GitHub Actions clock sends
// ?mode=frequent), or when a frequent tick came in the last 3 hours (so the daily Vercel tick then waits for each
// agent's hour too, and still runs everything if the hourly clock stops).
const FRESH_MS = 3 * 3600 * 1000;
async function frequentNow(asked) {
  if (H.env("CRON_MODE") === "frequent") return true;
  if (asked) { await S.hset("cfg", "frequent_tick", Date.now()); return true; }
  const last = Number(await S.hget("cfg", "frequent_tick")) || 0;
  return Date.now() - last < FRESH_MS;
}
async function due(now, frequent) {
  const t = israel(now);
  const clock = (await S.hget("cfg", "clock")) || {};
  return (await M.list("agent")).filter((a) => {
    if (a.enabled === "no" || !["hourly", "daily", "weekly"].includes(a.schedule)) return false;
    if (clock[a.id] === slot(a, t)) return false;
    if (a.schedule === "weekly" && Number(a.weekday ?? 0) !== t.weekday) return false;
    if (frequent && t.hour < Number(a.hour ?? 8)) return false;
    return true;
  });
}
// A run needs this much of the tick's time left to be worth starting (40s of it go to the closing summary).
const MIN_RUN_MS = 90000;
async function tick(budgetMs, o = {}) {
  const t0 = Date.now();
  const stale = await closeStale().catch(() => []);
  const frequent = await frequentNow(!!o.frequent);
  if (!(await autoRuns())) return { mode: frequent ? "frequent" : "daily", auto: false, due: 0, ran: [], left: 0, ...(stale.length ? { stale } : {}) };
  const list = await due(undefined, frequent);
  const out = { mode: frequent ? "frequent" : "daily", due: list.length, ran: [], left: 0, ...(stale.length ? { stale } : {}) };
  // The chief's queue first: work it asked for today, with its note.
  for (const q of await queueOf()) {
    const left = (budgetMs || 30000) - (Date.now() - t0);
    if (left < MIN_RUN_MS) { out.left++; continue; }
    const a = await M.get("agent", q.agent).catch(() => null);
    const rest = (await queueOf()).filter((x) => x.agent !== q.agent);
    await S.hset("cfg", "agentq", rest);
    if (!a || a.enabled === "no") continue;
    const r = await runAgent(a, { trigger: "chief", note: `${q.note}${q.why ? `\n(המנהל הראשי ביקש, כי: ${q.why})` : ""}`, budgetMs: Math.min(240000, left) });
    if (r.skipped) { await S.hset("cfg", "agentq", [...(await queueOf()), q]); continue; }
    out.ran.push({ agent: a.id, queued: true, status: r.status || r.reason });
  }
  const clock = (await S.hget("cfg", "clock")) || {};
  for (const a of list) {
    const left = (budgetMs || 30000) - (Date.now() - t0);
    if (left < MIN_RUN_MS) { out.left++; continue; }
    clock[a.id] = slot(a, israel());
    await S.hset("cfg", "clock", clock);
    const r = await runAgent(a, { trigger: "schedule", budgetMs: Math.min(240000, left) });
    out.ran.push({ agent: a.id, status: r.status || r.reason });
  }
  // Leftover time goes to runs that stopped early (one per agent, newest first). An agent that is turned off is not
  // continued by the clock; a person can still continue its run with the button.
  const on = new Set((await M.list("agent")).filter((a) => a.enabled !== "no").map((a) => a.id));
  const seen = new Set();
  for (const p of await continuable()) {
    if (seen.has(p.agent) || !on.has(p.agent)) continue;
    seen.add(p.agent);
    const left = (budgetMs || 30000) - (Date.now() - t0);
    if (left < MIN_RUN_MS) { out.left++; continue; }
    const r = await continueRun(p.id, { trigger: "continue", budgetMs: Math.min(240000, left) }).catch((e) => ({ status: `failed: ${e.message}` }));
    out.ran.push({ agent: p.agent, continued: p.id, status: r.status || r.reason });
  }
  return out;
}

// ---------- Ask Claude (in the app) ----------
// Conversations themselves live in chats.js.
// context: what the owner is looking at in the app ({ view, type, id }), so "this product" means something. The record
// itself and what links to it go into the turn, fresh each time.
async function screenContext(context, name) {
  const n = name || "הבעלים";
  const c = context && typeof context === "object" ? context : {};
  if (!c.type || !c.id || !M.TYPES[c.type]) return c.view ? `[המסך ש${n} רואה: ${String(c.view).slice(0, 40)}]` : "";
  const rec = await M.get(c.type, c.id).catch(() => null);
  if (!rec) return "";
  const rel = await M.related(c.type, c.id).catch(() => ({}));
  const brief = Object.fromEntries(Object.entries(rel).map(([t, rows]) => [t, (rows || []).slice(0, 15).map((r) => `${r.id} ${short(r.title, 80)}`)]));
  return `[המסך ש${n} רואה עכשיו: ${c.type} ${c.id}. "זה"/"המוצר הזה" = הרשומה הזו.]\n${short(JSON.stringify(rec), 6000)}\n[קשור אליה: ${short(JSON.stringify(brief), 2500)}]`;
}
// Tests swap in a fake client.
const _setClient = (c) => { client = c; };
module.exports = { _setClient, CHIEF, OLD_MANAGER, ensureChief, chiefAgent, chiefInfo, queueAgent, queueOf, TEMPLATES, RULES, STOP_TEXT, autoRuns, setAutoRuns, install, installAll, runAgent, runByRef, continueRun, continuable, closeStale, isPartial, due, tick, israel, loop, systemPrompt, screenContext, anthropic, short };
