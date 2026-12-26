import { createClient } from "@supabase/supabase-js";

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  "https://bvvpteoohksaefghuvfa.supabase.co";

const supabaseKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  "sb_publishable_9JsOAv9eAx6XWku_LsTUdQ__E9hP7Sa";

export const supabase = createClient(supabaseUrl, supabaseKey);
