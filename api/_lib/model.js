// Store HQ · the data model. Every item is a record of one type, kept as JSON in the hash rec:<type>.
// TYPES is the single source of truth for fields: the UI builds its tables and forms from it (GET /api/schema), the
// tools' descriptions quote it, and save() checks against it.
//
// The learning parts:
//   - products carry the product-scorer criteria (1–5). Their total uses the weights in cfg "weights", which start as
//     the product-scorer skill's table and are recalibrated from real test results (recalibrate()).
//   - experiments log a hypothesis, metrics and a learning; closing one with a learning adds a "learning" record, and
//     agents read recent learnings before every run.
"use strict";
const S = require("./store.js");

const opt = (...o) => o;
const TYPES = {
  problem: {
    label: "בעיות וכאבים", one: "בעיה", prefix: "PR",
    fields: {
      title: { type: "text", label: "הכאב", required: true },
      niche: { type: "select", label: "נישה", options: opt("pets", "health", "grooming", "other") },
      audience: { type: "text", label: "מי סובל" },
      frequency: { type: "number", label: "שכיחות (% מהטקסטים)" },
      severity: { type: "number", label: "חומרה 1–5", min: 1, max: 5 },
      spend_signal: { type: "longtext", label: "סימני הוצאה (מה כבר קונים, מחירים)" },
      failed_solutions: { type: "longtext", label: "פתרונות שנכשלו ולמה" },
      evidence: { type: "longtext", label: "ראיות (קישורים)" },
      regulated: { type: "select", label: "רגולציה", options: opt("no", "maybe", "yes") },
      status: { type: "select", label: "סטטוס", options: opt("open", "validated", "rejected"), default: "open" },
      notes: { type: "longtext", label: "הערות" },
    },
    list: ["title", "niche", "severity", "frequency", "status"],
  },
  product: {
    label: "מוצרים", one: "מוצר", prefix: "PD",
    fields: {
      name: { type: "text", label: "שם", required: true },
      short_name: { type: "text", label: "שם קצר (2–4 מילים, איך קוראים למוצר ביומיום)" },
      problem: { type: "ref", ref: "problem", label: "בעיה" },
      stage: { type: "select", label: "שלב", options: opt("idea", "research", "sourcing", "testing", "winner", "scaling", "killed"), default: "idea" },
      supplier_url: { type: "url", label: "ספק" },
      cost: { type: "number", label: "עלות מוצר (₪)" },
      shipping_cost: { type: "number", label: "משלוח (₪)" },
      price: { type: "number", label: "מחיר מכירה (₪, כולל מע״מ)" },
      shipping_days: { type: "number", label: "ימי משלוח" },
      c_pain: { type: "number", label: "ציון: חומרת כאב", min: 1, max: 5, criterion: true },
      c_spend: { type: "number", label: "ציון: הוצאה מוכחת", min: 1, max: 5, criterion: true },
      c_demand_il: { type: "number", label: "ציון: ביקוש בישראל", min: 1, max: 5, criterion: true },
      c_margin: { type: "number", label: "ציון: מרווח", min: 1, max: 5, criterion: true, veto: true },
      c_brand: { type: "number", label: "ציון: פוטנציאל מותג", min: 1, max: 5, criterion: true },
      c_gap: { type: "number", label: "ציון: בידול מול המתחרים בישראל", min: 1, max: 5, criterion: true },
      // Set by the app from the competitor records (competitors.js market()): proven demand without a crowd scores high,
      // no proof at all or a red ocean scores low. Recomputed after every competitor check.
      c_competition: { type: "number", label: "ציון: תחרות (ביקוש מוכח מול רוויה)", min: 1, max: 5, criterion: true, computed: true },
      c_regulatory: { type: "number", label: "ציון: פשטות רגולטורית", min: 1, max: 5, criterion: true, veto: true },
      c_shipping: { type: "number", label: "ציון: סיכון משלוח/החזרות", min: 1, max: 5, criterion: true },
      score: { type: "number", label: "ציון משוקלל", computed: true },
      competition_note: { type: "longtext", label: "מצב התחרות (מחושב מהמתחרים)", computed: true },
      market_orders_est: { type: "number", label: "הערכת הזמנות בחודש אצל המתחרים הישירים", computed: true },
      veto: { type: "text", label: "וטו", computed: true },
      evidence: { type: "longtext", label: "ראיות לכל קריטריון" },
      main_risk: { type: "text", label: "סיכון עיקרי" },
      cheapest_test: { type: "text", label: "הבדיקה הזולה ביותר" },
      supplier_questions: { type: "longtext", label: "שאלות לספקים (באנגלית, שורה לכל שאלה)" },
      notes: { type: "longtext", label: "הערות" },
      // The store page (Shopify). Written in Hebrew, our own words and our own images only.
      brand: { type: "ref", ref: "brand", label: "מותג (חנות)" },
      supplier: { type: "ref", ref: "supplier", label: "ספק להזמנות (בלי מינימום)" },
      store_title: { type: "text", label: "כותרת בחנות" },
      handle: { type: "text", label: "כתובת בחנות (באנגלית, למשל calm-walk-kit)" },
      description: { type: "longtext", label: "תיאור לחנות (פסקאות)" },
      bullets: { type: "longtext", label: "יתרונות (שורה לכל אחד)" },
      options: { type: "longtext", label: "אפשרויות (שורה לכל אחת: מידה: XS, S, M)" },
      size_guide: { type: "longtext", label: "מדריך מידות (שורה לכל מידה, עמודות עם |; שורה ראשונה כותרות)" },
      images: { type: "longtext", label: "תמונות (קישור לשורה; רק תמונות שלנו)" },
      compare_at_price: { type: "number", label: "מחיר לפני הנחה (₪)" },
      sku: { type: "text", label: "קידומת מק״ט" },
      shopify_id: { type: "text", label: "מזהה Shopify", computed: true },
      shopify_status: { type: "text", label: "סטטוס ב-Shopify", computed: true },
      shopify_pushed: { type: "text", label: "נשלח לשופיפיי", computed: true },
      shopify_admin_url: { type: "url", label: "המוצר בניהול Shopify", computed: true },
    },
    list: ["name", "stage", "score", "veto", "price", "cost"],
  },
  hook: {
    label: "ספריית הוקים", one: "הוק", prefix: "HK",
    note: "רק מבנה מופשט. אסור לשמור ניסוחים, צילומים, תמונות, מוזיקה או שמות מותג של מתחרים.",
    fields: {
      template: { type: "text", label: "תבנית מופשטת", required: true },
      hook_type: { type: "select", label: "סוג הוק", options: opt("question", "bold_claim", "pattern_interrupt", "before_after", "pov", "problem_agitation", "social_proof", "curiosity_gap", "demo") },
      pain: { type: "ref", ref: "problem", label: "כאב" },
      proof: { type: "select", label: "סוג הוכחה", options: opt("demo", "testimonial", "expert", "numbers", "comparison") },
      format: { type: "select", label: "פורמט", options: opt("ugc", "studio", "slideshow", "talking_head", "other") },
      source: { type: "select", label: "מקור", options: opt("competitor", "ours") },
      longevity_days: { type: "number", label: "ימי ריצה אצל המתחרה" },
      variants: { type: "number", label: "מספר וריאציות" },
      our_ctr: { type: "number", label: "CTR שלנו (%)" },
      our_cpa: { type: "number", label: "CPA שלנו (₪)" },
      uses: { type: "number", label: "שימושים שלנו", computed: true },
      notes: { type: "longtext", label: "הערות" },
    },
    list: ["template", "hook_type", "source", "longevity_days", "our_ctr", "our_cpa"],
  },
  creative: {
    label: "קריאייטיב", one: "קריאייטיב", prefix: "CR",
    fields: {
      title: { type: "text", label: "כותרת", required: true },
      product: { type: "ref", ref: "product", label: "מוצר" },
      hook: { type: "ref", ref: "hook", label: "תבנית הוק" },
      kind: { type: "select", label: "סוג", options: opt("video", "image", "copy", "landing") },
      brief: { type: "longtext", label: "בריף / תסריט (מקורי שלנו)" },
      asset_url: { type: "url", label: "קישור לנכס" },
      ai_tool: { type: "text", label: "כלי AI" },
      status: { type: "select", label: "סטטוס", options: opt("brief", "producing", "ready", "live", "retired"), default: "brief" },
      ctr: { type: "number", label: "CTR (%)" },
      hook_rate: { type: "number", label: "Hook rate (%)" },
      cpa: { type: "number", label: "CPA (₪)" },
    },
    list: ["title", "kind", "status", "ctr", "cpa"],
  },
  // Our own pictures, clips, voice-overs and video ads: made in the studio (studio.js pictures, media.js video/voice/ads)
  // or our own photos (e.g. the sample). Never supplier, marketplace or competitor material. A picture on the store page
  // is a line in product.images. status rendering + job = a video job still running (media.poll finishes it).
  asset: {
    label: "תמונות ונכסים", one: "נכס", prefix: "AS",
    note: "רק חומרים שלנו: תמונות, קליפים, קריינות ומודעות וידאו שנוצרו בסטודיו, או צילומים שלנו. בלי חומרים של ספקים, מרקטפלייסים או מתחרים.",
    fields: {
      title: { type: "text", label: "כותרת", required: true },
      kind: { type: "select", label: "סוג", options: opt("product", "lifestyle", "ad", "story", "banner", "other", "video", "voice", "ad_video"), default: "product" },
      url: { type: "url", label: "קישור לקובץ", required: true },
      source: { type: "select", label: "מקור", options: opt("generated", "ours"), default: "generated" },
      product: { type: "ref", ref: "product", label: "מוצר" },
      creative: { type: "ref", ref: "creative", label: "בריף" },
      brand: { type: "ref", ref: "brand", label: "מותג" },
      use: { type: "select", label: "שימוש", options: opt("store", "ads", "both", "none"), default: "both" },
      status: { type: "select", label: "סטטוס", options: opt("new", "approved", "rejected", "rendering", "failed"), default: "new" },
      aspect: { type: "text", label: "יחס" },
      seconds: { type: "number", label: "אורך (שניות)" },
      job: { type: "text", label: "עבודה בתהליך" },
      direction: { type: "longtext", label: "הכיוון שניתן" },
      prompt: { type: "longtext", label: "הפרומפט למודל" },
      references: { type: "text", label: "רפרנסים (נכסים שלנו)" },
      model: { type: "text", label: "מודל" },
      cost_usd: { type: "number", label: "עלות ($, הערכה)" },
      notes: { type: "longtext", label: "הערות" },
    },
    list: ["title", "kind", "use", "status", "product"],
  },
  experiment: {
    label: "ניסויים", one: "ניסוי", prefix: "EX",
    fields: {
      title: { type: "text", label: "ניסוי", required: true },
      product: { type: "ref", ref: "product", label: "מוצר" },
      hypothesis: { type: "longtext", label: "השערה", required: true },
      channel: { type: "select", label: "ערוץ", options: opt("meta", "tiktok", "google", "organic", "email", "site") },
      start: { type: "date", label: "התחלה" },
      end: { type: "date", label: "סיום" },
      budget: { type: "number", label: "תקציב (₪)" },
      spend: { type: "number", label: "הוצאה (₪)" },
      impressions: { type: "number", label: "חשיפות" },
      clicks: { type: "number", label: "קליקים" },
      add_to_cart: { type: "number", label: "הוספות לסל" },
      purchases: { type: "number", label: "רכישות" },
      revenue: { type: "number", label: "הכנסות (₪)" },
      ctr: { type: "number", label: "CTR (%)", computed: true },
      cpa: { type: "number", label: "CPA (₪)", computed: true },
      roas: { type: "number", label: "ROAS", computed: true },
      outcome: { type: "select", label: "תוצאה", options: opt("running", "winner", "loser", "inconclusive"), default: "running" },
      learning: { type: "longtext", label: "מה למדנו" },
    },
    list: ["title", "channel", "outcome", "spend", "roas", "cpa"],
  },
  campaign: {
    label: "קמפיינים", one: "קמפיין", prefix: "CP",
    fields: {
      name: { type: "text", label: "שם", required: true },
      platform: { type: "select", label: "פלטפורמה", options: opt("meta", "tiktok", "google") },
      external_id: { type: "text", label: "מזהה בפלטפורמה" },
      product: { type: "ref", ref: "product", label: "מוצר" },
      experiment: { type: "ref", ref: "experiment", label: "ניסוי" },
      status: { type: "select", label: "סטטוס", options: opt("draft", "active", "paused", "ended"), default: "draft" },
      daily_budget: { type: "number", label: "תקציב יומי (₪)" },
      spend: { type: "number", label: "הוצאה (₪)" },
      revenue: { type: "number", label: "הכנסות (₪)" },
      purchases: { type: "number", label: "רכישות" },
      roas: { type: "number", label: "ROAS", computed: true },
      cpa: { type: "number", label: "CPA (₪)", computed: true },
      notes: { type: "longtext", label: "הערות" },
    },
    list: ["name", "platform", "status", "daily_budget", "spend", "roas"],
  },
  order: {
    label: "הזמנות", one: "הזמנה", prefix: "OR",
    fields: {
      number: { type: "text", label: "מספר הזמנה", required: true },
      shopify_id: { type: "text", label: "מזהה Shopify" },
      created: { type: "date", label: "תאריך" },
      total: { type: "number", label: "סכום (₪)" },
      items: { type: "longtext", label: "פריטים" },
      financial: { type: "select", label: "תשלום", options: opt("pending", "paid", "refunded", "partially_refunded", "voided") },
      status: { type: "select", label: "סטטוס", options: opt("new", "ordered_from_supplier", "shipped", "delivered", "issue", "cancelled"), default: "new" },
      supplier_order: { type: "text", label: "הזמנה אצל הספק" },
      tracking: { type: "text", label: "מספר מעקב" },
      carrier: { type: "text", label: "חברת שילוח" },
      city: { type: "text", label: "עיר" },
      issue: { type: "longtext", label: "בעיה / פנייה" },
      brand: { type: "ref", ref: "brand", label: "מותג (חנות)" },
      fulfil_via: { type: "longtext", label: "ממי להזמין (מוצר ← ספק)" },
    },
    list: ["number", "created", "total", "status", "tracking"],
  },
  supplier: {
    label: "ספקים", one: "ספק", prefix: "SP",
    note: "פרטי קשר עסקיים של ספקים בלבד (מייל/וואטסאפ/אתר של העסק). כל מחיר ומשלוח עם קישור למקור; מה שהוערך מסומן כהערכה.",
    fields: {
      name: { type: "text", label: "שם הספק", required: true },
      // What people see everywhere (names.js); `name` stays the listing's own title, the key imports match on.
      short_name: { type: "text", label: "שם קצר בעברית (מה נמכר, 2–5 מילים, בלי מספרי פריט)" },
      product: { type: "ref", ref: "product", label: "מוצר" },
      // part: sold only as part of a kit (the ear cover next to the vest), so it has no price or profit of its own.
      role: { type: "select", label: "תפקיד במוצר", options: opt("main", "part") },
      kind: { type: "select", label: "סוג", options: opt("factory", "sourcing_agent", "wholesale_1688", "dropship_platform", "marketplace", "local_wholesaler", "other") },
      platform: { type: "text", label: "פלטפורמה / מקום" },
      url: { type: "url", label: "קישור" },
      status: { type: "select", label: "סטטוס", options: opt("candidate", "contacted", "quoted", "sample", "chosen", "rejected"), default: "candidate" },
      unit_cost: { type: "number", label: "מחיר יחידה (₪)" },
      shipping_il: { type: "number", label: "משלוח לישראל ליחידה (₪)" },
      shipping_days: { type: "number", label: "ימי משלוח לישראל" },
      moq: { type: "number", label: "כמות מינימום" },
      rating: { type: "number", label: "דירוג", min: 0, max: 5 },
      branding: { type: "select", label: "אריזה/מיתוג שלנו", options: opt("yes", "maybe", "no") },
      contact: { type: "text", label: "איש קשר עסקי" },
      contact_channel: { type: "text", label: "ערוץ קשר (מייל/וואטסאפ/WeChat של העסק)" },
      evidence: { type: "longtext", label: "מקורות ונתונים" },
      // Links to the supplier's own listing pictures (CJ API), for looking and comparing inside the app only: never on
      // the store (shopify.js refuses them) and never a reference for our generated pictures.
      images: { type: "longtext", label: "תמונות הספק (קישורים, לצפייה פנימית בלבד)" },
      notes: { type: "longtext", label: "הערות" },
    },
    list: ["name", "kind", "status", "unit_cost", "shipping_il", "shipping_days"],
  },
  competitor: {
    label: "מתחרים", one: "מתחרה", prefix: "CM",
    note: "חנות או מותג שמוכרים לאותו קהל או לאותה בעיה, בישראל או בעולם. רק עובדות (מחירים, הצעות, מדיניות, ספירות) ותובנות מסוכמות בניסוח שלנו: בלי ניסוחי שיווק, ביקורות, תמונות או קריאייטיב של המתחרה. הקטלוג והמחירים נבדקים אוטומטית (competitor_check); אתר שחוסם קריאה מקבל בדיקה מוכנה ל-Claude בדפדפן.",
    fields: {
      name: { type: "text", label: "שם", required: true },
      url: { type: "url", label: "אתר" },
      market: { type: "select", label: "שוק", options: opt("il", "global"), default: "il" },
      kind: { type: "select", label: "סוג", options: opt("store", "brand", "marketplace_seller", "content", "app", "other"), default: "store" },
      status: { type: "select", label: "מעקב", options: opt("direct", "indirect", "watching", "ignored"), default: "watching" },
      threat: { type: "number", label: "רמת איום 1–5", min: 1, max: 5 },
      product: { type: "ref", ref: "product", label: "מוצר שלנו שמתחרה בו" },
      problem: { type: "ref", ref: "problem", label: "בעיה" },
      match: { type: "text", label: "מילים לזיהוי המוצרים הרלוונטיים (מופרדות ב-|, למשל רתמ|harness)" },
      positioning: { type: "longtext", label: "מיצוב והבטחה (בניסוח שלנו)" },
      offers: { type: "longtext", label: "הצעות (משלוח חינם, מתנות, סטים, הנחות כמות)" },
      free_shipping_over: { type: "number", label: "משלוח חינם מעל (₪)" },
      shipping: { type: "text", label: "זמני ומחירי משלוח" },
      returns: { type: "text", label: "החזרות והחלפות" },
      size_exchange: { type: "select", label: "החלפת מידה", options: opt("free", "paid", "none", "unknown"), default: "unknown" },
      size_guide: { type: "select", label: "מדריך מידות", options: opt("interactive", "cm_table", "basic", "none", "unknown"), default: "unknown" },
      bundle: { type: "select", label: "סט / ערכה", options: opt("yes", "no", "unknown"), default: "unknown" },
      training: { type: "select", label: "אימון או הדרכה עם המוצר", options: opt("yes", "no", "unknown"), default: "unknown" },
      reviews_count: { type: "number", label: "ביקורות על המוצרים הרלוונטיים" },
      store_reviews: { type: "number", label: "ביקורות בכל החנות", computed: true },
      rating: { type: "number", label: "דירוג ממוצע", min: 0, max: 5 },
      review_themes: { type: "longtext", label: "נושאים בביקורות (מסוכם, בלי ציטוטים)" },
      ads_active: { type: "number", label: "מודעות פעילות" },
      ads_since: { type: "date", label: "המודעה הוותיקה רצה מאז" },
      ads_formats: { type: "text", label: "פורמטים של המודעות (וידאו/תמונה/קרוסלה)" },
      ads_angles: { type: "text", label: "סוגי הוקים במודעות (מבנה בלבד)" },
      traffic_visits: { type: "number", label: "ביקורים בחודש (הערכה ממקור ציבורי)" },
      traffic_source: { type: "text", label: "מקור הערכת הביקורים ותאריך" },
      followers: { type: "number", label: "עוקבים ברשתות (סה״כ)" },
      ad_library_url: { type: "url", label: "ספריית המודעות" },
      fb_page: { type: "text", label: "דף הפייסבוק (קישור לדף בספריית המודעות, מתמלא לבד)" },
      traffic: { type: "text", label: "סימני תנועה" },
      strengths: { type: "longtext", label: "חוזקות" },
      gaps: { type: "longtext", label: "פערים: איפה אנחנו טובים יותר" },
      evidence: { type: "longtext", label: "מקורות (קישורים ותאריכים)" },
      check_days: { type: "number", label: "בדיקה כל (ימים)", min: 1, max: 60, default: 7 },
      notes: { type: "longtext", label: "הערות" },
      platform: { type: "text", label: "פלטפורמה", computed: true },
      products_count: { type: "number", label: "מוצרים באתר", computed: true },
      focus_count: { type: "number", label: "מוצרים רלוונטיים", computed: true },
      price_min: { type: "number", label: "מחיר רלוונטי מינ׳ (₪)", computed: true },
      price_median: { type: "number", label: "מחיר רלוונטי חציון (₪)", computed: true },
      price_max: { type: "number", label: "מחיר רלוונטי מקס׳ (₪)", computed: true },
      last_checked: { type: "text", label: "נבדק", computed: true },
      check_status: { type: "text", label: "תוצאת הבדיקה", computed: true },
      changes: { type: "longtext", label: "מה השתנה בבדיקה האחרונה", computed: true },
      history: { type: "json", label: "היסטוריית בדיקות", computed: true },
      ads_longest_days: { type: "number", label: "ימים שהמודעה הוותיקה רצה", computed: true },
      ads_new_30d: { type: "number", label: "מודעות חדשות ב-30 יום", computed: true },
      ads_checked: { type: "text", label: "מודעות נבדקו", computed: true },
      ads_history: { type: "json", label: "היסטוריית מודעות", computed: true },
      visits_checked: { type: "text", label: "ביקורים נבדקו", computed: true },
      intel_status: { type: "text", label: "איסוף אוטומטי (מודעות ותנועה)", computed: true },
      traffic_rank: { type: "text", label: "דירוג תנועה (Tranco, Cloudflare Radar)", computed: true },
      est_orders_month: { type: "number", label: "הערכת הזמנות בחודש", computed: true },
      est_revenue_month: { type: "number", label: "הערכת מכירות בחודש (₪)", computed: true },
      sales_signals: { type: "longtext", label: "איך הוערכו המכירות", computed: true },
    },
    list: ["name", "status", "market", "threat", "price_min", "price_max", "ads_active", "est_orders_month", "last_checked"],
  },
  research: {
    label: "מחקר ונתונים", one: "מחקר", prefix: "RS",
    note: "הרצה אחת של כלי מחקר (ביקורות Amazon, השלמות החיפוש של Google, דירוג Tranco, Google Trends, TikTok, ספריית המודעות של Meta, Minea, Kalodata). נשמרים רק מספרים, ספירות ותובנות בניסוח שלנו: בלי ציטוטים מביקורות, ניסוחי מודעות או תמונות.",
    fields: {
      title: { type: "text", label: "מה נבדק", required: true },
      source: { type: "select", label: "מקור", options: opt("trends", "amazon_reviews", "suggest", "tiktok_ads", "tiktok_trends", "tiktok_videos", "meta_ads", "traffic", "minea", "kalodata", "other"), default: "other" },
      product: { type: "ref", ref: "product", label: "מוצר" },
      problem: { type: "ref", ref: "problem", label: "בעיה" },
      query: { type: "text", label: "מה הוזן" },
      status: { type: "select", label: "סטטוס", options: opt("running", "waiting", "done", "failed"), default: "done" },
      headline: { type: "text", label: "השורה החשובה" },
      summary: { type: "longtext", label: "סיכום" },
      notes: { type: "longtext", label: "הערות ומסקנות" },
      data: { type: "json", label: "נתונים מסוכמים", computed: true },
      items_read: { type: "number", label: "פריטים שנקראו", computed: true },
      finished: { type: "text", label: "הסתיים", computed: true },
    },
    list: ["title", "source", "status", "headline", "product"],
  },
  action: {
    label: "מוכן לביצוע", one: "פעולה מוכנה", prefix: "AC",
    note: "צעד שרק אדם יכול לעשות, מוכן כך שנשאר רק לאשר וללחוץ: קישורים ישירים (links: שורה 'תווית | https://…'), ערכים להעתקה (prefill: שורה 'תווית: ערך'), צעדים, טיוטת הודעה (to/subject/message) והנחיה ל-Claude בדפדפן (browser_prompt). בלי סיסמאות, ת״ז, פרטי אשראי או פרטי לקוחות. פנייה החוצה (kind outreach/form) מחכה לאישור (approval, status needs_approval) ונשלחת רק בלחיצה של אדם.",
    fields: {
      title: { type: "text", label: "מה לעשות", required: true },
      kind: { type: "select", label: "סוג", options: opt("outreach", "form", "signup", "purchase", "config", "check", "other"), default: "other" },
      status: { type: "select", label: "סטטוס", options: opt("needs_approval", "ready", "waiting_reply", "done", "skipped"), default: "ready" },
      area: { type: "select", label: "תחום", options: opt("research", "product", "creative", "store", "orders", "campaigns", "ops") },
      task: { type: "ref", ref: "task", label: "משימה" },
      product: { type: "ref", ref: "product", label: "מוצר" },
      supplier: { type: "ref", ref: "supplier", label: "ספק" },
      approval: { type: "text", label: "בקשת אישור (AP-)" },
      due: { type: "date", label: "יעד" },
      minutes: { type: "number", label: "דקות שלך (הערכה)" },
      why: { type: "longtext", label: "למה ומה זה פותח" },
      steps: { type: "longtext", label: "הצעדים" },
      links: { type: "longtext", label: "קישורים ישירים (תווית | קישור)" },
      prefill: { type: "longtext", label: "ערכים להעתקה (תווית: ערך)" },
      channel: { type: "select", label: "ערוץ", options: opt("email", "whatsapp", "platform", "form", "phone", "none"), default: "none" },
      to: { type: "text", label: "אל (כתובת עסקית)" },
      subject: { type: "text", label: "נושא" },
      message: { type: "longtext", label: "ההודעה (טיוטה)" },
      browser_prompt: { type: "longtext", label: "הנחיה ל-Claude בדפדפן" },
      sent_at: { type: "date", label: "נשלח" },
      follow_up: { type: "date", label: "תזכורת אם אין תשובה" },
      follow_ups: { type: "number", label: "תזכורות שנשלחו" },
      reply: { type: "longtext", label: "התשובה שהתקבלה" },
      result: { type: "longtext", label: "התוצאה" },
    },
    list: ["title", "kind", "status", "due", "minutes"],
  },
  brand: {
    label: "מותגים וחנויות", one: "מותג", prefix: "BR",
    note: "מותג אחד = חנות Shopify אחת. פרטי העסק כאן מופיעים בחנות (עמודי קשר ומדיניות), לכן רק פרטים עסקיים. הטוקנים של Shopify נשמרים בנפרד, אף פעם לא ברשומה.",
    fields: {
      name: { type: "text", label: "שם המותג", required: true },
      status: { type: "select", label: "שלב", options: opt("planning", "store_created", "connected", "setup", "live", "paused"), default: "planning" },
      shop: { type: "text", label: "כתובת Shopify (xxx.myshopify.com)" },
      problem: { type: "ref", ref: "problem", label: "הבעיה שהמותג פותר" },
      promise: { type: "longtext", label: "ההבטחה והמיצוב" },
      voice: { type: "longtext", label: "טון ושפה" },
      colors: { type: "text", label: "צבעים (hex, מופרדים בפסיק)" },
      logo_url: { type: "url", label: "לוגו" },
      support_email: { type: "text", label: "מייל שירות (של העסק)" },
      support_whatsapp: { type: "text", label: "וואטסאפ שירות (של העסק)" },
      business_name: { type: "text", label: "שם העסק הרשום" },
      business_id: { type: "text", label: "מספר עוסק / ח״פ" },
      business_address: { type: "text", label: "כתובת העסק" },
      shipping_days: { type: "text", label: "זמן משלוח ללקוח (למשל 10–20 ימי עסקים)" },
      shipping_price: { type: "number", label: "מחיר משלוח (₪)" },
      free_shipping_over: { type: "number", label: "משלוח חינם מעל (₪)" },
      returns_days: { type: "number", label: "ימים לביטול עסקה", default: 14 },
      size_exchange: { type: "longtext", label: "מדיניות החלפת מידה" },
      setup_report: { type: "longtext", label: "בדיקת החנות האחרונה", computed: true },
      checked: { type: "text", label: "נבדק", computed: true },
      notes: { type: "longtext", label: "הערות" },
    },
    list: ["name", "status", "shop", "checked"],
  },
  learning: {
    label: "לקחים", one: "לקח", prefix: "LN",
    fields: {
      insight: { type: "longtext", label: "התובנה", required: true },
      topic: { type: "select", label: "תחום", options: opt("research", "product", "creative", "campaign", "site", "ops", "model") },
      evidence: { type: "longtext", label: "ראיה" },
      source: { type: "text", label: "מקור (ניסוי/ריצה)" },
      confidence: { type: "select", label: "ביטחון", options: opt("low", "medium", "high"), default: "medium" },
    },
    list: ["insight", "topic", "confidence"],
  },
  task: {
    label: "משימות", one: "משימה", prefix: "TK",
    fields: {
      title: { type: "text", label: "משימה", required: true },
      area: { type: "select", label: "תחום", options: opt("research", "product", "creative", "store", "orders", "campaigns", "ops") },
      status: { type: "select", label: "סטטוס", options: opt("todo", "doing", "waiting", "done"), default: "todo" },
      due: { type: "date", label: "יעד" },
      phase: { type: "select", label: "שלב בתוכנית", options: opt("p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9") },
      notes: { type: "longtext", label: "הערות" },
    },
    list: ["title", "area", "status", "due"],
  },
  approval: {
    label: "אישורים", one: "בקשת אישור", prefix: "AP",
    note: "רק כסף, פרסום לציבור, משפט, מותג ופנייה החוצה (outreach: הודעות לספקים ולעסקים, related = מזהי הפעולות AC-) מגיעים לכאן. ההחלטה נעשית בכפתורים (או בכלי decide_approval), לא בעריכת הסטטוס.",
    fields: {
      title: { type: "text", label: "מה לאשר", required: true },
      kind: { type: "select", label: "סוג", options: opt("money", "publish", "legal", "brand", "outreach"), required: true },
      recommendation: { type: "longtext", label: "ההמלצה ולמה", required: true },
      alternatives: { type: "longtext", label: "חלופות" },
      cost: { type: "number", label: "עלות (₪)" },
      evidence: { type: "longtext", label: "ראיות (קישורים, רשומות)" },
      related: { type: "text", label: "רשומות קשורות (מזהים)" },
      status: { type: "select", label: "סטטוס", options: opt("pending", "approved", "rejected", "changes"), default: "pending", computed: true },
      decision_note: { type: "longtext", label: "הערת ההחלטה", computed: true },
      decided_at: { type: "text", label: "הוחלט", computed: true },
      task: { type: "text", label: "משימת ביצוע", computed: true },
    },
    list: ["title", "kind", "status", "cost"],
  },
  finance: {
    label: "כספים", one: "תמונת מצב כספית", prefix: "FN",
    note: "סכומים בש״ח. ההכנסות כוללות מע״מ; רזרבת המע״מ והרווח מחושבים (בלי קיזוז מע״מ תשומות, שהרו״ח מחשב).",
    fields: {
      period: { type: "text", label: "תקופה (2027-01 או 2027-W05)", required: true },
      revenue: { type: "number", label: "הכנסות כולל מע״מ" },
      refunds: { type: "number", label: "החזרים" },
      cogs: { type: "number", label: "עלות מוצרים" },
      shipping: { type: "number", label: "משלוחים" },
      fees: { type: "number", label: "עמלות סליקה ופלטפורמה" },
      ad_spend: { type: "number", label: "פרסום" },
      tools: { type: "number", label: "כלים ומנויים" },
      vat_reserve: { type: "number", label: "רזרבת מע״מ", computed: true },
      profit: { type: "number", label: "רווח לפני מס", computed: true },
      notes: { type: "longtext", label: "הערות (מה הוערך ומה נמדד)" },
    },
    list: ["period", "revenue", "ad_spend", "profit", "vat_reserve"],
  },
  agent: {
    label: "סוכנים", one: "סוכן", prefix: "AG",
    fields: {
      name: { type: "text", label: "שם", required: true },
      instructions: { type: "longtext", label: "הוראות", required: true },
      schedule: { type: "select", label: "תזמון", options: opt("manual", "hourly", "daily", "weekly"), default: "manual" },
      weekday: { type: "number", label: "יום בשבוע (0=ראשון)", min: 0, max: 6 },
      hour: { type: "number", label: "שעה (שעון ישראל)", min: 0, max: 23, default: 8 },
      web: { type: "select", label: "חיפוש ברשת", options: opt("yes", "no"), default: "yes" },
      enabled: { type: "select", label: "פעיל", options: opt("yes", "no"), default: "yes" },
      last_run: { type: "text", label: "ריצה אחרונה", computed: true },
      last_status: { type: "text", label: "תוצאה אחרונה", computed: true },
    },
    list: ["name", "schedule", "hour", "enabled", "last_run", "last_status"],
  },
  run: {
    label: "ריצות סוכנים", one: "ריצה", prefix: "RN", readOnly: true,
    fields: {
      agent: { type: "ref", ref: "agent", label: "סוכן" },
      trigger: { type: "text", label: "הפעלה" },
      status: { type: "text", label: "סטטוס" },
      started: { type: "text", label: "התחיל" },
      finished: { type: "text", label: "הסתיים" },
      summary: { type: "longtext", label: "סיכום" },
      steps: { type: "json", label: "צעדים" },
      usage: { type: "json", label: "טוקנים" },
      stop: { type: "text", label: "למה נעצרה" },
      continued_from: { type: "text", label: "המשך של" },
      continued_by: { type: "text", label: "הומשכה ב" },
      continues: { type: "number", label: "מספר המשכים" },
    },
    list: ["agent", "trigger", "status", "started"],
  },
};

