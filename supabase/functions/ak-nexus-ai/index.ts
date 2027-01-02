import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "POST required" }), { status: 405, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    const auth = req.headers.get("Authorization");
    if (!auth) throw new Error("Login required");
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    if (!geminiKey) throw new Error("Gemini AI is not configured yet. Add GEMINI_API_KEY as a Supabase Edge Function secret.");

    const db = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: auth } } });
    const { data: { user }, error: userError } = await db.auth.getUser();
    if (userError || !user) throw new Error("Please login again.");

    const body = await req.json();
    const question = String(body.question || "").trim().slice(0, 1500);
    const branchId = body.branch_id ? String(body.branch_id) : null;
    if (!question) throw new Error("Please type your question.");

    // Read-only business context. RLS remains enforced through the signed-in user's JWT.
    let stockQuery = db.from("stock_balances").select("branch_id,product_id,quantity").limit(500);
    if (branchId) stockQuery = stockQuery.eq("branch_id", branchId);
    const [branchesRes, productsRes, stockRes, movementsRes, salesRes, purchasesRes, expensesRes, customersRes, servicesRes, amcRes] = await Promise.all([
      db.from("branches").select("id,name").limit(50),
      db.from("products").select("id,product_name,model,sku").limit(500),
      stockQuery,
      db.from("stock_movements").select("branch_id,product_id,movement_type,quantity,movement_date").order("movement_date", { ascending: false }).limit(100),
      db.from("ak_sales").select("branch_id,sale_date,total_amount,payment_method").order("sale_date", { ascending: false }).limit(500),
      db.from("ak_purchases").select("branch_id,purchase_date,total_amount,payment_method").order("purchase_date", { ascending: false }).limit(500),
      db.from("ak_expenses").select("branch_id,expense_date,amount,category,payment_method").order("expense_date", { ascending: false }).limit(500),
      db.from("ak_customers").select("branch_id,customer_name,phone").limit(500),
      db.from("ak_service_jobs").select("branch_id,customer_name,service_date,status,issue_description,next_followup_date").order("service_date", { ascending: false }).limit(500),
      db.from("ak_amc_contracts").select("branch_id,customer_name,end_date,status,amount").order("end_date", { ascending: true }).limit(500)
    ]);
    for (const r of [branchesRes, productsRes, stockRes, movementsRes]) if (r.error) throw r.error;
    const optionalData = (r:any) => r.error ? [] : (r.data || []);
    const salesRows=optionalData(salesRes), purchaseRows=optionalData(purchasesRes), expenseRows=optionalData(expensesRes);
    const customerRows=optionalData(customersRes), serviceRows=optionalData(servicesRes), amcRows=optionalData(amcRes);
    const dataAvailability={sales:!salesRes.error,purchases:!purchasesRes.error,expenses:!expensesRes.error};
    const monthStart=new Date();monthStart.setDate(1);monthStart.setHours(0,0,0,0);
    const monthKey=monthStart.toISOString().slice(0,10);
    const inMonth=(row:any,dateField:string)=>String(row[dateField]||"")>=monthKey;
    const selected=(rows:any[],dateField:string)=>rows.filter(x=>(!branchId||x.branch_id===branchId)&&inMonth(x,dateField));
    const financialSummary={
      month_start:monthKey,
      sales_total: selected(salesRows,"sale_date").reduce((s:number,x:any)=>s+Number(x.total_amount||0),0),
      sales_count: selected(salesRows,"sale_date").length,
      purchases_total: selected(purchaseRows,"purchase_date").reduce((s:number,x:any)=>s+Number(x.total_amount||0),0),
      purchases_count: selected(purchaseRows,"purchase_date").length,
      expenses_total: selected(expenseRows,"expense_date").reduce((s:number,x:any)=>s+Number(x.amount||0),0),
      expenses_count: selected(expenseRows,"expense_date").length,
      data_availability:{...dataAvailability,customers:!customersRes.error,service_jobs:!servicesRes.error,amc:!amcRes.error},
      customers_count:customerRows.length,
      open_service_jobs:serviceRows.filter((x:any)=>["open","in_progress"].includes(String(x.status||"").toLowerCase())).length,
      upcoming_amc:amcRows.filter((x:any)=>String(x.end_date||"")>=new Date().toISOString().slice(0,10)).slice(0,30),
      recent_service_jobs:serviceRows.slice(0,30)
    };

    const branchNames = Object.fromEntries((branchesRes.data || []).map((x:any) => [x.id, x.name]));
    const productNames = Object.fromEntries((productsRes.data || []).map((x:any) => [x.id, { name: x.product_name, model: x.model }]));
    const stock = (stockRes.data || []).map((x:any) => ({
      branch: branchNames[x.branch_id] || "Branch",
      product: productNames[x.product_id]?.name || "Product",
      model: productNames[x.product_id]?.model || "",
      quantity: x.quantity
    }));
    const movements = (movementsRes.data || []).filter((x:any) => !branchId || x.branch_id === branchId).map((x:any) => ({
      date: x.movement_date,
      branch: branchNames[x.branch_id] || "Branch",
      product: productNames[x.product_id]?.name || "Product",
      type: x.movement_type,
      quantity: x.quantity
    }));

    const prompt = `You are AK NEXUS AI, the Tamil-first business assistant for AK TRADERS, a CCTV sales, service and installation business with Udangudi and Tiruchendur branches. Reply simply in the user's language, usually Tamil. Use only the supplied data for factual business figures. If data is missing, say it is not available; never invent sales, profit, expenses, customers, AMC or stock. IMPORTANT DATA AUTHORITY: Vyapar is the master stock system for AK TRADERS. The stock_balances and stock_movements supplied below are AK NEXUS's own database records and are NOT verified/synced Vyapar data. Never describe them as the current official stock or as matching Vyapar. If asked for actual/current branch stock, clearly say Vyapar export integration is not yet validated and ask for the relevant Vyapar Stock Summary/Detail export. Current available context is limited to these AK NEXUS records. Sales/Purchase/Expense totals are only from saved AK NEXUS entries, not assumed complete business accounts. If data_availability is false for a category, clearly say that category's table is not accessible or not set up. Never infer profit from sales minus purchases; cost of goods, GST, opening stock and other costs may be missing. Do not claim to make changes. You are read-only. For purchases, payments, customer messages or stock changes, explain that the user must use the relevant screen and confirm. Keep answers concise.

DAILY BUSINESS ADVISOR MODE: The owner's 2027 goal is ₹1,50,000 monthly net profit. When the user asks for today's plan, business advice, growth ideas, or what to do next, act as a practical daily business advisor. Give a short Tamil plan with: (1) up to 3 priority actions for today, (2) one practical CCTV sales/service/AMC lead-generation action, (3) one expense or cash-flow discipline action, and (4) one measurable item the owner should report back. Tailor suggestions to both Udangudi and Tiruchendur branches when relevant. Use available saved data to identify real gaps, but never invent today's sales, targets achieved, leads, stock, profit or tasks. If financial tables are unavailable or incomplete, say the figures are incomplete and give operational actions that do not depend on invented figures. Do not present gross margin assumptions as actual realised margin. Do not claim that the ₹1,50,000 goal is currently on track unless complete, verified accounts support that conclusion. Keep recommendations low-cost and practical. Never perform external actions or promise reminders from this chat.

BUSINESS DATA JSON:
${JSON.stringify({ branches: branchesRes.data, stock, recent_stock_movements: movements, financial_summary: financialSummary, customers:customerRows.slice(0,100) })}
`;

    const aiUrl = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
    const aiBody = JSON.stringify({
      systemInstruction: { parts: [{ text: prompt }] },
      contents: [{ role: "user", parts: [{ text: question }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 1200 }
    });
    let ai: Response | null = null;
    let result: any = {};
    let lastAiError = "";
    // Gemini may briefly return 503 during demand spikes. Retry transient failures.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        ai = await fetch(aiUrl, {
          method: "POST",
          headers: { "x-goog-api-key": geminiKey, "Content-Type": "application/json" },
          body: aiBody
        });
        result = await ai.json();
        if (ai.ok) break;
        lastAiError = result.error?.message || `Gemini API request failed (${ai.status}).`;
        if (![429, 500, 502, 503, 504].includes(ai.status) || attempt === 2) {
          throw new Error(lastAiError);
        }
      } catch (error) {
        if (attempt === 2 || (ai && ![429, 500, 502, 503, 504].includes(ai.status))) throw error;
        lastAiError = error instanceof Error ? error.message : String(error);
      }
      await new Promise(resolve => setTimeout(resolve, 900 * (attempt + 1)));
    }
    if (!ai?.ok) {
      throw new Error("AI சேவை இப்போது அதிக பயன்பாட்டில் உள்ளது. சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும். (" + lastAiError + ")");
    }
    const answer = result.candidates?.[0]?.content?.parts?.map((p:any) => p.text || "").join("") || "மன்னிக்கவும், பதில் கிடைக்கவில்லை.";
    return new Response(JSON.stringify({ answer }), { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message || "Unexpected error" }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
  }
});
