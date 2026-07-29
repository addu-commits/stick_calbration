import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

/* Stick Calibration billing — Stripe Checkout + webhook -> Supabase subscriptions.
   Uses inline price_data (no pre-created Stripe Products needed) so tier
   pricing lives in one place and matches the numbers shown on the landing
   page's pricing section ($4/mo Plus, $19/mo Pro). */

const TIERS = {
  plus: { label: "Plus", unitAmount: 400 },
  pro: { label: "Pro", unitAmount: 1900 },
};

let stripe = null;
function getStripe() {
  if (!stripe) {
    if (!process.env.STRIPE_SECRET_KEY) return null;
    stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  }
  return stripe;
}

let supabaseAdmin = null;
function getSupabaseAdmin() {
  if (!supabaseAdmin) {
    if (!process.env.PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
    supabaseAdmin = createClient(process.env.PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return supabaseAdmin;
}

export function billingConfigured() {
  return Boolean(getStripe() && getSupabaseAdmin());
}

/* Verifies the caller's Supabase access token server-side (never trust a
   user_id sent from the client) and returns { id, email } or null. */
export async function verifySupabaseUser(accessToken) {
  const admin = getSupabaseAdmin();
  if (!admin || !accessToken) return null;
  const { data, error } = await admin.auth.getUser(accessToken);
  if (error || !data?.user) return null;
  return { id: data.user.id, email: data.user.email };
}

export async function createCheckoutSession({ userId, userEmail, tier, siteUrl }) {
  const s = getStripe();
  if (!s) throw new Error("Stripe is not configured");
  const plan = TIERS[tier];
  if (!plan) throw new Error(`Unknown tier: ${tier}`);

  return s.checkout.sessions.create({
    mode: "subscription",
    customer_email: userEmail,
    client_reference_id: userId,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: plan.unitAmount,
          recurring: { interval: "month" },
          product_data: { name: `Stick Calibration — ${plan.label}` },
        },
      },
    ],
    subscription_data: { metadata: { supabase_user_id: userId, tier } },
    metadata: { supabase_user_id: userId, tier },
    success_url: `${siteUrl}/labs/stickcalibration/dashboard?checkout=success`,
    cancel_url: `${siteUrl}/labs/stickcalibration/dashboard?checkout=cancelled`,
  });
}

export function constructWebhookEvent(rawBody, signature) {
  const s = getStripe();
  if (!s) throw new Error("Stripe is not configured");
  if (!process.env.STRIPE_WEBHOOK_SECRET) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
  return s.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
}

/* Grace-period entitlement: on payment failure we mark payment_issue=true
   but leave tier/status alone until Stripe actually cancels the subscription
   (its own retry schedule + grace period), so a single failed card doesn't
   instantly lock someone out. */
export async function handleWebhookEvent(event) {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error("Supabase admin client is not configured");

  const { error: dupeError } = await admin
    .from("processed_stripe_events")
    .insert({ id: event.id });
  if (dupeError) {
    if (dupeError.code === "23505") return { skipped: true, reason: "already processed" };
    throw dupeError;
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      const userId = session.client_reference_id || session.metadata?.supabase_user_id;
      const tier = session.metadata?.tier;
      if (!userId || !tier) break;
      await admin.from("subscriptions").upsert(
        {
          user_id: userId,
          stripe_customer_id: session.customer,
          stripe_subscription_id: session.subscription,
          tier,
          status: "active",
          payment_issue: false,
          updated_at: new Date(event.created * 1000).toISOString(),
        },
        { onConflict: "user_id" }
      );
      break;
    }
    case "customer.subscription.updated": {
      const sub = event.data.object;
      const userId = sub.metadata?.supabase_user_id;
      if (!userId) break;
      await admin
        .from("subscriptions")
        .update({
          status: sub.status,
          current_period_end: new Date(sub.current_period_end * 1000).toISOString(),
          payment_issue: sub.status === "past_due" || sub.status === "unpaid",
          updated_at: new Date(event.created * 1000).toISOString(),
        })
        .eq("user_id", userId);
      break;
    }
    case "customer.subscription.deleted": {
      const sub = event.data.object;
      const userId = sub.metadata?.supabase_user_id;
      if (!userId) break;
      await admin
        .from("subscriptions")
        .update({
          tier: "free",
          status: "canceled",
          payment_issue: false,
          updated_at: new Date(event.created * 1000).toISOString(),
        })
        .eq("user_id", userId);
      break;
    }
    case "invoice.payment_failed": {
      const invoice = event.data.object;
      const subId = invoice.subscription;
      if (!subId) break;
      await admin
        .from("subscriptions")
        .update({ payment_issue: true, updated_at: new Date(event.created * 1000).toISOString() })
        .eq("stripe_subscription_id", subId);
      break;
    }
    default:
      break;
  }

  return { skipped: false };
}
