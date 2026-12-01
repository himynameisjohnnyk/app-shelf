// =====================================================================
//  SITE SETTINGS — this is the only file you normally need to edit by hand.
// =====================================================================
window.SITE = {
  // The site name shown at the top of every page. Change it any time.
  name: "The App Shelf",
  tagline: "Free games and tools I've built. Play in your browser or download.",

  // Look of the site: "neon", "space", "forest", "blueprint", or "plain".
  theme: "blueprint",
  // Blueprint only: the interactive 3D background. Set to false for a flat look.
  background3d: true,

  // Your GitHub repo (used by the admin page to save new apps).
  github: { owner: "himynameisjohnnyk", repo: "app-shelf", branch: "main" },

  // Ratings database (Supabase). Leave blank until you set it up —
  // see README.md, "Turn on star ratings".
  supabase: {
    url: "https://seqtjouyjfoqhpgrgfvf.supabase.co",
    anonKey: "sb_publishable_t39Gdm02gfXcCt7Rr9T1Dg_5Ppyd5nv"   // public key, safe to share
  },
  // "Submit your own app" uses the same Supabase project, plus a virus-scan function.
  // See README.md, "Turn on app submissions".
  scanFunction: "scan-submission",
  // Show how many times each app was played or downloaded (needs Supabase + supabase-clicks.sql).
  showClicks: true,

  // Your crypto wallet addresses. Paste each address between the quotes.
  // A coin with an empty address is hidden from the Donate page.
  wallets: [
    { coin: "Bitcoin",  symbol: "BTC",  scheme: "bitcoin",  address: "bc1q29as3s0u5w3n2ktd5m47pqapsxxcc7l4ulxpr0" },
    { coin: "Ethereum", symbol: "ETH",  scheme: "ethereum", address: "0x1943f0eC8746617A88A82e3FEBF697A6ECb4f03e" },
    { coin: "Solana",   symbol: "SOL",  scheme: "solana",   address: "5D5XAWWBKDaPdeQ4heZrS3s94dp3gtqLuiNUtfvMPqGc" },
    { coin: "Algorand", symbol: "ALGO", scheme: "algorand", address: "7MXZ7XBR6NFAVIJMKMOCSMUXB4W6WGLCZXNOF6BKEYICUJMBOIAUQRYQM4" }
  ],

  // Platform filters. Each app can be tagged with one or more.
  platforms: [
    { id: "web",     label: "Web" },
    { id: "desktop", label: "Desktop" },
    { id: "android", label: "Android / Samsung" },
    { id: "ios",     label: "iPhone / iPad" }
  ],

  categories: [
    { id: "games",     label: "Games" },
    { id: "utilities", label: "Utilities" },
    { id: "other",     label: "Other" }
  ]
};
