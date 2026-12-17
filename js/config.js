/* ============================================
   Travel By Petal — site configuration
   One place for every URL / key the front-end uses.
   (The Supabase anon key is public by design: data is
   protected by Row Level Security in the database.)
   ============================================ */
window.TBP_CONFIG = {
    SUPABASE_URL: 'https://audtbcwgkaybqvixfjnf.supabase.co',
    SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF1ZHRiY3dna2F5YnF2aXhmam5mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUzNDYzNDYsImV4cCI6MjA5MDkyMjM0Nn0.OlxAEW_3vt5ykzdU9_PIxJGZMC4QM9RIdf7ahVTMW84',

    // AI chat proxy (whatsapp-bot/server.js on Render)
    CHAT_API_URL: 'https://travel-by-petal-bot.onrender.com/api/chat',

    // Business WhatsApp number, international format without "+"
    WHATSAPP_NUMBER: '972545581269',

    // Public site address (used for password-reset / confirmation links)
    SITE_URL: 'https://matanm98.github.io/TravelByPetal/',

    // Set to true only after enabling the Google provider in
    // Supabase → Authentication → Providers (see QA-REPORT.md).
    ENABLE_GOOGLE_LOGIN: false
};
