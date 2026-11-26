// app/api/stripe/webhook/route.ts
// Seul endroit où le forfait d'un compte change. Rien d'autre n'écrit `plan`.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { routeJson } from '@/lib/api-handler'
import { getStripe, planDepuisStatut } from '@/lib/stripe'
import type Stripe from 'stripe'

// ⚠️ `nodejs`, pas `edge` : la vérification de signature utilise la crypto de
// Node, et le corps doit être lu en BRUT.
export const runtime = 'nodejs'

// ⚠️ NE JAMAIS appeler `req.json()` ici. La signature de Stripe est calculée
// sur les octets exacts du corps : les passer par un parseur JSON puis les
// re-sérialiser change les espaces et l'ordre des clés, et la vérification
// échoue alors systématiquement — avec un message qui laisse croire à une
// mauvaise clé plutôt qu'à un corps réécrit.
async function POSTInterne(req: NextRequest) {
  const secretWebhook = process.env.STRIPE_WEBHOOK_SECRET
  if (!secretWebhook) {
    console.error('❌ POST /api/stripe/webhook : STRIPE_WEBHOOK_SECRET absent')
    return NextResponse.json({ error: 'Webhook non configuré' }, { status: 503 })
  }

  const signature = req.headers.get('stripe-signature')
  if (!signature) return NextResponse.json({ error: 'Signature absente' }, { status: 400 })

  const corpsBrut = await req.text()

  let evenement: Stripe.Event
  try {
    evenement = await getStripe().webhooks.constructEventAsync(corpsBrut, signature, secretWebhook)
  } catch (err) {
    // ⚠️ 400 et NON 500. Stripe réessaie pendant des jours sur une 5xx, parce
    // qu'une 5xx annonce « réessayez, c'était passager ». Une signature
    // invalide ne deviendra jamais valide : la renvoyer en 500 remplirait les
    // journaux de tentatives identiques pour toujours.
    console.error('❌ Webhook Stripe : signature invalide —', (err as Error).message)
    return NextResponse.json({ error: 'Signature invalide' }, { status: 400 })
  }

  // service_role : c'est le rôle exempté par le déclencheur
  // `profiles_facturation_lecture_seule` (voir la migration 20261124000000).
  // Aucun autre chemin ne peut écrire `plan`.
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  /** Applique l'état d'un abonnement au profil correspondant. */
  async function appliquer(abonnement: Stripe.Subscription) {
    const customerId =
      typeof abonnement.customer === 'string' ? abonnement.customer : abonnement.customer.id

    // Deux façons de retrouver le compte, et les deux comptent :
    //   1. les métadonnées posées à la création de l'abonnement ;
    //   2. le `stripe_customer_id` déjà enregistré.
    // La première survit à une ligne recréée ; la seconde couvre un abonnement
    // créé depuis le tableau de bord Stripe, à la main, sans métadonnées.
    let userId = abonnement.metadata?.supabase_user_id ?? null
    if (!userId) {
      const { data } = await admin
        .from('profiles')
        .select('id')
        .eq('stripe_customer_id', customerId)
        .maybeSingle()
      userId = data?.id ?? null
    }
    if (!userId) {
      console.error('❌ Webhook Stripe : aucun compte pour le client', customerId)
      return
    }

    // `current_period_end` vit sur l'ÉLÉMENT d'abonnement depuis les versions
    // récentes de l'API, plus sur l'abonnement lui-même.
    const element = abonnement.items?.data?.[0]
    const finPeriode = element?.current_period_end ?? null

    await admin
      .from('profiles')
      .update({
        plan: planDepuisStatut(abonnement.status),
        stripe_customer_id: customerId,
        stripe_subscription_id: abonnement.id,
        subscription_status: abonnement.status,
        current_period_end: finPeriode ? new Date(finPeriode * 1000).toISOString() : null,
      })
      .eq('id', userId)

    console.log(`✅ Webhook Stripe : ${userId} → ${planDepuisStatut(abonnement.status)} (${abonnement.status})`)
  }

  switch (evenement.type) {
    // Le paiement initial est passé. On relit l'abonnement plutôt que de se
    // fier à la session : elle ne porte pas le statut définitif.
    case 'checkout.session.completed': {
      const session = evenement.data.object
      if (session.mode === 'subscription' && session.subscription) {
        const id =
          typeof session.subscription === 'string' ? session.subscription : session.subscription.id
        await appliquer(await getStripe().subscriptions.retrieve(id))
      }
      break
    }

    // Renouvellement, changement de tarif, passage en past_due, annulation
    // effective. `deleted` est l'instant où l'abonnement cesse réellement —
    // après la fin de la période payée, pas au clic sur « annuler ».
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await appliquer(evenement.data.object)
      break

    default:
      // Tous les autres événements sont acquittés sans rien faire. Répondre
      // 200 est important : une 4xx ferait réessayer Stripe sur un événement
      // qui ne nous concerne pas, et finirait par désactiver le point de
      // terminaison.
      break
  }

  return NextResponse.json({ recu: true })
}

export const POST = routeJson(POSTInterne)
