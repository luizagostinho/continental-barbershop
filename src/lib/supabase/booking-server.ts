import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "./env";

/**
 * Server-side Supabase client for the public booking gateway.
 *
 * The current booking RPCs still grant access to the publishable role, so this
 * client deliberately uses the existing publishable key. It does not elevate
 * privileges or replace the database's scheduling checks. Keep this module
 * server-only; a future permission cutover can switch the credential here
 * after a private server key and the replacement RPCs are configured.
 */
export function createBookingSupabaseClient() {
  const { url, key } = getSupabaseEnv();

  return createSupabaseClient(url, key, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}