// The product-scorer skill's weights, the model's starting point.
// c_competition (added later) took weight from proven spend and differentiation, which it partly measured before.
const DEFAULT_WEIGHTS = { c_pain: 0.2, c_spend: 0.15, c_demand_il: 0.15, c_margin: 0.15, c_brand: 0.1, c_gap: 0.05, c_competition: 0.1, c_regulatory: 0.05, c_shipping: 0.05 };
const CRITERIA = Object.keys(DEFAULT_WEIGHTS);

const now = () => new Date().toISOString();
const round = (n, d = 2) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
const bad = (message) => Object.assign(new Error(message), { status: 400, code: "bad_input" });
const typeOf = (t) => { const T = TYPES[t]; if (!T) throw bad(`Unknown type "${t}". Types: ${Object.keys(TYPES).join(", ")}.`); return T; };

async function weights() {
  const w = await S.hget("cfg", "weights");
  if (!w || !w.values) return { values: { ...DEFAULT_WEIGHTS }, version: 1, history: [] };
  // Weights saved before a criterion existed: the new one gets its default share, the rest shrink in proportion.
  const missing = CRITERIA.filter((c) => w.values[c] == null);
  if (missing.length) {
    const add = missing.reduce((a, c) => a + DEFAULT_WEIGHTS[c], 0);
    const values = {};
    for (const c of CRITERIA) values[c] = w.values[c] == null ? DEFAULT_WEIGHTS[c] : round(w.values[c] * (1 - add), 3);
    return { ...w, values };
  }
  return w;
}

