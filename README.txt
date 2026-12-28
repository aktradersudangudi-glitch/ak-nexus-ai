AK NEXUS AI — Camera Stock Entry starter

Includes:
- Mobile-friendly photo capture
- Supabase email/password login
- Loads branch and product lists
- Uploads photo to private stock-count-photos bucket
- Saves a pending row in stock_photo_entries

Not yet included:
- AI image recognition
- Confirm/approve workflow
- Posting to stock_movements / stock_balances

Setup:
1. Open app.js.
2. Replace PASTE_YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY_HERE with the project's anon/publishable key from Supabase → Project Settings → API.
3. NEVER put service_role/secret keys in browser code.
4. Host this folder on an HTTPS static host.
5. Add the deployed URL to Supabase Auth redirect URLs.

Assumes the table, bucket, RLS policies, branches(id,name), products(id,name) already exist.
