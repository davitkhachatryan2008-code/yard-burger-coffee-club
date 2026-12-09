import Stripe from 'stripe';
import { config } from './config.js';
import { one, tx, audit } from './db.js';
import { sellMembership } from './memberships.js';
import { publish } from './events.js';

export const stripe = config.stripeSecretKey ? new Stripe(config.stripeSecretKey) : null;

/** POST /api/stripe/webhook — must receive the raw body for signature verification. */
export async function stripeWebhook(req, res) {
  if (!stripe || !config.stripeWebhookSecret) return res.status(503).end();
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], config.stripeWebhookSecret);
  } catch (err) {
    return res.status(400).send(`Webhook signature error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed' && event.data.object.payment_status === 'paid') {
    const s = event.data.object;
    const memberId = s.metadata?.member_id || s.client_reference_id;
    // Idempotent: Stripe may deliver the same event more than once.
    const already = await one('SELECT id FROM payments WHERE stripe_checkout_session_id = $1', [s.id]);
    const member = await one('SELECT id FROM members WHERE id = $1 AND deleted_at IS NULL', [memberId]);
    if (!already && member) {
      try {
        await tx(async (db) => {
          const { membership } = await sellMembership(db, {
            memberId,
            amountCents: s.amount_total,
            currency: s.currency,
            method: 'stripe',
            reference: s.payment_intent,
            staffId: null,
            stripeSessionId: s.id,
          });
          await audit(db, { actorType: 'system', action: 'membership.purchased_online', entity: 'membership', entityId: membership.id, details: { session: s.id } });
          await publish(db, { type: 'membership.changed', memberId });
        });
      } catch (err) {
        if (err.code !== '23505') throw err; // concurrent duplicate delivery: already handled
      }
    }
  }
  res.json({ received: true });
}