// Fields computed from others, per type.
function computeProduct(r, w) {
  const vals = CRITERIA.map((c) => r[c]);
  if (vals.every((v) => v == null)) { r.score = null; r.veto = ""; return; }
  let total = 0, wsum = 0;
  for (const c of CRITERIA) if (r[c] != null) { total += r[c] * w[c]; wsum += w[c]; }
  r.score = wsum ? round(total / wsum) : null;
  const vetoes = CRITERIA.filter((c) => TYPES.product.fields[c].veto && r[c] === 1).map((c) => TYPES.product.fields[c].label.replace("ציון: ", ""));
  r.veto = vetoes.length ? `וטו: ${vetoes.join(", ")}` : "";
}
function computeFunnel(r) {
  r.ctr = r.impressions ? round((100 * (r.clicks || 0)) / r.impressions) : r.ctr ?? null;
  r.cpa = r.purchases ? round((r.spend || 0) / r.purchases) : null;
  r.roas = r.spend ? round((r.revenue || 0) / r.spend) : null;
}

function computeFinance(r) {
  const gross = (r.revenue || 0) - (r.refunds || 0);
  const net = gross / 1.18;
  r.vat_reserve = round(gross - net);
  r.profit = round(net - (r.cogs || 0) - (r.shipping || 0) - (r.fees || 0) - (r.ad_spend || 0) - (r.tools || 0));
}

