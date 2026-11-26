// app/api/stripe/checkout/route.ts
// Ouvre une session Stripe Checkout pour l'utilisateur authentifié.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { routeJson } from '@/lib/api-handler'
import { getStripe, PRIX, stripeConfigure, type Periodicite } from '@/lib/stripe'

// Checkout HÉBERGÉ : l'utilisateur part sur une page Stripe et revient.
// Aucun champ de carte ne vit sur sveltly.com, ce qui garde l'obligation PCI
// au niveau le plus léger (SAQ A) et laisse à Stripe le 3D Secure, la TVA,
// les reçus et les relances d'échec de paiement.
async function POSTInterne(req: NextRequest) {
  if (!stripeConfigure()) {
    // Message explicite plutôt qu'une 500 : c'est l'état normal tant que les
    // clés ne sont pas posées chez l'hébergeur.
    return NextResponse.json(
      { error: 'Le paiement en ligne n’est pas encore configuré.' },
      { status: 503 }
    )
  }

  const accessToken = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!accessToken) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })

  // Client "appelant" : sert UNIQUEMENT à établir qui demande. L'identifiant
  // n'est jamais lu dans le corps de la requête — sinon n'importe qui
  // pourrait faire payer, ou faire créditer, le compte d'un autre.
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } } }
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })

  const { periodicite } = (await req.json()) as { periodicite?: Periodicite }
  const prix = periodicite === 'annuel' ? PRIX.annuel : PRIX.mensuel

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
  const { data: profil } = await admin
    .from('profiles')
    .select('stripe_customer_id, plan')
    .eq('id', user.id)
    .maybeSingle()

  if (profil?.plan === 'pro') {
    return NextResponse.json(
      { error: 'Vous êtes déjà abonné au forfait Pro.' },
      { status: 409 }
    )
  }

  // Un seul client Stripe par compte, réutilisé. Sans ça, chaque passage en
  // caisse en créerait un nouveau : moyens de paiement et factures se
  // retrouveraient éparpillés sur plusieurs fiches, et le portail de gestion
  // n'en montrerait qu'une seule.
  let customerId = profil?.stripe_customer_id ?? null
  if (!customerId) {
    const client = await getStripe().customers.create({
      email: user.email ?? undefined,
      // Le lien de retour vers le compte Sveltly. C'est ce qui permet au
      // webhook de retrouver la bonne ligne même si l'email change côté
      // Stripe — un email n'est pas une clé.
      metadata: { supabase_user_id: user.id },
    })
    customerId = client.id
    await admin.from('profiles').update({ stripe_customer_id: customerId }).eq('id', user.id)
  }

  const origine = req.nextUrl.origin

  const session = await getStripe().checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    line_items: [{ price: prix, quantity: 1 }],
    success_url: `${origine}/settings/billing?paiement=ok`,
    cancel_url: `${origine}/settings/billing?paiement=annule`,
    // Collecte l'adresse de facturation : elle est nécessaire pour établir la
    // TVA applicable, et pour une facture conforme.
    billing_address_collection: 'required',
    // ⚠️ `client_reference_id` ET les métadonnées de l'abonnement : le webhook
    // reçoit tantôt la session, tantôt l'abonnement seul, et les deux doivent
    // permettre de remonter au compte.
    client_reference_id: user.id,
    subscription_data: { metadata: { supabase_user_id: user.id } },
    // Laisse Stripe gérer les codes promotionnels si vous en créez un jour.
    allow_promotion_codes: true,
  })

  return NextResponse.json({ url: session.url })
}

export const POST = routeJson(POSTInterne)
