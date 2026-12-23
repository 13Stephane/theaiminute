// ============================================================================
//  Course Masterclass · Shared Configuration
//  Edit ONLY this file to update credentials across all artefacts.
//  Do not commit this file to a public repository with real keys.
//  For GitHub Pages deployment, replace the placeholder values below.
// ============================================================================

var SUPABASE_URL   = "https://kcobpakjfluuyfzswtoq.supabase.co";
var SUPABASE_ANON  = "sb_publishable_hl7L4oNbvCgKCJZpKrQ-aw_9Q02_Mox";
  // Emptied 9 Sep 2026. This key was public: every page here loads this file into
  // the BROWSER, so anyone could read it. It is a server-side key and belongs to
  // the course_place edge function as a Supabase secret (MISTRAL_API_KEY), never
  // here. The pages that still call api.mistral.ai directly are the superseded
  // June prototype and are expected to fail; route them through the function.
var MISTRAL_KEY    = "";
var SESSION_ID     = "june11";