function clean(type, input, existing) {
  const T = typeOf(type);
  const out = { ...(existing || {}) };
  for (const [k, v] of Object.entries(input || {})) {
    const f = T.fields[k];
    if (!f) continue; // unknown fields are ignored
    if (f.computed || v === undefined) continue;
    if (v === null || v === "") { delete out[k]; continue; }
    switch (f.type) {
      case "number": {
        const n = Number(v);
        if (!Number.isFinite(n)) throw bad(`${k}: expected a number.`);
        if (f.min != null && n < f.min) throw bad(`${k}: at least ${f.min}.`);
        if (f.max != null && n > f.max) throw bad(`${k}: at most ${f.max}.`);
        out[k] = n; break;
      }
      case "select":
        if (!f.options.includes(String(v))) throw bad(`${k}: one of ${f.options.join(", ")}.`);
        out[k] = String(v); break;
      case "date":
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw bad(`${k}: a date YYYY-MM-DD.`);
        out[k] = String(v); break;
      case "url":
        if (!/^https?:\/\//i.test(String(v))) throw bad(`${k}: an http(s) link.`);
        out[k] = String(v).slice(0, 2000); break;
      case "json": out[k] = v; break;
      default: out[k] = String(v).slice(0, f.type === "longtext" ? 20000 : 500);
    }
  }
  for (const [k, f] of Object.entries(T.fields)) {
    if (out[k] == null && f.default != null && !existing) out[k] = f.default;
    if (f.required && (out[k] == null || out[k] === "")) throw bad(`${k} (${f.label}) is required.`);
  }
  return out;
}

async function get(type, id) { typeOf(type); return S.hget(`rec:${type}`, id); }
async function list(type, filter, limit) {
  typeOf(type);
  const all = Object.values(await S.hall(`rec:${type}`)).filter(Boolean);
  let rows = all;
  if (filter && typeof filter === "object") {
    rows = rows.filter((r) => Object.entries(filter).every(([k, v]) => v == null || v === "" || String(r[k]) === String(v)));
  }
  rows.sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || "")));
  return limit ? rows.slice(0, limit) : rows;
}

// Create (no id) or update (id). by: "owner" | "claude" | "agent:<id>" | "shopify"…
async function save(type, input, id, by) {
  const T = typeOf(type);
  let existing = null;
  if (id) {
    existing = await get(type, id);
    if (!existing) throw Object.assign(bad(`No ${type} ${id}.`), { status: 404 });
  }
  const r = clean(type, input, existing);
  for (const [k, f] of Object.entries(T.fields)) {
    if (f.type === "ref" && r[k]) {
      const target = await get(f.ref, r[k]);
      if (!target) throw bad(`${k}: no ${f.ref} ${r[k]}.`);
    }
  }
  if (!existing) {
    const n = await S.incr("seq", type);
    r.id = `${T.prefix}-${String(n).padStart(3, "0")}`;
    r.created = now();
    r.created_by = by || "owner";
  }
  r.updated = now();
  r.updated_by = by || "owner";
  if (type === "product") computeProduct(r, (await weights()).values);
  if (type === "experiment" || type === "campaign") computeFunnel(r);
  if (type === "finance") computeFinance(r);
  if (type === "action") await require("./actions.js").gate(r, existing, by);
  // A picture saved from a link that expires is copied to our own storage first.
  if (type === "asset" && (!existing || existing.url !== r.url)) r.url = await require("./studio.js").keepUrl(r.url);
  // A request sent back for changes goes back to the owner once it is revised.
  if (type === "approval" && existing && existing.status === "changes") r.status = "pending";
  await S.hset(`rec:${type}`, r.id, r);
  await S.push("log", { at: r.updated, by: r.updated_by, type, id: r.id, action: existing ? "update" : "create", title: titleOf(type, r) });
  // People hear about what waits for them (approvals, orders, supplier replies…): notify.js decides who and how.
  await require("./notify.js").onSave(type, r, existing, by);
  // A picture whose link changed stays on the store page it was on.
  if (type === "asset" && existing && existing.url && existing.url !== r.url) {
    for (const p of await list("product")) {
      const urls = String(p.images || "").split(/\r?\n/).map((u) => u.trim());
      if (urls.includes(existing.url)) await save("product", { images: urls.map((u) => (u === existing.url ? r.url : u)).filter(Boolean).join("\n") }, p.id, by);
    }
  }
  // An experiment closed with a learning leaves a learning behind (once).
  if (type === "experiment" && r.learning && r.outcome && r.outcome !== "running" && !r.learning_id) {
    const ln = await save("learning", { insight: r.learning, topic: "campaign", source: r.id, evidence: `ROAS ${r.roas ?? "-"}, CPA ${r.cpa ?? "-"}, CTR ${r.ctr ?? "-"}%`, confidence: r.purchases >= 10 ? "high" : "medium" }, null, by);
    r.learning_id = ln.id;
    await S.hset(`rec:${type}`, r.id, r);
  }
  return r;
}
// Fields the app itself sets (computed ones too, e.g. a product's Shopify id after a push). No validation beyond the type.
async function setSystem(type, id, fields, by) {
  typeOf(type);
  const r = await get(type, id);
  if (!r) throw Object.assign(bad(`No ${type} ${id}.`), { status: 404 });
  for (const [k, v] of Object.entries(fields)) { if (v == null) delete r[k]; else r[k] = v; }
  r.updated = now();
  r.updated_by = by || "app";
  await S.hset(`rec:${type}`, id, r);
  await S.push("log", { at: r.updated, by: r.updated_by, type, id, action: "update", title: titleOf(type, r) });
  return r;
}
async function remove(type, id, by) {
  typeOf(type);
  const r = await get(type, id);
  if (!r) return false;
  await S.hdel(`rec:${type}`, id);
  await S.push("log", { at: now(), by: by || "owner", type, id, action: "delete", title: titleOf(type, r) });
  return true;
}
// The owner's decision on an approval request. approved → a task to carry it out; rejected → a learning (why), so
// the agents don't ask again; changes → back to the agents with the note (it returns to pending when revised).
const KIND_AREA = { money: "ops", publish: "store", legal: "ops", brand: "store", outreach: "product" };
async function decide(id, decision, note, by, name) {
  const who = name || "הבעלים";
  if (!["approved", "rejected", "changes"].includes(decision)) throw bad("decision: approved, rejected or changes.");
  const r = await get("approval", id);
  if (!r) throw Object.assign(bad(`No approval ${id}.`), { status: 404 });
  if (!["pending", "changes"].includes(r.status)) throw bad(`${id} was already decided (${r.status}).`);
  const n = note ? String(note).slice(0, 5000) : "";
  if (decision === "rejected" && !n) throw bad("A rejection needs a reason (note), so the agents learn from it.");
  r.status = decision;
  r.decision_note = n;
  r.decided_at = now();
  r.updated = r.decided_at;
  r.updated_by = by || "owner";
  r.decided_by = by || "owner";
  // Outreach (messages to suppliers and businesses) is carried out by its prepared actions (actions.js), not a task.
  const linked = /\bAC-\d+/.test(String(r.related || ""));
  if (decision === "approved" && r.kind !== "outreach") {
    const t = await save("task", { title: `לבצע (אושר ${id}): ${r.title}`.slice(0, 500), area: KIND_AREA[r.kind] || "ops", status: "todo", notes: `${r.recommendation}${r.cost != null ? `\nעלות מאושרת: ${r.cost} ₪` : ""}${n ? `\nהערת ${who}: ${n}` : ""}` }, null, by);
    r.task = t.id;
  }
  if (linked) { await S.hset("rec:approval", id, r); r.actions = await require("./actions.js").onDecision(r, decision, by); }
  if (decision === "rejected") {
    await save("learning", { insight: `${who} דחה: ${r.title}. הסיבה: ${n}`, topic: "ops", source: id, confidence: "high" }, null, by);
  }
  await S.hset("rec:approval", id, r);
  await S.push("log", { at: r.updated, by: r.updated_by, type: "approval", id, action: decision, title: titleOf("approval", r) });
  // The other deciders hear what was decided, so nobody opens a request that's already done.
  const verb = { approved: "אישר/ה", rejected: "דחה/תה", changes: "החזיר/ה לתיקון" }[decision];
  await require("./notify.js").emit("approval", { title: `${who} ${verb}: ${r.title}`, body: n || "", url: `/#approval/${id}`, tag: id, ref: id, by: by || "owner" });
  return r;
}

// Everything connected to one record: records that link to it (ref fields) and records that mention its id in their
// text, plus agent runs that mention it. Used by the record page's "connections" and by the assistant's context.
async function related(type, id) {
  typeOf(type);
  const rec = await get(type, id);
  if (!rec) throw Object.assign(bad(`No ${type} ${id}.`), { status: 404 });
  const re = new RegExp(`\\b${String(id).replace(/[^\w-]/g, "")}\\b`);
  const out = {};
  // what this record links to
  const links = [];
  for (const [k, f] of Object.entries(TYPES[type].fields)) {
    if (f.type === "ref" && rec[k]) { const t = await get(f.ref, rec[k]); if (t) links.push({ type: f.ref, id: t.id, title: titleOf(f.ref, t), field: k }); }
  }
  out.links = links;
  for (const t of Object.keys(TYPES)) {
    if (t === "agent") continue;
    const refFields = Object.entries(TYPES[t].fields).filter(([, f]) => f.type === "ref" && f.ref === type).map(([k]) => k);
    const rows = (await list(t)).filter((r) => r.id !== id && (refFields.some((k) => r[k] === id) || re.test(Object.entries(r).filter(([k]) => k !== "steps" && k !== "id").map(([, v]) => (typeof v === "string" ? v : "")).join(" "))));
    if (rows.length) out[t] = rows.slice(0, 50).map((r) => {
      const T = TYPES[t];
      const o = { id: r.id, title: titleOf(t, r), updated: r.updated, linked: refFields.some((k) => r[k] === id) };
      for (const k of ["status", "stage", "outcome", "kind", "due", "unit_cost", "shipping_il", "shipping_days", "moq", "rating", "contact", "contact_channel", "platform", "url", "started", "agent", "topic", "confidence", "score", "threat", "market", "price_min", "price_max", "last_checked", "use", "source", "aspect", "brief", "hook"]) if (T.fields[k] && r[k] != null) o[k] = r[k];
      if (T.fields.images && r.images) o.image = String(r.images).split(/\r?\n/)[0];
      if (t === "run") o.summary = String(r.summary || "").slice(0, 300);
      return o;
    });
  }
  return out;
}

// One approval with everything it decides, so the owner can decide without hunting: every record it names (related
// first, then ids in its text), each with the fields that say what is being approved, plus for an outreach message its
// supplier and product. Agents and runs are left out; secrets never live in records.
const PACKET_SKIP = new Set(["agent", "run", "approval"]);
async function approvalPacket(id) {
  const a = await get("approval", id);
  if (!a) throw Object.assign(bad(`No approval ${id}.`), { status: 404 });
  const byPrefix = Object.fromEntries(Object.entries(TYPES).map(([t, T]) => [T.prefix, t]));
  const idsIn = (s) => String(s || "").match(/\b[A-Z]{2}-\d+\b/g) || [];
  const seen = new Set(), order = [];
  for (const rid of [...idsIn(a.related), ...idsIn(a.recommendation), ...idsIn(a.alternatives), ...idsIn(a.evidence)]) {
    const t = byPrefix[rid.slice(0, 2)];
    if (!t || PACKET_SKIP.has(t) || seen.has(rid)) continue;
    seen.add(rid); order.push({ type: t, id: rid, direct: idsIn(a.related).includes(rid) });
  }
  const items = [];
  const names = {};
  const nameOf = async (t, rid) => { const k = `${t}:${rid}`; if (!(k in names)) { const r = await get(t, rid); names[k] = r ? titleOf(t, r) : null; } return names[k]; };
  for (const o of order.slice(0, 40)) {
    const r = await get(o.type, o.id);
    if (!r) { items.push({ ...o, missing: true }); continue; }
    const item = { ...o, title: titleOf(o.type, r), record: r };
    if (o.type === "action") {
      if (r.supplier) item.supplier_name = await nameOf("supplier", r.supplier);
      if (r.product) item.product_name = await nameOf("product", r.product);
      // Waits for another request: shown for context, this decision doesn't touch it.
      const held = r.status === "needs_approval" ? await require("./actions.js").heldBy(r, id) : null;
      if (held) item.held_by = held;
    }
    if (o.type === "supplier" && r.product) item.product_name = await nameOf("product", r.product);
    items.push(item);
  }
  return { approval: a, items };
}

function titleOf(type, r) {
  const T = TYPES[type];
  const k = T.list[0];
  return String(r[k] ?? r.id).slice(0, 120);
}
async function search(q, limit) {
  const s = String(q || "").trim().toLowerCase();
  if (!s) return [];
  const out = [];
  for (const type of Object.keys(TYPES)) {
    if (type === "run") continue;
    for (const r of await list(type)) {
      const hay = Object.entries(r).filter(([k]) => k !== "steps").map(([, v]) => (typeof v === "string" ? v : "")).join(" ").toLowerCase();
      if (r.id.toLowerCase() === s || hay.includes(s)) out.push({ type, id: r.id, title: titleOf(type, r) });
      if (out.length >= (limit || 30)) return out;
    }
  }
  return out;
}

// ---------- the learning scorer ----------
// Products that reached a verdict (winner/scaling vs killed after testing, or their experiments' outcomes) teach the
// weights: a criterion whose scores separate winners from losers gains weight. Each step moves at most 25% of the way,
// weights stay between 0.02 and 0.4 and sum to 1. Needs at least 5 decided products with scores.
async function recalibrate(by) {
  const w = await weights();
  const products = await list("product");
  const experiments = await list("experiment");
  const verdict = (p) => {
    if (p.stage === "winner" || p.stage === "scaling") return 1;
    const ex = experiments.filter((e) => e.product === p.id && e.outcome && e.outcome !== "running" && e.outcome !== "inconclusive");
    if (ex.some((e) => e.outcome === "winner")) return 1;
    if (p.stage === "killed" && ex.length) return 0;
    if (ex.length && ex.every((e) => e.outcome === "loser")) return 0;
    return null;
  };
  const decided = products.map((p) => ({ p, v: verdict(p) })).filter((x) => x.v != null && CRITERIA.some((c) => x.p[c] != null));
  const winners = decided.filter((x) => x.v === 1), losers = decided.filter((x) => x.v === 0);
  if (decided.length < 5 || !winners.length || !losers.length) {
    return { changed: false, reason: `צריך לפחות 5 מוצרים עם הכרעה, וגם מנצח וגם מפסיד (יש ${decided.length}: ${winners.length} מנצחים, ${losers.length} מפסידים).`, weights: w.values };
  }
  const mean = (arr, c) => { const v = arr.map((x) => x.p[c]).filter((n) => n != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const sep = {};
  for (const c of CRITERIA) { const a = mean(winners, c), b = mean(losers, c); sep[c] = a != null && b != null ? Math.max(0, a - b) : 0; }
  const sepSum = Object.values(sep).reduce((a, b) => a + b, 0);
  if (!sepSum) return { changed: false, reason: "אף קריטריון לא מפריד בין מנצחים למפסידים עדיין.", weights: w.values };
  const next = {};
  for (const c of CRITERIA) {
    const target = sep[c] / sepSum;
    next[c] = Math.min(0.4, Math.max(0.02, w.values[c] + 0.25 * (target - w.values[c])));
  }
  const sum = Object.values(next).reduce((a, b) => a + b, 0);
  for (const c of CRITERIA) next[c] = round(next[c] / sum, 3);
  const change = { at: now(), by: by || "owner", from: w.values, to: next, decided: decided.length, separation: Object.fromEntries(Object.entries(sep).map(([k, v]) => [k, round(v)])) };
  const saved = { values: next, version: (w.version || 1) + 1, history: [change, ...(w.history || [])].slice(0, 20) };
  await S.hset("cfg", "weights", saved);
  // Re-score every product under the new weights.
  for (const p of products) { computeProduct(p, next); await S.hset("rec:product", p.id, p); }
  const moved = CRITERIA.map((c) => `${TYPES.product.fields[c].label.replace("ציון: ", "")} ${w.values[c]}→${next[c]}`).join(", ");
  await save("learning", { insight: `מודל הניקוד עודכן (גרסה ${saved.version}) לפי ${decided.length} מוצרים שהוכרעו: ${moved}`, topic: "model", confidence: decided.length >= 10 ? "high" : "medium", evidence: JSON.stringify(change.separation) }, null, by);
  return { changed: true, version: saved.version, weights: next, separation: change.separation };
}

// Israeli unit economics for one sale. VAT 18% (Israel since 2025-01-01). Platform fees are a guess the owner can change.
function unitEconomics({ price, cost, shipping_cost, cpa, vat, fee_pct }) {
  const v = vat == null ? 0.18 : Number(vat);
  const net = Number(price || 0) / (1 + v);
  const fees = net * (fee_pct == null ? 0.035 : Number(fee_pct));
  const cogs = Number(cost || 0) + Number(shipping_cost || 0);
  const gross = net - fees - cogs;
  const profit = gross - Number(cpa || 0);
  return {
    price_incl_vat: round(Number(price || 0)), price_net: round(net), vat_rate: v, payment_fees: round(fees), cogs: round(cogs),
    gross_profit_before_ads: round(gross), gross_margin_pct: net ? round((100 * gross) / net, 1) : null,
    break_even_cpa: round(gross), break_even_roas: gross > 0 ? round(Number(price || 0) / gross) : null,
    profit_per_order_at_cpa: cpa != null ? round(profit) : null,
  };
}

async function overview() {
  const counts = {};
  for (const t of Object.keys(TYPES)) counts[t] = (await list(t)).length;
  const products = await list("product");
  const byStage = {};
  for (const p of products) byStage[p.stage || "idea"] = (byStage[p.stage || "idea"] || 0) + 1;
  const top = products.filter((p) => p.score != null && !p.veto && p.stage !== "killed").sort((a, b) => b.score - a.score).slice(0, 5).map((p) => ({ id: p.id, name: p.name, score: p.score, stage: p.stage }));
  const ex = await list("experiment");
  const spend = ex.reduce((a, e) => a + (e.spend || 0), 0), revenue = ex.reduce((a, e) => a + (e.revenue || 0), 0);
  const orders = await list("order");
  const since = Date.now() - 30 * 864e5;
  const recent = orders.filter((o) => o.created && Date.parse(o.created) >= since);
  const stuck = orders.filter((o) => ["new", "ordered_from_supplier"].includes(o.status) && o.created && Date.parse(o.created) < Date.now() - 5 * 864e5).length;
  const tasks = (await list("task")).filter((t) => t.status !== "done");
  const approvals = (await list("approval")).filter((a) => a.status === "pending");
  // The day's picture for the home screen: what the agents did in the last 24 hours, and the business manager's brief.
  const agents = await list("agent");
  const agentName = (id) => (agents.find((a) => a.id === id) || {}).name || id;
  const runs = (await list("run")).sort((a, b) => String(b.started || "").localeCompare(String(a.started || "")));
  const dayAgo = Date.now() - 864e5;
  const manager = agents.find((a) => a.name === "המנהל הראשי") || agents.find((a) => a.name === "מנהל העסק");
  const brief = manager ? runs.find((r) => r.agent === manager.id && r.status === "done" && r.summary) : null;
  return {
    today: now().slice(0, 10), counts, products_by_stage: byStage, top_products: top,
    tests: { running: ex.filter((e) => e.outcome === "running").length, spend: round(spend), revenue: round(revenue), roas: spend ? round(revenue / spend) : null },
    orders_30d: { count: recent.length, revenue: round(recent.reduce((a, o) => a + (o.total || 0), 0)), stuck_over_5_days: stuck, issues: orders.filter((o) => o.status === "issue").length },
    approvals_pending: approvals.map((a) => ({ id: a.id, title: a.title, kind: a.kind, cost: a.cost ?? null, by: a.created_by, recommendation: String(a.recommendation || "").slice(0, 600), created: a.created })),
    approvals_changes: (await list("approval")).filter((a) => a.status === "changes").length,
    // Prepared steps that only a person can do: ready now (approved or needing no approval), and replies awaited.
    actions_ready: (await list("action")).filter((a) => a.status === "ready").sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).slice(0, 12).map((a) => ({ id: a.id, title: a.title, kind: a.kind, channel: a.channel, due: a.due, minutes: a.minutes ?? null, follow_ups: a.follow_ups || 0 })),
    actions_waiting_reply: (await list("action")).filter((a) => a.status === "waiting_reply").length,
    daily_brief: brief ? { run: brief.id, agent: brief.agent, at: brief.finished || brief.started, text: String(brief.summary).slice(0, 4000) } : null,
    recent_runs: runs.filter((r) => Date.parse(r.started || 0) >= dayAgo).slice(0, 12).map((r) => ({ id: r.id, agent: r.agent, agent_name: agentName(r.agent), status: r.status, started: r.started, summary: String(r.summary || "").slice(0, 400) })),
    agents_active: agents.filter((a) => a.enabled !== "no").length,
    agent_names: Object.fromEntries(agents.map((a) => [a.id, a.name])),
    auto_runs: ((await S.hget("cfg", "autoruns")) || {}).on === true,
    agents_off: agents.filter((a) => a.enabled === "no").map((a) => a.id),
    open_tasks_count: tasks.length,
    open_tasks: tasks.sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).slice(0, 10).map((t) => ({ id: t.id, title: t.title, status: t.status, due: t.due, area: t.area })),
    recent_learnings: (await list("learning", null, 5)).map((l) => ({ id: l.id, insight: l.insight, topic: l.topic })),
    // Competition at a glance for the home screen: the lead product's market reading and the biggest competitors.
    market: await (async () => {
      const lead = products.find((p) => top[0] && p.id === top[0].id);
      const comps = (await list("competitor")).filter((c) => c.status !== "dropped" && c.status !== "ignored")
        .sort((a, b) => (b.threat || 0) - (a.threat || 0) || (b.est_orders_month || 0) - (a.est_orders_month || 0));
      return {
        product: lead ? { id: lead.id, name: lead.name, c_competition: lead.c_competition ?? null, note: lead.competition_note || "", orders_est: lead.market_orders_est ?? null } : null,
        competitors_count: comps.length,
        competitors: comps.slice(0, 3).map((c) => ({ id: c.id, name: c.name, threat: c.threat ?? null, est_orders_month: c.est_orders_month ?? null, est_revenue_month: c.est_revenue_month ?? null, ads_active: c.ads_active ?? null, traffic_visits: c.traffic_visits ?? null, price_min: c.price_min ?? null, price_max: c.price_max ?? null })),
      };
    })(),
    weights: (await weights()).values,
    recent_changes: await S.range("log", 15),
  };
}

// Bulk import, idempotent: each item is { type, fields, refs? }. A record whose title field (the type's first list
// column) matches an existing one is updated, otherwise created. refs: { field: "<title of the referenced record>" }
// resolves links by title, so an import can link records it creates in the same batch. optional_refs: true leaves a
// link empty when its target doesn't exist (seed items whose tasks may be missing on a fresh store). Used by the project's opening
// data (data/seed.js) and by Claude's import_records tool.
async function importRecords(items, by) {
  const out = { created: 0, updated: 0, errors: [], ids: [] };
  for (const [i, it] of (Array.isArray(items) ? items : []).entries()) {
    try {
      const T = typeOf(it.type);
      if (T.readOnly) throw bad(`${it.type} can't be imported.`);
      const key = T.list[0];
      const fields = { ...(it.fields || {}) };
      for (const [f, title] of Object.entries(it.refs || {})) {
        const def = T.fields[f];
        if (!def || def.type !== "ref") throw bad(`${f} is not a link field of ${it.type}.`);
        const target = (await list(def.ref)).find((r) => String(r[TYPES[def.ref].list[0]]) === String(title));
        if (!target) { if (it.optional_refs) continue; throw bad(`${f}: no ${def.ref} titled "${title}".`); }
        fields[f] = target.id;
      }
      const existing = fields[key] != null ? (await list(it.type)).find((r) => String(r[key]) === String(fields[key])) : null;
      const r = await save(it.type, fields, existing ? existing.id : null, by);
      out[existing ? "updated" : "created"]++;
      out.ids.push(r.id);
    } catch (e) {
      out.errors.push({ index: i, type: it && it.type, error: e.message });
    }
  }
  return out;
}

module.exports = { setSystem, related, approvalPacket, TYPES, CRITERIA, DEFAULT_WEIGHTS, get, list, save, remove, search, weights, recalibrate, unitEconomics, overview, titleOf, typeOf, importRecords, decide };
